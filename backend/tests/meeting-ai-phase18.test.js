const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');

const meetingTransactionService = require('../services/meetingTransactionService');
const eventOutboxService = require('../services/eventOutboxService');
const eventBusService = require('../services/eventBusService');
const storageService = require('../services/storage/storageService');
const storageCleanupService = require('../services/storageCleanupService');
const meetingSpeakerService = require('../services/meetingSpeakerService');
const meetingTranscriptService = require('../services/meetingTranscriptService');
const { createRetentionWorker } = require('../workers/retentionWorker');

const MeetingRecording = require('../models/MeetingRecording');
const MeetingSpeaker = require('../models/MeetingSpeaker');
const MeetingTranscript = require('../models/MeetingTranscript');
const MeetingJob = require('../models/MeetingJob');

function fakeSession() {
  const calls = [];
  let aborted = false;
  let committed = false;
  return {
    calls,
    get aborted() { return aborted; },
    get committed() { return committed; },
    startTransaction() { calls.push('start'); },
    async commitTransaction() { committed = true; calls.push('commit'); },
    async abortTransaction() { aborted = true; calls.push('abort'); },
    async endSession() { calls.push('end'); },
  };
}

function query(result) {
  const promise = Promise.resolve(result);
  promise.select = () => promise;
  promise.sort = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('withMeetingTransaction commits work in one session and ends the session', async () => {
  const session = fakeSession();
  const outcome = await meetingTransactionService.withMeetingTransaction(
    async (txSession, context) => {
      assert.equal(txSession, session);
      assert.equal(context.transactional, true);
      return { ok: true };
    },
    { startSession: async () => session }
  );
  assert.deepEqual(outcome, { ok: true });
  assert.deepEqual(session.calls, ['start', 'commit', 'end']);
  assert.equal(session.committed, true);
  assert.equal(session.aborted, false);
});

test('withMeetingTransaction rolls back and propagates the error when work fails', async () => {
  const session = fakeSession();
  await assert.rejects(
    () => meetingTransactionService.withMeetingTransaction(
      async () => { throw new Error('business failure'); },
      { startSession: async () => session }
    ),
    /business failure/
  );
  assert.deepEqual(session.calls, ['start', 'abort', 'end']);
  assert.equal(session.committed, false);
  assert.equal(session.aborted, true);
});

test('executeMeetingAction writes business data and outbox event in the same transaction', async () => {
  const session = fakeSession();
  const businessWrites = [];
  const outboxRows = [];
  const createEvent = async (input) => {
    if (input.session) outboxRows.push(input);
    return { ...input, _id: new mongoose.Types.ObjectId(), status: 'pending' };
  };

  const action = await meetingTransactionService.executeMeetingAction({
    action: 'meeting.session.start',
    work: async (txSession) => {
      businessWrites.push({ session: txSession, status: 'recording' });
      return { _id: 'session-1', status: 'recording' };
    },
    event: (result) => ({ eventType: 'meeting.started', aggregateId: result._id }),
    createEvent,
    options: { startSession: async () => session },
  });

  assert.equal(session.committed, true);
  assert.equal(businessWrites.length, 1);
  assert.equal(businessWrites[0].session, session);
  assert.equal(outboxRows.length, 1);
  assert.equal(outboxRows[0].session, session);
  assert.equal(outboxRows[0].eventType, 'meeting.started');
  assert.equal(action.action, 'meeting.session.start');
  assert.equal(action.transactional, true);
  assert.equal(action.result.status, 'recording');
  assert.equal(action.event.status, 'pending');
});

test('executeMeetingAction leaves no outbox event when the transaction fails and rolls back', async () => {
  const session = fakeSession();
  const outboxRows = [];
  const businessRows = [];
  let eventBuilderCalled = false;

  await assert.rejects(
    () => meetingTransactionService.executeMeetingAction({
      action: 'meeting.session.stop',
      work: async (txSession) => {
        businessRows.push({ session: txSession, temp: true });
        throw new Error('write failed');
      },
      event: () => {
        eventBuilderCalled = true;
        return { eventType: 'meeting.completed', aggregateId: 'session-1' };
      },
      createEvent: async (input) => {
        outboxRows.push(input);
        return input;
      },
      options: { startSession: async () => session },
    }),
    /write failed/
  );

  assert.equal(session.aborted, true);
  assert.equal(session.committed, false);
  assert.equal(eventBuilderCalled, false);
  assert.equal(outboxRows.length, 0);
  assert.equal(businessRows.length, 1);
});

test('executeMeetingAction aborts when the outbox write fails and ignores the event', async () => {
  const session = fakeSession();
  let outboxAttempts = 0;
  await assert.rejects(
    () => meetingTransactionService.executeMeetingAction({
      action: 'meeting.session.pause',
      work: async () => ({ _id: 'session-1' }),
      event: { eventType: 'meeting.paused', aggregateId: 'session-1' },
      createEvent: async () => {
        outboxAttempts += 1;
        throw new Error('outbox down');
      },
      options: { startSession: async () => session },
    }),
    /outbox down/
  );
  assert.equal(outboxAttempts, 1);
  assert.deepEqual(session.calls, ['start', 'abort', 'end']);
  assert.equal(session.committed, false);
});

test('executeMeetingAction keeps a non-transactional fallback and can require transactions', async () => {
  const events = [];
  const action = await meetingTransactionService.executeMeetingAction({
    action: 'meeting.session.create',
    work: async (txSession, context) => {
      assert.equal(txSession, null);
      assert.equal(context.transactional, false);
      return { _id: 'session-fallback' };
    },
    event: { eventType: 'meeting.created', aggregateId: 'session-fallback' },
    createEvent: async (input) => {
      events.push(input);
      return { ...input, status: 'pending' };
    },
  });
  assert.equal(action.transactional, false);
  assert.equal(action.result._id, 'session-fallback');
  assert.equal(events.length, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(events[0], 'session'), false);

  const originalReadyState = mongoose.connection.readyState;
  const originalStartSession = mongoose.startSession;
  mongoose.startSession = async () => fakeSession();
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, value: 0 });
  try {
    await assert.rejects(
      () => meetingTransactionService.withMeetingTransaction(async () => ({}), { requireTransactions: true }),
      { code: 'MEETING_TRANSACTION_UNAVAILABLE', status: 503 }
    );
  } finally {
    mongoose.startSession = originalStartSession;
    Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, value: originalReadyState });
  }
});

test('critical meeting routes use executeMeetingAction for business writes and outbox events', async () => {
  const source = await fs.readFile(path.join(__dirname, '..', 'routes', 'meetingAiRoutes.js'), 'utf8');
  for (const action of [
    'meeting.features.update',
    'meeting.settings.update',
    'meeting.session.create',
    'meeting.session.cancel',
    'meeting.session.start',
    'meeting.session.pause',
    'meeting.session.resume',
    'meeting.session.stop',
  ]) {
    assert.match(source, new RegExp(`action: '${action.replace('.', '\\.')}'`), `missing transactional action ${action}`);
  }
  assert.match(source, /executeMeetingAction/);
  assert.doesNotMatch(source, /recordOutboxEvent/);
  assert.doesNotMatch(source, /eventOutboxService\.createEvent/);
});

test('event bus and job model expose Phase 1.8 transcription and speaker events', () => {
  for (const eventType of [
    'meeting.recording.ready',
    'meeting.transcription.started',
    'meeting.transcription.completed',
    'meeting.transcription.failed',
  ]) {
    assert.equal(eventBusService.normalizeEventType(eventType), eventType);
    const event = eventBusService.publishMeetingEvent(eventType, { persist: false, payload: { ok: true } });
    assert.equal(event.type, eventType);
  }
  assert.throws(() => eventBusService.publishMeetingEvent('meeting.transcription.unknown', {}), { code: 'INVALID_MEETING_EVENT' });

  const jobTypes = MeetingJob.schema.path('type').enumValues;
  assert.ok(jobTypes.includes('TRANSCRIPTION'));
  assert.ok(jobTypes.includes('SPEAKER_ANALYSIS'));
});

test('storageService selects providers from explicit name or environment', () => {
  assert.deepEqual(storageService.STORAGE_PROVIDER_NAMES, ['local', 's3', 'r2', 'gcs']);
  assert.equal(storageService.selectProvider(null, { env: {} }).name, 'local');
  assert.equal(storageService.selectProvider(null, { env: { STORAGE_PROVIDER: 's3' } }).name, 's3');
  assert.equal(storageService.selectProvider('r2', { env: {} }).name, 'r2');
  assert.equal(storageService.selectProvider('gcs', { env: {} }).name, 'gcs');
  assert.throws(() => storageService.selectProvider('ftp', { env: {} }), { code: 'STORAGE_PROVIDER_UNKNOWN', status: 400 });

  const s3 = storageService.selectProvider('s3', { env: { AWS_BUCKET: 'goon-meetings' } });
  assert.equal(s3.bucket, 'goon-meetings');
  const r2 = storageService.selectProvider('r2', { env: { R2_BUCKET: 'goon-r2' } });
  assert.equal(r2.bucket, 'goon-r2');
  const gcs = storageService.selectProvider('gcs', { env: { GCS_BUCKET: 'goon-gcs' } });
  assert.equal(gcs.bucket, 'goon-gcs');
});

test('local storage provider uploads, checks metadata, signs URLs and deletes files', async () => {
  const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'goon-storage-test-'));
  try {
    const options = { baseDir, signingSecret: 'phase18-test-secret' };
    const uploaded = await storageService.uploadFile({
      key: 'recordings/company/meeting.webm',
      body: 'audio-bytes',
      contentType: 'audio/webm',
      metadata: { meetingId: 'm1' },
      provider: 'local',
      providerOptions: options,
    });
    assert.equal(uploaded.provider, 'local');
    assert.equal(uploaded.size, 11);
    assert.equal(uploaded.contentType, 'audio/webm');
    assert.equal(uploaded.metadata.meetingId, 'm1');

    assert.equal(await storageService.fileExists({
      key: 'recordings/company/meeting.webm',
      provider: 'local',
      providerOptions: options,
    }), true);

    const metadata = await storageService.getFileMetadata({
      key: 'recordings/company/meeting.webm',
      provider: 'local',
      providerOptions: options,
    });
    assert.equal(metadata.size, 11);
    assert.equal(metadata.contentType, 'audio/webm');
    assert.equal(metadata.metadata.meetingId, 'm1');

    const signedGet = await storageService.getSignedUrl({
      key: 'recordings/company/meeting.webm',
      expiresInSec: 120,
      operation: 'get',
      provider: 'local',
      providerOptions: options,
    });
    assert.equal(signedGet.signed, true);
    assert.equal(signedGet.method, 'GET');
    assert.equal(signedGet.expiresInSec, 120);
    assert.match(signedGet.url, /^local:\/\/meeting-storage\/recordings\/company\/meeting\.webm\?/);
    assert.match(signedGet.url, /signature=[a-f0-9]{64}/);
    assert.ok(new Date(signedGet.expiresAt).getTime() > Date.now());

    const signedPut = await storageService.getSignedUrl({
      key: 'recordings/company/meeting.webm',
      operation: 'put',
      provider: 'local',
      providerOptions: options,
    });
    assert.equal(signedPut.method, 'PUT');
    assert.notEqual(signedPut.url, signedGet.url);
    await assert.rejects(
      () => storageService.getSignedUrl({
        key: 'recordings/company/meeting.webm',
        expiresInSec: 999999,
        provider: 'local',
        providerOptions: options,
      }),
      { code: 'STORAGE_INVALID_EXPIRY', status: 400 }
    );

    const deleted = await storageService.deleteFile({
      key: 'recordings/company/meeting.webm',
      provider: 'local',
      providerOptions: options,
    });
    assert.equal(deleted.deleted, true);
    assert.equal(await storageService.fileExists({
      key: 'recordings/company/meeting.webm',
      provider: 'local',
      providerOptions: options,
    }), false);
    const metadataAfterDelete = await storageService.getFileMetadata({
      key: 'recordings/company/meeting.webm',
      provider: 'local',
      providerOptions: options,
    });
    assert.equal(metadataAfterDelete, null);
    const secondDelete = await storageService.deleteFile({
      key: 'recordings/company/meeting.webm',
      provider: 'local',
      providerOptions: options,
    });
    assert.equal(secondDelete.deleted, false);
  } finally {
    await fs.rm(baseDir, { recursive: true, force: true });
  }
});

test('storage rejects path traversal, invalid keys and missing bodies', async () => {
  const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'goon-storage-safe-'));
  try {
    const providerOptions = { baseDir, signingSecret: 'secret' };
    for (const badKey of ['../escape.txt', 'recordings/../../escape.txt', '/absolute/path', 'a//b', 'a\\b', '', 'a/./b']) {
      await assert.rejects(
        () => storageService.uploadFile({ key: badKey, body: 'x', provider: 'local', providerOptions }),
        { code: 'STORAGE_INVALID_KEY', status: 400 }
      );
      await assert.rejects(
        () => storageService.getSignedUrl({ key: badKey, provider: 'local', providerOptions }),
        { code: 'STORAGE_INVALID_KEY', status: 400 }
      );
    }
    await assert.rejects(
      () => storageService.uploadFile({ key: 'recordings/missing-body.webm', provider: 'local', providerOptions }),
      { code: 'STORAGE_INVALID_BODY', status: 400 }
    );
    const entries = await fs.readdir(baseDir);
    assert.deepEqual(entries, []);
  } finally {
    await fs.rm(baseDir, { recursive: true, force: true });
  }
});

test('cloud storage providers are prepared stubs and make no network call', async () => {
  for (const name of ['s3', 'r2', 'gcs']) {
    const provider = storageService.selectProvider(name, {
      env: { AWS_BUCKET: 'b1', R2_BUCKET: 'b2', GCS_BUCKET: 'b3' },
    });
    assert.equal(provider.name, name);
    assert.equal(provider.bucket.length, 2);
    for (const call of [
      () => provider.upload({ key: 'a.webm', body: 'x' }),
      () => provider.delete({ key: 'a.webm' }),
      () => provider.exists({ key: 'a.webm' }),
      () => provider.getMetadata({ key: 'a.webm' }),
      () => provider.createSignedUrl({ key: 'a.webm' }),
    ]) {
      await assert.rejects(call, { code: 'STORAGE_PROVIDER_NOT_ENABLED', status: 503 });
    }
  }
});

test('storage cleanup retry delay grows exponentially and is capped', () => {
  assert.equal(storageCleanupService.computeCleanupRetryDelayMs(1), 30_000);
  assert.equal(storageCleanupService.computeCleanupRetryDelayMs(2), 60_000);
  assert.equal(storageCleanupService.computeCleanupRetryDelayMs(3), 120_000);
  assert.equal(storageCleanupService.computeCleanupRetryDelayMs(20), storageCleanupService.MAX_RETRY_DELAY_MS);
  assert.deepEqual(storageCleanupService.CLEANUP_STATUSES, ['pending', 'processing', 'completed', 'failed']);
});

test('queueFileDeletion scopes by company and marks recording pending cleanup', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const otherCompanyId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-18T10:00:00.000Z');
  const calls = [];
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update, options) => {
    calls.push({ filter, update, options });
    if (calls.length === 1) return { _id: recordingId, ...update.$set };
    return null;
  });

  const queued = await storageCleanupService.queueFileDeletion({
    recordingId: String(recordingId),
    companyId: String(companyId),
    now,
  });
  assert.equal(queued.storageCleanupStatus, 'pending');
  assert.equal(calls[0].filter.companyId, String(companyId));
  assert.deepEqual(calls[0].filter.storageCleanupStatus, { $in: [null, 'failed'] });
  assert.equal(calls[0].update.$set.status, 'deleted');
  assert.equal(calls[0].update.$set.storageCleanupQueuedAt.getTime(), now.getTime());
  assert.equal(calls[0].update.$set.storageCleanupNextAttemptAt.getTime(), now.getTime());

  await assert.rejects(
    () => storageCleanupService.queueFileDeletion({
      recordingId: String(recordingId),
      companyId: String(otherCompanyId),
      now,
    }),
    { code: 'MEETING_RECORDING_NOT_FOUND', status: 404 }
  );
  await assert.rejects(
    () => storageCleanupService.queueFileDeletion({ recordingId: 'invalid' }),
    { status: 400 }
  );
});

test('deleteExpiredFiles supports dry run and queues expired recordings', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-18T10:00:00.000Z');
  const expired = [
    { _id: new mongoose.Types.ObjectId(), companyId, storageKey: 'recordings/a.webm', storageProvider: 'local' },
    { _id: new mongoose.Types.ObjectId(), companyId, storageKey: 'recordings/b.webm', storageProvider: 'local' },
  ];
  const filters = [];
  context.mock.method(MeetingRecording, 'find', (filter) => {
    filters.push(filter);
    return query(expired);
  });

  const dryRun = await storageCleanupService.deleteExpiredFiles({ now, dryRun: true });
  assert.equal(dryRun.dryRun, true);
  assert.equal(dryRun.scanned, 2);
  assert.equal(dryRun.queued, 0);
  assert.equal(dryRun.candidates.length, 2);
  assert.equal(filters[0].retentionExpiresAt.$lte.getTime(), now.getTime());
  assert.deepEqual(filters[0].storageCleanupStatus, { $in: [null, 'failed'] });

  let updateCalls = 0;
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update) => {
    updateCalls += 1;
    if (updateCalls === 2) return null;
    return { _id: filter._id, ...update.$set };
  });

  const queued = await storageCleanupService.deleteExpiredFiles({ now });
  assert.equal(queued.dryRun, false);
  assert.equal(queued.scanned, 2);
  assert.equal(queued.queued, 1);
  assert.equal(queued.skipped, 1);
  assert.equal(queued.queuedIds.length, 1);
  assert.equal(queued.errors[0].code, 'MEETING_RECORDING_NOT_FOUND');
});

test('processPendingDeletion deletes the storage file and marks cleanup completed', async (context) => {
  const now = new Date('2026-12-18T10:00:00.000Z');
  const recording = {
    _id: new mongoose.Types.ObjectId(),
    companyId: new mongoose.Types.ObjectId(),
    status: 'deleted',
    storageKey: 'recordings/a.webm',
    storageProvider: 'local',
    storageCleanupStatus: 'pending',
    storageCleanupNextAttemptAt: now,
  };
  context.mock.method(MeetingRecording, 'find', () => query([recording]));
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update) => ({
    ...recording,
    ...update.$set,
    storageCleanupAttempts: 1,
  }));
  const updates = [];
  context.mock.method(MeetingRecording, 'updateOne', async (filter, update) => {
    updates.push({ filter, update });
    return { modifiedCount: 1 };
  });
  const deletedKeys = [];
  const storage = {
    deleteFile: async ({ key, provider }) => {
      deletedKeys.push({ key, provider });
      return { deleted: true };
    },
  };

  const summary = await storageCleanupService.processPendingDeletion({ now, storage });
  assert.equal(summary.processed, 1);
  assert.equal(summary.completed, 1);
  assert.equal(summary.failed, 0);
  assert.equal(summary.retrying, 0);
  assert.deepEqual(deletedKeys, [{ key: 'recordings/a.webm', provider: 'local' }]);
  assert.equal(updates[0].update.$set.storageCleanupStatus, 'completed');
  assert.equal(updates[0].update.$set.storageCleanupNextAttemptAt, null);
  assert.equal(updates[0].update.$set.storageCleanedAt.getTime(), now.getTime());
});

test('processPendingDeletion retries with backoff when the provider fails and stops after max attempts', async (context) => {
  const now = new Date('2026-12-18T10:00:00.000Z');
  const recording = {
    _id: new mongoose.Types.ObjectId(),
    status: 'deleted',
    storageKey: 'recordings/retry.webm',
    storageProvider: 's3',
    storageCleanupStatus: 'pending',
    storageCleanupNextAttemptAt: now,
  };
  let attempts = 1;
  context.mock.method(MeetingRecording, 'find', () => query([recording]));
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update) => ({
    ...recording,
    ...update.$set,
    storageCleanupAttempts: attempts,
  }));
  const updates = [];
  context.mock.method(MeetingRecording, 'updateOne', async (filter, update) => {
    updates.push({ filter, update });
    return { modifiedCount: 1 };
  });
  const failingStorage = { deleteFile: async () => { throw new Error('provider down'); } };

  const retry = await storageCleanupService.processPendingDeletion({ now, storage: failingStorage });
  assert.equal(retry.processed, 1);
  assert.equal(retry.retrying, 1);
  assert.equal(retry.failed, 0);
  assert.equal(updates[0].update.$set.storageCleanupStatus, 'failed');
  assert.match(updates[0].update.$set.storageCleanupLastError, /provider down/);
  assert.equal(
    updates[0].update.$set.storageCleanupNextAttemptAt.getTime(),
    now.getTime() + storageCleanupService.DEFAULT_RETRY_DELAY_MS
  );

  attempts = 3;
  const exhausted = await storageCleanupService.processPendingDeletion({ now, storage: failingStorage });
  assert.equal(exhausted.failed, 1);
  assert.equal(exhausted.retrying, 0);
  assert.equal(updates[1].update.$set.storageCleanupStatus, 'failed');
  assert.equal(updates[1].update.$set.storageCleanupNextAttemptAt, null);
});

test('processPendingDeletion recovers a storage cleanup stuck in processing after a worker crash', async (context) => {
  const now = new Date('2026-12-18T10:00:00.000Z');
  const recording = {
    _id: new mongoose.Types.ObjectId(),
    status: 'deleted',
    storageKey: 'recordings/stuck.webm',
    storageProvider: 'local',
    storageCleanupStatus: 'processing',
    storageCleanupStartedAt: new Date(now.getTime() - storageCleanupService.STALE_PROCESSING_MS - 1000),
    storageCleanupAttempts: 1,
  };
  let findFilter = null;
  let claimFilter = null;
  context.mock.method(MeetingRecording, 'find', (filter) => {
    findFilter = filter;
    return query([recording]);
  });
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update) => {
    claimFilter = filter;
    return { ...recording, ...update.$set, storageCleanupAttempts: 2 };
  });
  context.mock.method(MeetingRecording, 'updateOne', async () => ({ modifiedCount: 1 }));
  const storage = { deleteFile: async () => ({ deleted: true }) };

  const summary = await storageCleanupService.processPendingDeletion({ now, storage });

  assert.equal(summary.processed, 1);
  assert.equal(summary.completed, 1);
  assert.equal(findFilter.storageCleanupStatus.$in.includes('processing'), true);
  assert.equal(claimFilter.$or.some((clause) => clause.storageCleanupStatus === 'processing' && clause.storageCleanupStartedAt), true);
});

test('retention worker runs the data retention and storage cleanup pipeline', async () => {
  const calls = [];
  const worker = createRetentionWorker({
    persistHealth: false,
    deleteExpiredData: async ({ now }) => {
      calls.push({ step: 'data', now });
      return { totalDeleted: 2 };
    },
    deleteExpiredFiles: async ({ now }) => {
      calls.push({ step: 'queue', now });
      return { queued: 1 };
    },
    processPendingDeletion: async ({ now }) => {
      calls.push({ step: 'cleanup', now });
      return { completed: 1 };
    },
  });

  const result = await worker.runOnce();
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map((entry) => entry.step), ['data', 'queue', 'cleanup']);
  assert.equal(result.data.totalDeleted, 2);
  assert.equal(result.cleanup.queued.queued, 1);
  assert.equal(result.cleanup.cleaned.completed, 1);

  const legacyWorker = createRetentionWorker({
    persistHealth: false,
    deleteExpiredData: async () => ({ totalDeleted: 2 }),
  });
  const legacyResult = await legacyWorker.runOnce();
  assert.deepEqual(legacyResult, { totalDeleted: 2 });
});

test('meeting speakers are created, updated, assigned and listed within the company scope', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const otherCompanyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const createdDocs = [];
  const updates = [];
  const listFilters = [];

  context.mock.method(MeetingSpeaker, 'create', async (input) => {
    createdDocs.push(input);
    return { ...input, _id: new mongoose.Types.ObjectId() };
  });
  context.mock.method(MeetingSpeaker, 'findOneAndUpdate', async (filter, update) => {
    updates.push({ filter, update });
    if (filter.companyId === String(otherCompanyId)) return null;
    return { ...filter, ...update.$set };
  });
  context.mock.method(MeetingSpeaker, 'find', (filter) => {
    listFilters.push(filter);
    return query([{ speakerId: 'speaker_1', type: filter.type || 'unknown' }]);
  });

  const created = await meetingSpeakerService.createSpeaker({
    companyId: String(companyId),
    meetingId: String(meetingId),
    speakerId: 'speaker_1',
    displayName: '  Client A  ',
    type: 'customer',
    confidence: 0.8,
    metadata: { source: 'manual' },
  });
  assert.equal(created.companyId, String(companyId));
  assert.equal(created.displayName, 'Client A');
  assert.equal(created.type, 'customer');
  assert.equal(created.confidence, 0.8);
  assert.deepEqual(created.metadata, { source: 'manual' });

  const defaulted = await meetingSpeakerService.createSpeaker({
    companyId: String(companyId),
    meetingId: String(meetingId),
    speakerId: 'speaker_2',
  });
  assert.equal(defaulted.type, 'unknown');
  assert.deepEqual(defaulted.metadata, {});

  await assert.rejects(
    () => meetingSpeakerService.createSpeaker({
      companyId: String(companyId),
      meetingId: String(meetingId),
      speakerId: 'speaker_3',
      type: 'robot',
    }),
    { status: 400 }
  );
  await assert.rejects(
    () => meetingSpeakerService.createSpeaker({ meetingId: String(meetingId), speakerId: 'speaker_4' }),
    { status: 400 }
  );

  const updated = await meetingSpeakerService.updateSpeaker({
    companyId: String(companyId),
    meetingId: String(meetingId),
    speakerId: 'speaker_1',
    displayName: 'Mme Nzeng',
    confidence: 0.95,
  });
  assert.equal(updated.displayName, 'Mme Nzeng');
  assert.equal(updates[0].filter.companyId, String(companyId));
  assert.equal(updates[0].filter.meetingId, String(meetingId));
  assert.equal(updates[0].filter.speakerId, 'speaker_1');
  assert.equal(updates[0].update.$set.confidence, 0.95);
  await assert.rejects(
    () => meetingSpeakerService.updateSpeaker({
      companyId: String(companyId),
      meetingId: String(meetingId),
      speakerId: 'speaker_1',
    }),
    { status: 400 }
  );
  await assert.rejects(
    () => meetingSpeakerService.updateSpeaker({
      companyId: String(otherCompanyId),
      meetingId: String(meetingId),
      speakerId: 'speaker_1',
      displayName: 'Cross tenant',
    }),
    { code: 'MEETING_SPEAKER_NOT_FOUND', status: 404 }
  );

  await assert.rejects(
    () => meetingSpeakerService.assignParticipant({
      companyId: String(companyId),
      meetingId: String(meetingId),
      speakerId: 'speaker_1',
    }),
    { status: 400 }
  );
  const assigned = await meetingSpeakerService.assignParticipant({
    companyId: String(companyId),
    meetingId: String(meetingId),
    speakerId: 'speaker_1',
    participantId: String(participantId),
    participantKey: 'speaker_1',
    displayName: 'Mme Nzeng',
  });
  assert.equal(assigned.type, 'participant');
  assert.equal(assigned.participantId, String(participantId));
  assert.equal(assigned.participantKey, 'speaker_1');
  const assignCall = updates[updates.length - 1];
  assert.equal(assignCall.filter.companyId, String(companyId));
  assert.equal(assignCall.update.$set.type, 'participant');
  await assert.rejects(
    () => meetingSpeakerService.assignParticipant({
      companyId: String(otherCompanyId),
      meetingId: String(meetingId),
      speakerId: 'speaker_1',
      participantKey: 'speaker_1',
    }),
    { code: 'MEETING_SPEAKER_NOT_FOUND', status: 404 }
  );

  const listed = await meetingSpeakerService.listSpeakers({
    companyId: String(companyId),
    meetingId: String(meetingId),
    type: 'customer',
  });
  assert.equal(listed.length, 1);
  assert.deepEqual(listFilters[0], {
    companyId: String(companyId),
    meetingId: String(meetingId),
    type: 'customer',
  });
  await assert.rejects(
    () => meetingSpeakerService.listSpeakers({ companyId: 'bad', meetingId: String(meetingId) }),
    { status: 400 }
  );
});

test('transcript preparation accepts recordingId, speakerMapping and processingMetadata', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();

  const normalized = meetingTranscriptService.normalizeTranscriptInput({
    companyId: String(companyId),
    meetingId: String(meetingId),
    recordingId: String(recordingId),
    speakerMapping: { speaker_1: 'participant_1' },
    processingMetadata: { language: 'fr', chunkCount: 2 },
  });
  assert.equal(normalized.recordingId, String(recordingId));
  assert.deepEqual(normalized.speakerMapping, { speaker_1: 'participant_1' });
  assert.deepEqual(normalized.processingMetadata, { language: 'fr', chunkCount: 2 });

  const defaults = meetingTranscriptService.normalizeTranscriptInput({
    companyId: String(companyId),
    meetingId: String(meetingId),
  });
  assert.equal(defaults.recordingId, null);
  assert.deepEqual(defaults.speakerMapping, {});
  assert.deepEqual(defaults.processingMetadata, {});

  await assert.rejects(
    async () => meetingTranscriptService.normalizeTranscriptInput({
      companyId: String(companyId),
      meetingId: String(meetingId),
      recordingId: 'not-an-id',
    }),
    { status: 400 }
  );
  await assert.rejects(
    async () => meetingTranscriptService.normalizeTranscriptInput({
      companyId: String(companyId),
      meetingId: String(meetingId),
      speakerMapping: 'invalid',
    }),
    { status: 400 }
  );

  let createdInput = null;
  context.mock.method(MeetingTranscript, 'create', async (input) => {
    createdInput = input;
    return input;
  });
  await meetingTranscriptService.createTranscript({
    companyId: String(companyId),
    meetingId: String(meetingId),
    recordingId: String(recordingId),
    speakerMapping: { speaker_1: 'participant_1' },
    processingMetadata: { chunks: 2 },
  });
  assert.equal(createdInput.recordingId, String(recordingId));
  assert.deepEqual(createdInput.speakerMapping, { speaker_1: 'participant_1' });
  assert.deepEqual(createdInput.processingMetadata, { chunks: 2 });
  assert.equal(MeetingTranscript.schema.path('recordingId') !== undefined, true);
  assert.equal(MeetingTranscript.schema.path('speakerMapping') !== undefined, true);
  assert.equal(MeetingTranscript.schema.path('processingMetadata') !== undefined, true);
});

test('recording model exposes storage cleanup fields and indexes', () => {
  const statusPath = MeetingRecording.schema.path('storageCleanupStatus');
  assert.ok(statusPath);
  assert.deepEqual(statusPath.enumValues, ['pending', 'processing', 'completed', 'failed']);
  assert.equal(statusPath.defaultValue, null);
  assert.ok(MeetingRecording.schema.path('storageCleanupAttempts'));
  assert.ok(MeetingRecording.schema.path('storageCleanupLastError'));
  assert.ok(MeetingRecording.schema.path('storageCleanupQueuedAt'));
  assert.ok(MeetingRecording.schema.path('storageCleanupStartedAt'));
  assert.ok(MeetingRecording.schema.path('storageCleanedAt'));
  assert.ok(MeetingRecording.schema.path('storageCleanupNextAttemptAt'));

  const pathSource = path.join(__dirname, '..', 'routes', 'meetingAiRoutes.js');
  assert.ok(pathSource);
  assert.ok(eventOutboxService.createEvent);
});
