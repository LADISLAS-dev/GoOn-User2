const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

const MeetingEventOutbox = require('../models/MeetingEventOutbox');
const MeetingRecording = require('../models/MeetingRecording');
const MeetingWorkerHealth = require('../models/MeetingWorkerHealth');
const MeetingSession = require('../models/MeetingSession');
const MeetingTranscript = require('../models/MeetingTranscript');
const MeetingMemory = require('../models/MeetingMemory');
const MeetingFile = require('../models/MeetingFile');
const MeetingSettings = require('../models/MeetingSettings');
const MeetingJob = require('../models/MeetingJob');
const MeetingAIRequestLog = require('../models/MeetingAIRequestLog');
const MeetingAnalytics = require('../models/MeetingAnalytics');
const MeetingUsage = require('../models/MeetingUsage');
const rbacService = require('../services/rbacService');
const eventBusService = require('../services/eventBusService');
const eventOutboxService = require('../services/eventOutboxService');
const meetingRecordingService = require('../services/meetingRecordingService');
const retentionService = require('../services/retentionService');
const meetingOperationsService = require('../services/meetingOperationsService');
const meetingMetricsService = require('../services/meetingMetricsService');
const meetingJobService = require('../services/meetingJobService');
const workerManager = require('../workers/workerManager');
const { createBaseWorker } = require('../workers/workerRuntime');
const { createEventOutboxWorker } = require('../workers/eventOutboxWorker');
const { createMeetingJobWorker, defaultMeetingJobHandler } = require('../workers/meetingJobWorker');
const { createRetentionWorker } = require('../workers/retentionWorker');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.sort = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

function response() {
  return {
    statusCode: undefined,
    headers: {},
    sent: undefined,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    setHeader(name, value) { this.headers[String(name).toLowerCase()] = value; return this; },
    send(value) { this.sent = value; return this; },
  };
}

function loadRouter() {
  const routePath = require.resolve('../routes/meetingAiRoutes');
  delete require.cache[routePath];
  return require(routePath);
}

function getHandler(router, pathName, method) {
  const layer = router.stack.find((entry) => entry.route?.path === pathName && entry.route.methods[method]);
  assert.ok(layer, `route ${method.toUpperCase()} ${pathName} exists`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function ownerAccess(companyId, userId) {
  return { user: { _id: userId }, company: { _id: companyId }, isOwner: true, role: null };
}

function mockExpiredQueries(context, { byModel = {}, filters = [] } = {}) {
  for (const model of [MeetingSession, MeetingTranscript, MeetingMemory, MeetingFile, MeetingRecording]) {
    context.mock.method(model, 'find', (filter) => {
      filters.push({ model: model.modelName, filter });
      return query(byModel[model.modelName] || []);
    });
  }
}

test('phase 1.7 models validate recording, worker health and outbox lock fields', () => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();

  const recording = new MeetingRecording({ companyId, meetingId });
  assert.equal(recording.validateSync(), undefined);
  assert.equal(recording.status, 'pending');
  assert.equal(recording.storageProvider, 's3');
  assert.equal(recording.fileType, 'audio');
  assert.equal(recording.mimeType, 'audio/webm');
  assert.ok(new MeetingRecording({ companyId, meetingId, status: 'unknown' }).validateSync()?.errors?.status);
  assert.ok(new MeetingRecording({ companyId, meetingId, storageProvider: 'azure' }).validateSync()?.errors?.storageProvider);
  assert.ok(new MeetingRecording({ meetingId }).validateSync()?.errors?.companyId);

  const health = new MeetingWorkerHealth({ workerName: 'meetingEventOutbox' });
  assert.equal(health.validateSync(), undefined);
  assert.equal(health.running, false);
  assert.equal(health.status, 'stopped');
  assert.ok(new MeetingWorkerHealth({}).validateSync()?.errors?.workerName);
  assert.ok(MeetingWorkerHealth.schema.indexes().some(([keys, options]) => keys.workerName === 1 && options.unique));

  const outbox = new MeetingEventOutbox({ eventId: 'evt_lock', eventType: 'meeting.created', aggregateId: 'a' });
  assert.equal(outbox.lockedAt, null);
  assert.equal(outbox.validateSync(), undefined);
});

test('event bus recognises the new Phase 1.7 meeting event types', () => {
  const types = eventBusService.listMeetingEventTypes();
  for (const type of ['meeting.cancelled', 'meeting.settings.updated', 'meeting.feature.updated']) {
    assert.equal(types.includes(type), true, `${type} is registered`);
    assert.equal(eventBusService.normalizeEventType(type), type);
  }
  assert.throws(() => eventBusService.normalizeEventType('meeting.unknown'), { code: 'INVALID_MEETING_EVENT' });
});

test('outbox createEvent writes with a MongoDB transaction session when provided', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const calls = [];
  context.mock.method(MeetingEventOutbox, 'create', async (docs, options) => {
    calls.push({ docs, options });
    if (Array.isArray(docs)) return docs.map((doc) => ({ ...doc, _id: new mongoose.Types.ObjectId() }));
    return { ...docs, _id: new mongoose.Types.ObjectId() };
  });

  const transactionSession = { id: 'tx-session-1' };
  const created = await eventOutboxService.createEvent({
    eventType: 'meeting.created',
    aggregateId: String(meetingId),
    payload: { companyId: String(companyId), meetingId: String(meetingId), data: { status: 'scheduled' } },
    session: transactionSession,
  });

  assert.equal(calls.length, 1);
  assert.equal(Array.isArray(calls[0].docs), true);
  assert.equal(calls[0].docs.length, 1);
  assert.equal(calls[0].options.session, transactionSession);
  assert.equal(calls[0].docs[0].status, 'pending');
  assert.equal(created.status, 'pending');
  assert.equal(created.aggregateType, 'meeting');

  await eventOutboxService.createEvent({
    eventType: 'meeting.started',
    aggregateId: String(meetingId),
    payload: { companyId: String(companyId) },
  });
  assert.equal(calls.length, 2);
  assert.equal(Array.isArray(calls[1].docs), false);
  assert.equal(calls[1].options, undefined);
});

test('outbox lockEvent claims one due event atomically and detects stale locks', async (context) => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const calls = [];
  context.mock.method(MeetingEventOutbox, 'findOneAndUpdate', async (filter, update, options) => {
    calls.push({ filter, update, options });
    return { _id: new mongoose.Types.ObjectId(), eventId: 'evt_lock', status: 'processing', attempts: 1 };
  });

  const locked = await eventOutboxService.lockEvent('evt_lock', { now });
  assert.equal(locked.status, 'processing');
  assert.equal(calls[0].filter.eventId, 'evt_lock');
  assert.equal(calls[0].filter.$or.length, 2);
  assert.deepEqual(calls[0].filter.$or[0], { status: { $in: ['pending', 'failed'] }, runAt: { $lte: now } });
  assert.equal(calls[0].filter.$or[1].status, 'processing');
  assert.equal(calls[0].filter.$or[1].lockedAt.$lte.getTime(), now.getTime() - eventOutboxService.STALE_LOCK_MS);
  assert.equal(calls[0].update.$set.status, 'processing');
  assert.equal(calls[0].update.$set.lockedAt.getTime(), now.getTime());
  assert.equal(calls[0].update.$inc.attempts, 1);
  assert.equal(calls[0].options.new, true);

  await eventOutboxService.lockEvent(null, { now, staleMs: 60000 });
  assert.equal(calls[1].filter.eventId, undefined);
  assert.equal(calls[1].options.sort.runAt, 1);
  assert.equal(calls[1].filter.$or[1].lockedAt.$lte.getTime(), now.getTime() - 60000);
});

test('outbox publishEvent completes once, retries on transport error and dead-letters at maxAttempts', async (context) => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const updates = [];
  context.mock.method(MeetingEventOutbox, 'findOneAndUpdate', async (filter, update) => {
    updates.push({ filter, update });
    return { ...filter, ...update.$set };
  });

  const okEvent = { _id: new mongoose.Types.ObjectId(), eventId: 'evt_ok', eventType: 'meeting.created', attempts: 1, maxAttempts: 3 };
  const dispatched = [];
  const ok = await eventOutboxService.publishEvent(okEvent, {
    now,
    dispatcher: async (event) => { dispatched.push(event.eventId); },
  });
  assert.equal(ok.published, true);
  assert.equal(ok.status, 'completed');
  assert.deepEqual(dispatched, ['evt_ok']);
  assert.equal(updates[0].filter._id, okEvent._id);
  assert.equal(updates[0].update.$set.status, 'completed');
  assert.equal(updates[0].update.$set.processedAt.getTime(), now.getTime());

  updates.length = 0;
  const retryEvent = { _id: new mongoose.Types.ObjectId(), eventId: 'evt_retry', eventType: 'meeting.created', attempts: 1, maxAttempts: 3 };
  const retried = await eventOutboxService.publishEvent(retryEvent, {
    now,
    dispatcher: async () => { throw new Error('transport down'); },
  });
  assert.equal(retried.published, false);
  assert.equal(retried.status, 'failed');
  assert.equal(updates[0].update.$set.status, 'failed');
  assert.equal(updates[0].update.$set.lastError, 'transport down');
  assert.equal(updates[0].update.$set.runAt.getTime(), now.getTime() + eventOutboxService.DEFAULT_RETRY_DELAY_MS);
  assert.equal(updates[0].update.$set.processedAt, null);

  updates.length = 0;
  const deadEvent = { _id: new mongoose.Types.ObjectId(), eventId: 'evt_dead', eventType: 'meeting.created', attempts: 3, maxAttempts: 3 };
  const dead = await eventOutboxService.publishEvent(deadEvent, {
    now,
    dispatcher: async () => { throw new Error('still down'); },
  });
  assert.equal(dead.published, false);
  assert.equal(dead.status, 'dead_letter');
  assert.equal(updates[0].update.$set.status, 'dead_letter');
  assert.equal(updates[0].update.$set.lastError, 'still down');
  assert.equal(updates[0].update.$set.processedAt.getTime(), now.getTime());

  updates.length = 0;
  await eventOutboxService.moveToDeadLetter('evt_manual_dead', new Error('manual dead letter'), { now });
  assert.deepEqual(updates[0].filter, { eventId: 'evt_manual_dead' });
  assert.equal(updates[0].update.$set.status, 'dead_letter');
  assert.equal(updates[0].update.$set.lastError, 'manual dead letter');
  assert.equal(updates[0].update.$set.processedAt.getTime(), now.getTime());
});

test('outbox processPendingEvents publishes an event once even with concurrent claims', async (context) => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const candidate = {
    _id: new mongoose.Types.ObjectId(),
    eventId: 'evt_once',
    eventType: 'meeting.started',
    aggregateId: 'meeting-1',
    aggregateType: 'meeting',
    payload: { companyId: 'company-1', data: { status: 'recording' } },
    status: 'pending',
    attempts: 0,
    maxAttempts: 3,
  };
  let claimCalls = 0;
  let dispatcherCalls = 0;
  context.mock.method(MeetingEventOutbox, 'find', () => query([candidate, candidate]));
  context.mock.method(MeetingEventOutbox, 'findOneAndUpdate', async (filter, update) => {
    if (update.$set?.status === 'processing') {
      claimCalls += 1;
      if (claimCalls > 1) return null;
      return { ...candidate, attempts: 1, status: 'processing' };
    }
    return { ...candidate, ...update.$set };
  });

  const summary = await eventOutboxService.processPendingEvents({
    now,
    dispatcher: async () => { dispatcherCalls += 1; },
  });

  assert.equal(dispatcherCalls, 1);
  assert.equal(summary.processed, 1);
  assert.equal(summary.completed, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.results.length, 1);
  assert.equal(summary.results[0].status, 'completed');
});

test('outbox processPendingEvents recovers stale processing events after a worker crash', async (context) => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const staleLockedAt = new Date(now.getTime() - eventOutboxService.STALE_LOCK_MS - 1000);
  const candidate = {
    _id: new mongoose.Types.ObjectId(),
    eventId: 'evt_stale_lock',
    eventType: 'meeting.started',
    aggregateId: 'meeting-1',
    aggregateType: 'meeting',
    payload: { companyId: 'company-1', data: { status: 'recording' } },
    status: 'processing',
    lockedAt: staleLockedAt,
    attempts: 1,
    maxAttempts: 3,
  };
  const findFilters = [];
  const claimFilters = [];
  let dispatcherCalls = 0;
  context.mock.method(MeetingEventOutbox, 'find', (filter) => {
    findFilters.push(filter);
    return query([candidate]);
  });
  context.mock.method(MeetingEventOutbox, 'findOneAndUpdate', async (filter, update) => {
    if (update.$set?.status === 'processing') {
      claimFilters.push(filter);
      return { ...candidate, ...update.$set, attempts: 2 };
    }
    return { ...candidate, ...update.$set };
  });

  const summary = await eventOutboxService.processPendingEvents({
    now,
    dispatcher: async () => { dispatcherCalls += 1; },
  });

  assert.equal(dispatcherCalls, 1);
  assert.equal(summary.processed, 1);
  assert.equal(summary.completed, 1);
  assert.equal(findFilters[0].status.$in.includes('processing'), true);
  assert.equal(claimFilters[0].$or.some((clause) => clause.status === 'processing' && clause.lockedAt), true);
});

test('event outbox worker runs pending events and reports health', async () => {
  const fixedNow = new Date('2026-12-17T10:00:00.000Z');
  const calls = [];
  const worker = createEventOutboxWorker({
    intervalMs: 100000,
    limit: 10,
    persistHealth: false,
    now: () => fixedNow,
    processPendingEvents: async (options) => {
      calls.push(options);
      return { processed: 1, completed: 1 };
    },
  });

  assert.equal(worker.name, 'meetingEventOutbox');
  const result = await worker.runOnce();
  assert.deepEqual(result, { processed: 1, completed: 1 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].limit, 10);
  assert.equal(calls[0].now.getTime(), fixedNow.getTime());

  let health = worker.getHealth();
  assert.equal(health.totalRuns, 1);
  assert.equal(health.totalErrors, 0);
  assert.equal(health.lastError, '');
  assert.equal(health.lastHeartbeatAt.getTime(), fixedNow.getTime());
  assert.equal(health.lastSuccessAt.getTime(), fixedNow.getTime());
  assert.equal(health.status, 'stopped');

  worker.start();
  health = worker.getHealth();
  assert.equal(health.running, true);
  assert.equal(health.status, 'running');
  const stopped = await worker.stop();
  assert.equal(stopped.running, false);
  assert.equal(stopped.status, 'stopped');
  assert.ok(stopped.stoppedAt instanceof Date);
});

test('worker manager starts, stops, reports degraded health and persists heartbeats', async (context) => {
  workerManager.resetWorkers();
  try {
    const persisted = [];
    const healthModel = {
      updateOne: async (filter, update, options) => {
        persisted.push({ filter, update, options });
      },
    };

    let okTicks = 0;
    const okWorker = createBaseWorker({
      name: 'okWorker',
      intervalMs: 100000,
      logger: { warn() {} },
      healthModel,
      now: () => new Date('2026-12-17T10:00:00.000Z'),
      tick: async () => { okTicks += 1; return { ok: true }; },
    });
    const failWorker = createBaseWorker({
      name: 'failWorker',
      intervalMs: 100000,
      persistHealth: false,
      logger: { warn() {} },
      tick: async () => { throw new Error('boom'); },
    });

    assert.equal(workerManager.registerWorker(okWorker), okWorker);
    workerManager.registerWorker(failWorker);
    assert.equal(workerManager.getWorker('okWorker'), okWorker);
    assert.throws(() => workerManager.registerWorker(okWorker), { code: 'INVALID_WORKER' });
    assert.throws(() => workerManager.registerWorker({ name: 'broken' }), { code: 'INVALID_WORKER' });

    const started = workerManager.startWorkers();
    assert.equal(started.activeWorkers, 2);
    await okWorker.runOnce();
    await failWorker.runOnce();
    await new Promise((resolve) => setImmediate(resolve));

    let health = workerManager.workerHealth();
    assert.equal(health.totalWorkers, 2);
    assert.equal(health.activeWorkers, 2);
    assert.equal(health.degradedWorkers, 1);
    assert.equal(health.status, 'degraded');
    assert.ok(okTicks >= 1);
    const okEntry = health.workers.find((entry) => entry.name === 'okWorker');
    const failEntry = health.workers.find((entry) => entry.name === 'failWorker');
    assert.ok(okEntry.lastSuccessAt instanceof Date);
    assert.equal(okEntry.lastError, '');
    assert.ok(failEntry.totalErrors >= 1);
    assert.equal(failEntry.lastError, 'boom');
    assert.equal(failEntry.status, 'degraded');
    assert.ok(persisted.length >= 1);
    assert.equal(persisted[persisted.length - 1].filter.workerName, 'okWorker');
    assert.equal(persisted[persisted.length - 1].update.$set.workerName, 'okWorker');
    assert.equal(persisted[persisted.length - 1].options.upsert, true);

    await workerManager.stopWorkers();
    health = workerManager.workerHealth();
    assert.equal(health.activeWorkers, 0);
    assert.equal(health.status, 'stopped');
    assert.equal(health.workers.every((entry) => entry.running === false), true);
  } finally {
    workerManager.resetWorkers();
  }
  assert.equal(workerManager.workerHealth().totalWorkers, 0);
});

test('meeting job worker processes configured jobs and refuses AI execution by default', async () => {
  const fixedNow = new Date('2026-12-17T10:00:00.000Z');
  const calls = [];
  const worker = createMeetingJobWorker({
    intervalMs: 100000,
    persistHealth: false,
    maxJobsPerTick: 2,
    now: () => fixedNow,
    handler: async () => ({ ok: true }),
    processNextQueuedMeetingJob: async (handler, options) => {
      calls.push({ handler, options });
      return calls.length === 1 ? { status: 'completed' } : null;
    },
  });

  const result = await worker.runOnce();
  assert.deepEqual(result, { processed: 1, results: ['completed'] });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.now.getTime(), fixedNow.getTime());
  assert.equal(typeof calls[0].handler, 'function');
  const health = worker.getHealth();
  assert.equal(health.totalRuns, 1);
  assert.equal(health.totalErrors, 0);

  await assert.rejects(
    () => defaultMeetingJobHandler({ type: 'TRANSCRIPTION' }),
    { code: 'AI_EXECUTION_DISABLED', status: 503 }
  );

  const failingWorker = createMeetingJobWorker({
    intervalMs: 100000,
    persistHealth: false,
    logger: { warn() {} },
    processNextQueuedMeetingJob: async () => { throw new Error('queue unavailable'); },
  });
  const failed = await failingWorker.runOnce();
  assert.equal(failed.error, 'queue unavailable');
  assert.equal(failingWorker.getHealth().totalErrors, 1);
  assert.equal(failingWorker.getHealth().lastError, 'queue unavailable');
});

test('retention worker invokes deleteExpiredData on each tick', async () => {
  const fixedNow = new Date('2026-12-18T03:00:00.000Z');
  const calls = [];
  const worker = createRetentionWorker({
    intervalMs: 100000,
    persistHealth: false,
    now: () => fixedNow,
    deleteExpiredData: async (options) => {
      calls.push(options);
      return { totalDeleted: 2 };
    },
  });
  assert.equal(worker.name, 'meetingRetention');
  const result = await worker.runOnce();
  assert.deepEqual(result, { totalDeleted: 2 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].now.getTime(), fixedNow.getTime());
  assert.equal(worker.getHealth().totalRuns, 1);
});

test('meeting recording service validates input and runs the upload lifecycle scoped by company', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const otherCompanyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-17T10:00:00.000Z');
  const created = [];

  context.mock.method(MeetingRecording, 'create', async (input) => {
    created.push(input);
    return { ...input, _id: recordingId };
  });

  await meetingRecordingService.createRecording({
    companyId: String(companyId),
    meetingId: String(meetingId),
    storageProvider: ' R2 ',
    storageKey: ' recordings/meeting.webm ',
    fileType: 'audio',
    mimeType: 'audio/webm',
    size: 1024,
    duration: 30,
    encryptionVersion: 2,
    retentionDays: 7,
    metadata: { codec: 'opus' },
    now,
  });

  assert.equal(created.length, 1);
  assert.equal(created[0].status, 'pending');
  assert.equal(created[0].storageProvider, 'r2');
  assert.equal(created[0].storageKey, 'recordings/meeting.webm');
  assert.equal(created[0].encryptionVersion, 2);
  assert.equal(created[0].size, 1024);
  assert.equal(created[0].duration, 30);
  assert.deepEqual(created[0].metadata, { codec: 'opus' });
  assert.equal(created[0].retentionExpiresAt.getTime(), now.getTime() + 7 * 24 * 60 * 60 * 1000);

  await assert.rejects(() => meetingRecordingService.createRecording(null), { code: 'INVALID_MEETING_RECORDING' });
  await assert.rejects(
    () => meetingRecordingService.createRecording({ companyId: 'bad', meetingId: String(meetingId) }),
    { status: 400 }
  );
  await assert.rejects(
    () => meetingRecordingService.createRecording({ companyId: String(companyId), meetingId: String(meetingId), storageProvider: 'azure' }),
    { status: 400 }
  );
  await assert.rejects(
    () => meetingRecordingService.createRecording({ companyId: String(companyId), meetingId: String(meetingId), mimeType: 'not a mime' }),
    { status: 400 }
  );
  await assert.rejects(
    () => meetingRecordingService.createRecording({ companyId: String(companyId), meetingId: String(meetingId), encryptionVersion: 0 }),
    { status: 400 }
  );
  await assert.rejects(
    () => meetingRecordingService.createRecording({ companyId: String(companyId), meetingId: String(meetingId), size: -1 }),
    { status: 400 }
  );

  const calls = [];
  let returnNull = false;
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update) => {
    calls.push({ filter, update });
    if (returnNull) return null;
    return { _id: recordingId, ...update.$set };
  });

  const uploading = await meetingRecordingService.startUpload({
    companyId: String(companyId),
    recordingId: String(recordingId),
    storageKey: 'recordings/abc.webm',
    size: 2048,
    now,
  });
  assert.equal(uploading.status, 'uploading');
  assert.equal(calls[0].filter.companyId, String(companyId));
  assert.deepEqual(calls[0].filter.status.$in, ['pending', 'failed']);
  assert.equal(calls[0].update.$set.status, 'uploading');
  assert.equal(calls[0].update.$set.startedUploadAt.getTime(), now.getTime());
  assert.equal(calls[0].update.$set.storageKey, 'recordings/abc.webm');
  assert.equal(calls[0].update.$set.size, 2048);

  const uploaded = await meetingRecordingService.completeUpload({
    companyId: String(companyId),
    recordingId: String(recordingId),
    storageKey: 'recordings/final.webm',
    size: 4096,
    duration: 61,
    now,
  });
  assert.equal(uploaded.status, 'uploaded');
  assert.equal(calls[1].filter.companyId, String(companyId));
  assert.deepEqual(calls[1].filter.status.$in, ['uploading', 'pending']);
  assert.equal(calls[1].update.$set.status, 'uploaded');
  assert.equal(calls[1].update.$set.uploadedAt.getTime(), now.getTime());
  assert.equal(calls[1].update.$set.duration, 61);

  const deleted = await meetingRecordingService.deleteRecording({
    companyId: String(companyId),
    recordingId: String(recordingId),
    now,
  });
  assert.equal(deleted.status, 'deleted');
  assert.equal(calls[2].filter.companyId, String(companyId));
  assert.equal(calls[2].filter.status.$ne, 'deleted');
  assert.equal(calls[2].update.$set.deletedAt.getTime(), now.getTime());

  returnNull = true;
  await assert.rejects(
    () => meetingRecordingService.deleteRecording({ companyId: String(otherCompanyId), recordingId: String(recordingId) }),
    { code: 'MEETING_RECORDING_NOT_FOUND', status: 404 }
  );
  await assert.rejects(
    () => meetingRecordingService.startUpload({ companyId: String(otherCompanyId), recordingId: String(recordingId) }),
    { code: 'MEETING_RECORDING_NOT_FOUND', status: 404 }
  );

  let getFilter = null;
  context.mock.method(MeetingRecording, 'findOne', (filter) => {
    getFilter = filter;
    return query({ _id: recordingId, companyId, status: 'uploaded' });
  });
  const fetched = await meetingRecordingService.getRecording({ companyId: String(companyId), recordingId: String(recordingId) });
  assert.equal(fetched.status, 'uploaded');
  assert.equal(getFilter.companyId, String(companyId));
  assert.equal(getFilter._id, String(recordingId));
  await assert.rejects(
    () => meetingRecordingService.getRecording({ companyId: String(companyId), recordingId: 'bad' }),
    { status: 400 }
  );

  assert.match(meetingRecordingService.getStorageAdapter('s3').label, /S3/);
  assert.match(meetingRecordingService.getStorageAdapter('r2').label, /R2/);
  assert.match(meetingRecordingService.getStorageAdapter('gcs').label, /Google/);
  assert.throws(() => meetingRecordingService.getStorageAdapter('ftp'), { status: 400 });
});

test('retention findExpiredData gathers expired records across collections and scopes by company', async (context) => {
  const companyId = new mongoose.Types.ObjectId().toString();
  const now = new Date('2026-12-17T10:00:00.000Z');
  const filters = [];
  const sessionId = new mongoose.Types.ObjectId();
  const transcriptId = new mongoose.Types.ObjectId();
  const fileId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  mockExpiredQueries(context, {
    filters,
    byModel: {
      MeetingSession: [{ _id: sessionId, companyId, retentionExpiresAt: now }],
      MeetingTranscript: [{ _id: transcriptId, companyId, retentionExpiresAt: now }],
      MeetingFile: [{ _id: fileId, companyId, retentionExpiresAt: now }],
      MeetingRecording: [{ _id: recordingId, companyId, retentionExpiresAt: now, storageKey: 'audio/key.webm', storageProvider: 's3' }],
    },
  });

  const found = await retentionService.findExpiredData({ companyId, now, limit: 50 });
  assert.equal(found.total, 4);
  assert.deepEqual(found.counts, { sessions: 1, transcripts: 1, memories: 0, files: 1, recordings: 1 });
  assert.equal(found.items.recordings[0].storageKey, 'audio/key.webm');
  assert.equal(filters.length, 5);
  for (const entry of filters) {
    assert.equal(entry.filter.companyId, companyId);
    assert.equal(entry.filter.retentionExpiresAt.$lte.getTime(), now.getTime());
    assert.equal(entry.filter.retentionExpiresAt.$ne, null);
  }
  await assert.rejects(() => retentionService.findExpiredData({ companyId: 'bad', now }), { status: 400 });
  await assert.rejects(() => retentionService.findExpiredData({ companyId, now: 'invalid' }), { status: 400 });
});

test('retention deleteExpiredData removes expired records, marks recordings deleted and supports dry run', async (context) => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const sessionId = new mongoose.Types.ObjectId();
  const transcriptId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  mockExpiredQueries(context, {
    byModel: {
      MeetingSession: [{ _id: sessionId }],
      MeetingTranscript: [{ _id: transcriptId }],
      MeetingFile: [],
      MeetingRecording: [{ _id: recordingId, storageKey: 'audio/key.webm', storageProvider: 's3' }],
    },
  });

  const deleteCalls = [];
  for (const model of [MeetingSession, MeetingTranscript, MeetingMemory, MeetingFile]) {
    context.mock.method(model, 'deleteMany', async (filter) => {
      deleteCalls.push({ model: model.modelName, filter });
      return { deletedCount: filter._id.$in.length };
    });
  }
  const recordingUpdates = [];
  context.mock.method(MeetingRecording, 'updateMany', async (filter, update) => {
    recordingUpdates.push({ filter, update });
    return { modifiedCount: 1 };
  });

  const result = await retentionService.deleteExpiredData({ now });
  assert.equal(result.dryRun, false);
  assert.deepEqual(result.deleted, { sessions: 1, transcripts: 1, memories: 0, files: 0, recordings: 1 });
  assert.equal(result.totalDeleted, 3);
  assert.deepEqual(result.storageCleanupPending, [
    { recordingId: String(recordingId), storageProvider: 's3', storageKey: 'audio/key.webm' },
  ]);
  assert.equal(deleteCalls.length, 2);
  assert.equal(recordingUpdates.length, 1);
  assert.equal(recordingUpdates[0].filter._id.$in[0], recordingId);
  assert.equal(recordingUpdates[0].update.$set.status, 'deleted');
  assert.equal(recordingUpdates[0].update.$set.deletedAt.getTime(), now.getTime());

  const dryRun = await retentionService.deleteExpiredData({ now, dryRun: true });
  assert.equal(dryRun.dryRun, true);
  assert.equal(dryRun.totalDeleted, 0);
  assert.equal(deleteCalls.length, 2);
  assert.equal(recordingUpdates.length, 1);
});

test('retention anonymizeData removes PII from expired records', async (context) => {
  const companyId = new mongoose.Types.ObjectId().toString();
  const now = new Date('2026-12-17T10:00:00.000Z');
  const sessionId = new mongoose.Types.ObjectId();
  const transcriptId = new mongoose.Types.ObjectId();
  const memoryId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  mockExpiredQueries(context, {
    byModel: {
      MeetingSession: [{ _id: sessionId }],
      MeetingTranscript: [{ _id: transcriptId }],
      MeetingMemory: [{ _id: memoryId }],
      MeetingRecording: [{ _id: recordingId }],
    },
  });

  const updates = [];
  for (const model of [MeetingSession, MeetingTranscript, MeetingMemory, MeetingRecording]) {
    context.mock.method(model, 'updateMany', async (filter, update) => {
      updates.push({ model: model.modelName, filter, update });
      return { modifiedCount: 1 };
    });
  }

  const result = await retentionService.anonymizeData({ companyId, now });
  assert.equal(result.total, 4);
  assert.deepEqual(result.counts, { sessions: 1, transcripts: 1, memories: 1, recordings: 1 });
  assert.equal(updates.length, 4);
  for (const entry of updates) assert.equal(entry.filter.companyId, companyId);
  const byModel = Object.fromEntries(updates.map((entry) => [entry.model, entry]));
  assert.equal(byModel.MeetingSession.update.$set.title, 'Réunion anonymisée');
  assert.equal(byModel.MeetingSession.update.$set.objectives, '');
  assert.equal(byModel.MeetingSession.update.$set.status, 'expired');
  assert.deepEqual(byModel.MeetingTranscript.update.$set.segments, []);
  assert.deepEqual(byModel.MeetingTranscript.update.$set.metadata, { anonymized: true });
  assert.equal(byModel.MeetingMemory.update.$set.content, 'Contenu anonymisé');
  assert.equal(byModel.MeetingMemory.update.$set.status, 'archived');
  assert.equal(byModel.MeetingMemory.update.$set.encrypted, false);
  assert.deepEqual(byModel.MeetingMemory.update.$set.tags, []);
  assert.equal(byModel.MeetingRecording.update.$set.status, 'deleted');
  assert.equal(byModel.MeetingRecording.update.$set.deletedAt.getTime(), now.getTime());
});

test('retention report uses company MeetingSettings and defaults otherwise', async (context) => {
  const companyId = new mongoose.Types.ObjectId().toString();
  const now = new Date('2026-12-17T10:00:00.000Z');
  mockExpiredQueries(context, { byModel: {} });
  let settingsDoc = { retentionDays: 60, recordingRetentionDays: 15 };
  context.mock.method(MeetingSettings, 'findOne', () => query(settingsDoc));

  const report = await retentionService.generateRetentionReport({ companyId, now });
  assert.equal(report.generatedAt, now.toISOString());
  assert.equal(report.companyId, companyId);
  assert.equal(report.totalExpired, 0);
  assert.deepEqual(report.expired, { sessions: 0, transcripts: 0, memories: 0, files: 0, recordings: 0 });
  assert.equal(report.policy.source, 'settings');
  assert.equal(report.policy.retentionDays, 60);
  assert.equal(report.policy.recordingRetentionDays, 15);
  assert.equal(report.collections.includes('MeetingRecording'), true);

  settingsDoc = null;
  const policy = await retentionService.getRetentionPolicy({ companyId });
  assert.equal(policy.source, 'defaults');
  assert.equal(policy.retentionDays, retentionService.DEFAULT_RETENTION_DAYS);
  assert.equal(policy.recordingRetentionDays, retentionService.DEFAULT_RETENTION_DAYS);
  await assert.rejects(() => retentionService.getRetentionPolicy({ companyId: 'bad' }), { status: 400 });
});

test('meeting operations metrics aggregates jobs, events, errors, costs, usage, latency and workers', async (context) => {
  const companyId = new mongoose.Types.ObjectId().toString();
  const now = new Date('2026-12-17T10:00:00.000Z');
  let jobPipeline = null;

  context.mock.method(MeetingJob, 'aggregate', async (pipeline) => {
    jobPipeline = pipeline;
    return [
      { _id: 'queued', count: 2 },
      { _id: 'processing', count: 1 },
      { _id: 'failed', count: 3 },
      { _id: 'completed', count: 4 },
      { _id: 'retrying', count: 1 },
    ];
  });
  context.mock.method(MeetingEventOutbox, 'aggregate', async () => [
    { _id: 'pending', count: 5 },
    { _id: 'processing', count: 1 },
    { _id: 'failed', count: 2 },
    { _id: 'completed', count: 9 },
    { _id: 'dead_letter', count: 1 },
  ]);
  context.mock.method(MeetingAIRequestLog, 'countDocuments', async () => 3);
  context.mock.method(MeetingAnalytics, 'findOne', () => query({ aiCostUsd: 1.2345678, tokensInput: 1200, tokensOutput: 400 }));
  context.mock.method(MeetingUsage, 'findOne', () => query({ minutesUsed: 45, minutesLimit: 600, sessionsStarted: 3, sessionsCompleted: 2 }));
  let snapshotArgs = null;
  context.mock.method(meetingMetricsService, 'getAIMetricsSnapshot', async (args) => {
    snapshotArgs = args;
    return {
      averageLatencyMs: 1200,
      averageTranscriptionMs: 2500,
      averageSummaryMs: 900,
      successRatePct: 96.5,
      dailyCostUsd: 0.1234567,
      providerErrors: 1,
    };
  });

  const workers = {
    status: 'healthy',
    activeWorkers: 2,
    totalWorkers: 2,
    degradedWorkers: 0,
    workers: [{ name: 'meetingEventOutbox', running: true, status: 'running' }],
  };
  const metrics = await meetingOperationsService.getMeetingOperationsMetrics({ companyId, now, workers });

  assert.equal(metrics.companyId, companyId);
  assert.equal(metrics.periodKey, '2026-12');
  assert.equal(jobPipeline[0].$match.companyId instanceof mongoose.Types.ObjectId, true);
  assert.equal(metrics.jobs.active, 4);
  assert.equal(metrics.jobs.failed, 3);
  assert.equal(metrics.jobs.queued, 2);
  assert.equal(metrics.events.backlog, 8);
  assert.equal(metrics.events.deadLetter, 1);
  assert.equal(metrics.errors.failedRequests, 3);
  assert.equal(metrics.errors.failedJobs, 3);
  assert.equal(metrics.errors.providerErrors, 1);
  assert.equal(metrics.costs.aiCostUsd, 1.234568);
  assert.equal(metrics.costs.dailyCostUsd, 0.123457);
  assert.equal(metrics.costs.tokensInput, 1200);
  assert.equal(metrics.usage.minutesUsed, 45);
  assert.equal(metrics.usage.minutesLimit, 600);
  assert.equal(metrics.latency.averageLatencyMs, 1200);
  assert.equal(metrics.latency.averageTranscriptionMs, 2500);
  assert.equal(metrics.latency.successRatePct, 96.5);
  assert.equal(metrics.workers.activeWorkers, 2);
  assert.equal(snapshotArgs.periodType, 'day');
  assert.equal(snapshotArgs.companyId, companyId);

  const prometheus = meetingOperationsService.renderOperationsPrometheusMetrics(metrics);
  assert.match(prometheus, /goon_meeting_jobs_active 4/);
  assert.match(prometheus, /goon_meeting_events_pending 5/);
  assert.match(prometheus, /goon_meeting_ai_cost_usd_month 1\.234568/);
  assert.match(prometheus, /goon_meeting_usage_minutes_used 45/);
  assert.match(prometheus, /goon_meeting_workers_active 2/);
  assert.match(meetingOperationsService.renderOperationsPrometheusMetrics(metrics, { prefix: 'Bad Prefix' }), /^goon_meeting_jobs_active 4/m);

  await assert.rejects(() => meetingOperationsService.getMeetingOperationsMetrics({ companyId: 'bad', now }), { status: 400 });
  await assert.rejects(() => meetingOperationsService.getMeetingOperationsMetrics({ companyId, now: 'invalid' }), { status: 400 });
});

test('GET /meetings/metrics requires settings permission and returns JSON or Prometheus', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const calls = [];
  let accessDenied = false;
  let metricsArgs = null;

  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ companyId: requestedCompanyId, permission }) => {
    calls.push({ companyId: requestedCompanyId, permission });
    if (accessDenied) return { error: { status: 403, message: 'Permission insuffisante pour cette entreprise.' } };
    return ownerAccess(companyId, userId);
  });
  context.mock.method(meetingOperationsService, 'getMeetingOperationsMetrics', async (args) => {
    metricsArgs = args;
    return {
      jobs: { active: 4, failed: 1 },
      events: { pending: 2, failed: 0 },
      costs: { aiCostUsd: 0.5, dailyCostUsd: 0.1 },
      workers: { activeWorkers: 2 },
    };
  });
  context.mock.method(meetingOperationsService, 'renderOperationsPrometheusMetrics', (metrics) => `# prometheus jobs=${metrics.jobs.active}\n`);

  const router = loadRouter();
  const handler = getHandler(router, '/metrics', 'get');

  accessDenied = true;
  const deniedRes = response();
  await handler({ user: { uid: 'staff-user' }, query: { companyId: String(companyId) } }, deniedRes);
  assert.equal(deniedRes.statusCode, 403);
  assert.match(deniedRes.body.error, /Permission insuffisante/);
  assert.equal(calls[0].permission, 'meetings:settings:manage');
  assert.equal(metricsArgs, null);

  accessDenied = false;
  const jsonRes = response();
  await handler({ user: { uid: 'owner-firebase' }, query: { companyId: String(companyId) } }, jsonRes);
  assert.equal(jsonRes.statusCode, undefined);
  assert.equal(jsonRes.body.success, true);
  assert.equal(jsonRes.body.format, 'json');
  assert.equal(jsonRes.body.data.jobs.active, 4);
  assert.equal(metricsArgs.companyId, String(companyId));
  assert.ok(metricsArgs.now instanceof Date);

  const promRes = response();
  await handler({ user: { uid: 'owner-firebase' }, query: { companyId: String(companyId), format: 'prometheus' } }, promRes);
  assert.equal(promRes.statusCode, 200);
  assert.match(promRes.headers['content-type'], /text\/plain/);
  assert.equal(promRes.sent, '# prometheus jobs=4\n');

  const badFormatRes = response();
  await handler({ user: { uid: 'owner-firebase' }, query: { companyId: String(companyId), format: 'xml' } }, badFormatRes);
  assert.equal(badFormatRes.statusCode, 400);

  const invalidCompanyRes = response();
  await handler({ user: { uid: 'owner-firebase' }, query: { companyId: 'bad' } }, invalidCompanyRes);
  assert.equal(invalidCompanyRes.statusCode, 400);
});

test('server exposes worker health route and starts and stops meeting workers', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.equal(source.includes("app.get('/health/workers'"), true);
  assert.equal(source.includes("app.use('/v1/meetings', meetingAiRoutes)"), true);
  assert.equal(source.includes('meetingWorkerManager.startWorkers({ autoRegisterDefaults: true })'), true);
  assert.equal(source.includes('await meetingWorkerManager.stopWorkers()'), true);
});

test('meeting worker manager registers default workers on demand', () => {
  workerManager.resetWorkers();
  try {
    const list = workerManager.ensureDefaultWorkers({
      outboxIntervalMs: 100000,
      jobIntervalMs: 100000,
      retentionIntervalMs: 100000,
    });
    const names = list.map((worker) => worker.name).sort();
    assert.deepEqual(names, ['meetingEventOutbox', 'meetingJobWorker', 'meetingRetention']);
    const health = workerManager.workerHealth();
    assert.equal(health.totalWorkers, 3);
    assert.equal(health.status, 'stopped');
  } finally {
    workerManager.resetWorkers();
  }
});
