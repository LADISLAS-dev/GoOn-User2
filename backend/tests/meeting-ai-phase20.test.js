const test = require('node:test');
const assert = require('node:assert/strict');
const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');

const MeetingRecording = require('../models/MeetingRecording');
const MeetingTranscript = require('../models/MeetingTranscript');
const MeetingSpeaker = require('../models/MeetingSpeaker');
const MeetingParticipant = require('../models/MeetingParticipant');
const MeetingSession = require('../models/MeetingSession');
const MeetingJob = require('../models/MeetingJob');
const MeetingAnalytics = require('../models/MeetingAnalytics');
const MeetingAIRequestLog = require('../models/MeetingAIRequestLog');
const MeetingEventOutbox = require('../models/MeetingEventOutbox');

const meetingRecordingService = require('../services/meetingRecordingService');
const meetingTranscriptService = require('../services/meetingTranscriptService');
const meetingJobService = require('../services/meetingJobService');
const meetingTransactionService = require('../services/meetingTransactionService');
const meetingMetricsService = require('../services/meetingMetricsService');
const meetingAnalyticsService = require('../services/meetingAnalyticsService');
const aiRequestLogService = require('../services/aiRequestLogService');
const aiCostGuardService = require('../services/aiCostGuardService');
const eventOutboxService = require('../services/eventOutboxService');
const eventBusService = require('../services/eventBusService');
const auditLogService = require('../services/auditLogService');
const rbacService = require('../services/rbacService');
const storageService = require('../services/storage/storageService');
const { createS3StorageProvider } = require('../services/storage/providers/s3StorageProvider');
const { createR2StorageProvider } = require('../services/storage/providers/r2StorageProvider');
const speakerAnalysisService = require('../services/speakerAnalysisService');
const speechToTextProviderService = require('../services/transcription/speechToTextProviderService');
const transcriptionService = require('../services/transcription/transcriptionService');
const openaiWhisperProvider = require('../services/transcription/providers/openaiWhisperProvider');
const googleSTTProvider = require('../services/transcription/providers/googleSTTProvider');
const deepgramProvider = require('../services/transcription/providers/deepgramProvider');
const { defaultMeetingJobHandler } = require('../workers/meetingJobWorker');

function query(result) {
  const promise = Promise.resolve(result);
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

// ---------------------------------------------------------------------------
// Recording service
// ---------------------------------------------------------------------------

test('audio security validates extensions, MIME types and audio limits', () => {
  for (const [fileName, mimeType, extension] of [
    ['meeting.m4a', 'audio/mp4', 'm4a'],
    ['meeting.m4a', 'audio/x-m4a', 'm4a'],
    ['meeting.aac', 'audio/aac', 'aac'],
    ['meeting.wav', 'audio/wav', 'wav'],
    ['meeting.mp3', 'audio/mpeg', 'mp3'],
  ]) {
    const result = meetingRecordingService.normalizeAudioFormat({ fileName, mimeType });
    assert.equal(result.extension, extension);
    assert.equal(result.mimeType, mimeType);
  }
  assert.throws(() => meetingRecordingService.normalizeAudioFormat({ fileName: 'a.webm', mimeType: 'audio/webm' }), { code: 'INVALID_AUDIO_FORMAT' });
  assert.throws(() => meetingRecordingService.normalizeAudioFormat({ fileName: 'a.exe', mimeType: 'audio/mp4' }), { code: 'INVALID_AUDIO_FORMAT' });
  assert.throws(() => meetingRecordingService.normalizeAudioFormat({ fileName: 'a.mp3', mimeType: 'audio/mp4' }), { code: 'INVALID_AUDIO_FORMAT' });
  assert.throws(() => meetingRecordingService.normalizeAudioFormat({ fileName: 'a.m4a', mimeType: '' }), { code: 'INVALID_AUDIO_FORMAT' });

  const env = { MEETING_MAX_AUDIO_SIZE_BYTES: '1000', MEETING_MAX_AUDIO_DURATION_SEC: '60' };
  const limits = meetingRecordingService.validateAudioLimits({ size: 500, duration: 30, env });
  assert.equal(limits.maxSize, 1000);
  assert.equal(limits.maxDuration, 60);
  assert.throws(() => meetingRecordingService.validateAudioLimits({ size: 1001, duration: 10, env }), { code: 'AUDIO_FILE_TOO_LARGE', status: 413 });
  assert.throws(() => meetingRecordingService.validateAudioLimits({ size: 10, duration: 61, env }), { code: 'AUDIO_DURATION_TOO_LONG', status: 400 });
  assert.throws(() => meetingRecordingService.validateAudioLimits({ size: -1, env }), { status: 400 });
});

test('createUploadUrl returns a short-lived signed URL and tenant-scoped upload metadata', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-17T10:00:00.000Z');
  const storageCalls = [];
  const updates = [];
  context.mock.method(MeetingRecording, 'findOne', (filter) => {
    assert.equal(filter.companyId, String(companyId));
    assert.equal(filter.meetingId, String(meetingId));
    return query({
      _id: recordingId,
      companyId,
      meetingId,
      status: 'pending',
      storageProvider: 'r2',
      mimeType: 'audio/mp4',
      size: 0,
      duration: 0,
      metadata: {},
    });
  });
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update) => {
    updates.push({ filter, update });
    return { _id: recordingId, ...update.$set };
  });

  const signed = await meetingRecordingService.createUploadUrl({
    companyId,
    meetingId,
    recordingId,
    fileName: 'reunion.m4a',
    mimeType: 'audio/mp4',
    size: 2048,
    duration: 120,
    now,
    env: {},
    storage: {
      async getSignedUrl(args) {
        storageCalls.push(args);
        return {
          url: 'https://signed.r2.example/put',
          method: 'PUT',
          expiresAt: new Date(now.getTime() + args.expiresInSec * 1000).toISOString(),
          expiresInSec: args.expiresInSec,
        };
      },
    },
  });

  assert.equal(signed.uploadUrl, 'https://signed.r2.example/put');
  assert.equal(signed.recordingId, String(recordingId));
  assert.equal(signed.expiresAt, '2026-12-17T10:15:00.000Z');
  assert.equal(signed.method, 'PUT');
  assert.equal(signed.storageProvider, 'r2');
  assert.equal(signed.storageKey, `recordings/${companyId}/${meetingId}/${recordingId}.m4a`);
  assert.equal(storageCalls.length, 1);
  assert.equal(storageCalls[0].operation, 'put');
  assert.equal(storageCalls[0].expiresInSec, 900);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].filter.companyId, String(companyId));
  assert.equal(updates[0].update.$set.status, 'uploading');
  assert.equal(updates[0].update.$set.storageKey, signed.storageKey);
  assert.equal(updates[0].update.$set.mimeType, 'audio/mp4');
  assert.equal(updates[0].update.$set.metadata.fileExtension, 'm4a');
});

test('createUploadUrl rejects missing, finalized, invalid or oversized recordings', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const base = { companyId, meetingId, recordingId, fileName: 'a.m4a', mimeType: 'audio/mp4', env: {} };
  let current = null;
  context.mock.method(MeetingRecording, 'findOne', () => query(current));
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async () => {
    throw new Error('should not update');
  });

  await assert.rejects(() => meetingRecordingService.createUploadUrl(base), { code: 'MEETING_RECORDING_NOT_FOUND', status: 404 });

  current = { _id: recordingId, status: 'uploaded', storageProvider: 's3', mimeType: 'audio/mp4', metadata: {} };
  await assert.rejects(() => meetingRecordingService.createUploadUrl(base), { code: 'RECORDING_NOT_UPLOADABLE', status: 409 });

  current = { _id: recordingId, status: 'pending', storageProvider: 's3', mimeType: 'audio/mp4', metadata: {} };
  await assert.rejects(
    () => meetingRecordingService.createUploadUrl({ ...base, fileName: 'a.webm', mimeType: 'audio/webm' }),
    { code: 'INVALID_AUDIO_FORMAT', status: 400 }
  );
  await assert.rejects(
    () => meetingRecordingService.createUploadUrl({ ...base, size: 600, env: { MEETING_MAX_AUDIO_SIZE_BYTES: '500' } }),
    { code: 'AUDIO_FILE_TOO_LARGE', status: 413 }
  );
  await assert.rejects(
    () => meetingRecordingService.createUploadUrl({ ...base, expiresInSec: 5 }),
    { status: 400 }
  );
  await assert.rejects(
    () => meetingRecordingService.createUploadUrl({
      ...base,
      storage: {
        async getSignedUrl() {
          const error = new Error('disabled');
          error.code = 'STORAGE_PROVIDER_NOT_ENABLED';
          error.status = 503;
          throw error;
        },
      },
    }),
    { code: 'STORAGE_PROVIDER_NOT_ENABLED', status: 503 }
  );

  // Signed URL failure must not flip the recording to uploading.
  current = { _id: recordingId, status: 'pending', storageProvider: 's3', mimeType: 'audio/mp4', metadata: {} };
  let updated = false;
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async () => { updated = true; return null; });
  await assert.rejects(
    () => meetingRecordingService.createUploadUrl({
      ...base,
      storage: { async getSignedUrl() { throw Object.assign(new Error('down'), { code: 'STORAGE_PROVIDER_NOT_ENABLED', status: 503 }); } },
    }),
    { status: 503 }
  );
  assert.equal(updated, false);
});

test('completeRecordingUpload verifies the stored file, size and duration in the tenant scope', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-17T11:00:00.000Z');
  let recording = {
    _id: recordingId,
    companyId,
    meetingId,
    status: 'uploading',
    storageProvider: 'r2',
    storageKey: `recordings/${companyId}/${meetingId}/${recordingId}.m4a`,
    mimeType: 'audio/mp4',
    size: 0,
    duration: 0,
    metadata: { originalFileName: 'reunion.m4a' },
  };
  const updates = [];
  context.mock.method(MeetingRecording, 'findOne', () => query(recording));
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update) => {
    updates.push({ filter, update });
    return { _id: recordingId, ...update.$set };
  });
  const storage = {
    async fileExists(args) {
      assert.equal(args.key, recording.storageKey);
      assert.equal(args.provider, 'r2');
      return true;
    },
    async getFileMetadata() {
      return { size: 1234 };
    },
  };

  const completed = await meetingRecordingService.completeRecordingUpload({
    companyId, meetingId, recordingId, now, env: {}, storage,
  });
  assert.equal(completed.status, 'uploaded');
  assert.equal(completed.size, 1234);
  assert.equal(completed.duration, 0);
  assert.equal(completed.mimeType, 'audio/mp4');
  assert.equal(updates.length, 1);
  assert.equal(updates[0].filter.companyId, String(companyId));
  assert.equal(updates[0].filter.meetingId, String(meetingId));
  assert.equal(updates[0].update.$set.status, 'uploaded');
  assert.equal(updates[0].update.$set.uploadedAt.getTime(), now.getTime());
  assert.equal(updates[0].update.$set.size, 1234);

  await assert.rejects(
    () => meetingRecordingService.completeRecordingUpload({
      companyId, meetingId, recordingId, size: 1000, env: { MEETING_MAX_AUDIO_SIZE_BYTES: '500' }, storage,
    }),
    { code: 'AUDIO_FILE_TOO_LARGE', status: 413 }
  );

  await assert.rejects(
    () => meetingRecordingService.completeRecordingUpload({
      companyId, meetingId, recordingId, env: {},
      storage: { async fileExists() { return false; } },
    }),
    { code: 'RECORDING_UPLOAD_MISSING', status: 409 }
  );

  recording = { ...recording, storageKey: '' };
  await assert.rejects(
    () => meetingRecordingService.completeRecordingUpload({ companyId, meetingId, recordingId, env: {}, storage }),
    { code: 'RECORDING_UPLOAD_MISSING', status: 409 }
  );

  recording = { ...recording, status: 'uploaded', storageKey: 'recordings/x.m4a' };
  await assert.rejects(
    () => meetingRecordingService.completeRecordingUpload({ companyId, meetingId, recordingId, env: {}, storage }),
    { code: 'RECORDING_UPLOAD_NOT_COMPLETABLE', status: 409 }
  );

  recording = { ...recording, status: 'uploading', size: 0 };
  await assert.rejects(
    () => meetingRecordingService.completeRecordingUpload({
      companyId, meetingId, recordingId, size: 0, env: {},
      storage: { async fileExists() { return true; }, async getFileMetadata() { return null; } },
    }),
    { code: 'INVALID_AUDIO_FILE_SIZE', status: 400 }
  );
  recording = null;
  await assert.rejects(
    () => meetingRecordingService.completeRecordingUpload({ companyId, meetingId, recordingId, env: {}, storage }),
    { code: 'MEETING_RECORDING_NOT_FOUND', status: 404 }
  );
});

test('recordings listing, deletion and start are company-scoped with lifecycle fields', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const otherCompanyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-17T12:00:00.000Z');
  const findCalls = [];
  context.mock.method(MeetingRecording, 'find', (filter) => {
    findCalls.push(filter);
    return query(filter.companyId === String(companyId) ? [{ _id: recordingId, status: 'uploaded' }] : []);
  });

  const ownList = await meetingRecordingService.listRecordings({ companyId, meetingId });
  const otherList = await meetingRecordingService.listRecordings({ companyId: otherCompanyId, meetingId });
  assert.equal(ownList.length, 1);
  assert.equal(otherList.length, 0);
  assert.equal(findCalls[0].companyId, String(companyId));
  assert.equal(findCalls[0].meetingId, String(meetingId));
  assert.deepEqual(findCalls[0].status, { $ne: 'deleted' });
  assert.equal(findCalls[1].companyId, String(otherCompanyId));
  await assert.rejects(() => meetingRecordingService.listRecordings({ companyId: 'bad', meetingId }), { status: 400 });

  const deleteCalls = [];
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update) => {
    deleteCalls.push({ filter, update });
    if (filter.companyId !== String(companyId)) return null;
    return { _id: recordingId, ...update.$set };
  });
  const deleted = await meetingRecordingService.deleteRecording({ companyId, recordingId, now });
  assert.equal(deleted.status, 'deleted');
  assert.equal(deleted.storageCleanupStatus, 'pending');
  assert.equal(deleted.deletedAt.getTime(), now.getTime());
  assert.equal(deleteCalls[0].filter.companyId, String(companyId));
  assert.deepEqual(deleteCalls[0].filter.status, { $ne: 'deleted' });
  assert.equal(deleteCalls[0].update.$set.storageCleanupQueuedAt.getTime(), now.getTime());

  await assert.rejects(
    () => meetingRecordingService.deleteRecording({ companyId: otherCompanyId, recordingId, now }),
    { code: 'MEETING_RECORDING_NOT_FOUND', status: 404 }
  );

  const createCalls = [];
  context.mock.method(MeetingRecording, 'create', async (doc) => {
    createCalls.push(doc);
    return { _id: recordingId, ...doc };
  });
  const started = await meetingRecordingService.startRecording({ companyId, meetingId, env: { STORAGE_PROVIDER: 'local' }, now });
  assert.equal(started.status, 'pending');
  assert.equal(started.storageProvider, 'local');
  assert.equal(started.mimeType, 'audio/mp4');
  assert.equal(createCalls[0].metadata.startedAt, now.toISOString());
  assert.equal(createCalls[0].fileType, 'audio');
});

test('recording routes expose start, upload-url, complete, list and delete with RBAC, audit and outbox', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const session = {
    _id: meetingId,
    companyId,
    status: 'recording',
    recordingRetentionDays: 30,
    language: 'fr',
  };
  let accessMode = 'allow';
  const accessCalls = [];
  const auditCalls = [];
  const outboxCalls = [];
  const jobCalls = [];
  context.mock.method(MeetingSession, 'findById', async (id) => (String(id) === String(meetingId) ? session : null));
  context.mock.method(rbacService, 'resolveCompanyAccess', async (args) => {
    accessCalls.push(args);
    if (accessMode === 'deny') return { error: { status: 403, message: 'Accès refusé.' } };
    return ownerAccess(companyId, userId);
  });
  context.mock.method(auditLogService, 'logAuditEvent', async (req, entry) => {
    auditCalls.push(entry);
    return entry;
  });
  context.mock.method(MeetingEventOutbox, 'create', async (doc) => {
    outboxCalls.push(doc);
    return { ...doc, _id: new mongoose.Types.ObjectId(), status: 'pending' };
  });

  const router = loadRouter();
  const startHandler = getHandler(router, '/:meetingId/recordings/start', 'post');
  const uploadUrlHandler = getHandler(router, '/:meetingId/recordings/upload-url', 'post');
  const completeHandler = getHandler(router, '/:meetingId/recordings/:recordingId/complete', 'post');
  const listHandler = getHandler(router, '/:meetingId/recordings', 'get');
  const deleteHandler = getHandler(router, '/:meetingId/recordings/:recordingId', 'delete');

  const createCalls = [];
  context.mock.method(MeetingRecording, 'create', async (doc) => {
    createCalls.push(doc);
    return { _id: recordingId, ...doc };
  });
  const startRes = response();
  await startHandler({ user: { uid: 'firebase-1' }, params: { meetingId: String(meetingId) }, body: { fileName: 'reunion.m4a' } }, startRes);
  assert.equal(startRes.statusCode, 201);
  assert.equal(startRes.body.data.status, 'pending');
  assert.equal(createCalls.length, 1);
  assert.equal(createCalls[0].companyId, String(companyId));
  assert.equal(createCalls[0].storageProvider, 'local');
  assert.ok(createCalls[0].retentionExpiresAt instanceof Date, 'recording retention is applied');
  assert.ok(createCalls[0].retentionExpiresAt.getTime() > Date.now(), 'recording retention expiry is in the future');
  assert.equal(outboxCalls.length, 1);
  assert.equal(outboxCalls[0].eventType, 'meeting.recording.started');
  assert.equal(outboxCalls[0].aggregateType, 'meeting_recording');
  assert.equal(outboxCalls[0].aggregateId, String(recordingId));
  assert.equal(outboxCalls[0].payload.companyId, String(companyId));
  assert.equal(outboxCalls[0].payload.meetingId, String(meetingId));
  assert.equal(auditCalls.at(-1).action, 'meeting_recording.start');
  assert.equal(accessCalls.at(-1).permission, 'meetings:manage');

  // Cancelled meeting refuses a new recording.
  session.status = 'cancelled';
  const cancelledRes = response();
  await startHandler({ user: { uid: 'firebase-1' }, params: { meetingId: String(meetingId) }, body: {} }, cancelledRes);
  assert.equal(cancelledRes.statusCode, 409);
  assert.equal(cancelledRes.body.code, 'SESSION_STATE_CONFLICT');
  session.status = 'recording';

  // RBAC denial on start.
  accessMode = 'deny';
  const deniedRes = response();
  await startHandler({ user: { uid: 'firebase-x' }, params: { meetingId: String(meetingId) }, body: {} }, deniedRes);
  assert.equal(deniedRes.statusCode, 403);
  assert.equal(createCalls.length, 1);
  accessMode = 'allow';

  // Upload URL route.
  const uploadUrlCalls = [];
  context.mock.method(meetingRecordingService, 'createUploadUrl', async (args) => {
    uploadUrlCalls.push(args);
    return {
      uploadUrl: 'https://signed.example/put',
      recordingId: String(recordingId),
      expiresAt: '2026-12-17T10:15:00.000Z',
      method: 'PUT',
    };
  });
  const uploadUrlRes = response();
  await uploadUrlHandler({
    user: { uid: 'firebase-1' },
    params: { meetingId: String(meetingId) },
    body: { recordingId: String(recordingId), fileName: 'reunion.m4a', mimeType: 'audio/mp4', size: 1000, duration: 60 },
  }, uploadUrlRes);
  assert.equal(uploadUrlRes.statusCode, undefined);
  assert.equal(uploadUrlRes.body.data.uploadUrl, 'https://signed.example/put');
  assert.equal(String(uploadUrlCalls[0].companyId), String(companyId));
  assert.equal(String(uploadUrlCalls[0].meetingId), String(meetingId));
  assert.equal(uploadUrlCalls[0].mimeType, 'audio/mp4');
  assert.equal(auditCalls.at(-1).action, 'meeting_recording.upload_url');

  // Complete route: uploaded + ready events and TRANSCRIPTION job.
  context.mock.method(meetingRecordingService, 'completeRecordingUpload', async (args) => ({
    _id: recordingId,
    companyId: args.companyId,
    meetingId: args.meetingId,
    status: 'uploaded',
    storageKey: `recordings/${companyId}/${meetingId}/${recordingId}.m4a`,
    storageProvider: 'local',
    mimeType: 'audio/mp4',
    size: 1000,
    duration: 60,
  }));
  context.mock.method(meetingJobService, 'enqueueMeetingJob', async (args) => {
    jobCalls.push(args);
    return { _id: new mongoose.Types.ObjectId(), ...args, status: 'queued' };
  });
  outboxCalls.length = 0;
  const completeRes = response();
  await completeHandler({
    user: { uid: 'firebase-1' },
    params: { meetingId: String(meetingId), recordingId: String(recordingId) },
    body: { size: 1000, duration: 60, fileName: 'reunion.m4a', mimeType: 'audio/mp4' },
  }, completeRes);
  assert.equal(completeRes.body.data.status, 'uploaded');
  assert.deepEqual(outboxCalls.map((event) => event.eventType), ['meeting.recording.uploaded', 'meeting.recording.ready']);
  assert.equal(outboxCalls[0].payload.companyId, String(companyId));
  assert.equal(outboxCalls[0].payload.data.recordingId, String(recordingId));
  assert.equal(jobCalls.length, 1);
  assert.equal(jobCalls[0].type, 'TRANSCRIPTION');
  assert.equal(String(jobCalls[0].companyId), String(companyId));
  assert.equal(String(jobCalls[0].meetingId), String(meetingId));
  assert.equal(jobCalls[0].payload.recordingId, String(recordingId));
  assert.equal(jobCalls[0].jobKey, `transcription:${recordingId}`);
  assert.equal(jobCalls[0].maxAttempts, 3);
  assert.equal(auditCalls.at(-1).action, 'meeting_recording.complete');

  // List route uses meetings:read and tenant-scoped service.
  const listCalls = [];
  context.mock.method(meetingRecordingService, 'listRecordings', async (args) => {
    listCalls.push(args);
    return [{ _id: recordingId, status: 'uploaded', size: 1000, duration: 60 }];
  });
  const listRes = response();
  await listHandler({ user: { uid: 'firebase-1' }, params: { meetingId: String(meetingId) }, query: { limit: '10' } }, listRes);
  assert.equal(listRes.body.data.length, 1);
  assert.equal(String(listCalls[0].companyId), String(companyId));
  assert.equal(String(listCalls[0].meetingId), String(meetingId));
  assert.equal(accessCalls.at(-1).permission, 'meetings:read');

  // Delete route audits and uses tenant-scoped service.
  const deleteRouteCalls = [];
  context.mock.method(meetingRecordingService, 'deleteRecording', async (args) => {
    deleteRouteCalls.push(args);
    return { _id: recordingId, companyId: args.companyId, status: 'deleted', deletedAt: new Date('2026-12-17T12:00:00.000Z') };
  });
  const deleteRes = response();
  await deleteHandler({
    user: { uid: 'firebase-1' },
    params: { meetingId: String(meetingId), recordingId: String(recordingId) },
    body: {},
  }, deleteRes);
  assert.equal(deleteRes.body.data.status, 'deleted');
  assert.equal(String(deleteRouteCalls[0].companyId), String(companyId));
  assert.equal(deleteRouteCalls[0].recordingId, String(recordingId));
  assert.equal(auditCalls.at(-1).action, 'meeting_recording.delete');

  // Cross-tenant meeting refuses access before any write.
  accessMode = 'deny';
  const crossTenantRes = response();
  await deleteHandler({
    user: { uid: 'other-tenant' },
    params: { meetingId: String(meetingId), recordingId: String(recordingId) },
    body: {},
  }, crossTenantRes);
  assert.equal(crossTenantRes.statusCode, 403);
  assert.equal(deleteRouteCalls.length, 1);
});

test('recording routes never call a storage or STT provider directly', async () => {
  const source = await fs.readFile(path.join(__dirname, '..', 'routes', 'meetingAiRoutes.js'), 'utf8');
  for (const pathName of [
    '/:meetingId/recordings/start',
    '/:meetingId/recordings/upload-url',
    '/:meetingId/recordings/:recordingId/complete',
    '/:meetingId/recordings',
    '/:meetingId/recordings/:recordingId',
  ]) {
    assert.match(source, new RegExp(`['"]${pathName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`));
  }
  assert.doesNotMatch(source, /speechToTextProviderService|openaiWhisperProvider|deepgramProvider|googleSTTProvider/);
  assert.doesNotMatch(source, /createS3StorageProvider|createR2StorageProvider/);
  assert.match(source, /meeting_recording\.start/);
  assert.match(source, /meeting_recording\.upload_url/);
  assert.match(source, /meeting_recording\.complete/);
  assert.match(source, /meeting_recording\.delete/);
});

// ---------------------------------------------------------------------------
// Storage providers (S3 / R2 real implementation with fake fetch)
// ---------------------------------------------------------------------------

function fakeResponse({ status = 200, headers = {}, body = null } = {}) {
  const ok = status >= 200 && status < 300;
  const headerMap = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]));
  return {
    ok,
    status,
    headers: {
      get(name) { return headerMap.get(String(name).toLowerCase()) ?? null; },
      forEach(callback) { headerMap.forEach((value, key) => callback(value, key)); },
    },
    async arrayBuffer() {
      if (!body) return new ArrayBuffer(0);
      const buffer = Buffer.from(body);
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    },
  };
}

function s3Env() {
  return {
    AWS_BUCKET: 'goon-private',
    AWS_REGION: 'eu-west-1',
    AWS_ACCESS_KEY_ID: 'AKIAEXAMPLEKEY',
    AWS_SECRET_ACCESS_KEY: 'secret-example-value',
  };
}

test('S3 provider uploads with Signature V4 and server-side encryption on a private bucket', async () => {
  const requests = [];
  const now = new Date('2026-12-17T10:00:00.000Z');
  const provider = createS3StorageProvider({
    env: s3Env(),
    now: () => now,
    fetch: async (url, options) => {
      requests.push({ url, options });
      return fakeResponse({ status: 200, headers: { etag: '"abc123"' } });
    },
  });
  assert.equal(provider.name, 's3');
  assert.equal(provider.bucket, 'goon-private');

  const uploaded = await provider.upload({
    key: 'recordings/company/meeting/recording.m4a',
    body: Buffer.from('audio-bytes'),
    contentType: 'audio/mp4',
    metadata: { companyId: 'company-1', meetingId: 'meeting-1' },
  });
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.options.method, 'PUT');
  assert.equal(request.url, 'https://goon-private.s3.eu-west-1.amazonaws.com/recordings/company/meeting/recording.m4a');
  assert.match(request.options.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLEKEY\/20261217\/eu-west-1\/s3\/aws4_request, SignedHeaders=/);
  assert.equal(request.options.headers['x-amz-server-side-encryption'], 'AES256');
  assert.equal(request.options.headers['content-type'], 'audio/mp4');
  assert.equal(request.options.headers['x-amz-meta-companyid'], 'company-1');
  assert.equal(request.options.headers['x-amz-date'], '20261217T100000Z');
  assert.equal(request.options.headers['x-amz-content-sha256'].length, 64);
  assert.ok(!request.url.includes('X-Amz-Signature'), 'upload uses Authorization header, not a public URL');
  assert.equal(uploaded.provider, 's3');
  assert.equal(uploaded.size, 11);
  assert.equal(uploaded.etag, 'abc123');
  assert.equal(uploaded.serverSideEncryption, 'AES256');
});

test('R2 provider uses the S3-compatible endpoint with region auto and no SSE header', async () => {
  const requests = [];
  const now = new Date('2026-12-17T10:00:00.000Z');
  const provider = createR2StorageProvider({
    env: {
      R2_BUCKET: 'goon-r2',
      R2_ACCOUNT_ID: 'account123',
      R2_ACCESS_KEY_ID: 'rk-example',
      R2_SECRET_ACCESS_KEY: 'rs-example',
    },
    now: () => now,
    fetch: async (url, options) => {
      requests.push({ url, options });
      return fakeResponse({ status: 200 });
    },
  });
  const uploaded = await provider.upload({ key: 'recordings/a/b/c.m4a', body: Buffer.from('xyz'), contentType: 'audio/mp4' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.method, 'PUT');
  assert.equal(requests[0].url, 'https://account123.r2.cloudflarestorage.com/goon-r2/recordings/a/b/c.m4a');
  assert.match(requests[0].options.headers.authorization, /\/20261217\/auto\/s3\/aws4_request/);
  assert.equal(requests[0].options.headers['x-amz-server-side-encryption'], undefined);
  assert.equal(uploaded.provider, 'r2');
  assert.equal(uploaded.serverSideEncryption, null);
});

test('S3/R2 signed URLs expire quickly and are scoped to a single operation and key', async () => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const provider = createS3StorageProvider({
    env: s3Env(),
    now: () => now,
    fetch: async () => fakeResponse({ status: 200 }),
  });
  const putUrl = await provider.createSignedUrl({ key: 'recordings/a/b/c.m4a', expiresInSec: 900, operation: 'put' });
  const getUrl = await provider.createSignedUrl({ key: 'recordings/a/b/d.m4a', expiresInSec: 60, operation: 'get' });
  assert.equal(putUrl.method, 'PUT');
  assert.equal(getUrl.method, 'GET');
  assert.equal(putUrl.expiresInSec, 900);
  assert.equal(putUrl.expiresAt, '2026-12-17T10:15:00.000Z');
  assert.equal(getUrl.expiresAt, '2026-12-17T10:01:00.000Z');
  assert.match(putUrl.url, /^https:\/\/goon-private\.s3\.eu-west-1\.amazonaws\.com\/recordings\/a\/b\/c\.m4a\?/);
  assert.match(putUrl.url, /X-Amz-Algorithm=AWS4-HMAC-SHA256/);
  assert.match(putUrl.url, /X-Amz-Expires=900/);
  assert.match(putUrl.url, /X-Amz-Credential=AKIAEXAMPLEKEY%2F20261217%2Feu-west-1%2Fs3%2Faws4_request/);
  assert.match(putUrl.url, /X-Amz-SignedHeaders=host/);
  assert.match(putUrl.url, /X-Amz-Signature=[a-f0-9]{64}$/);
  assert.notEqual(putUrl.url, getUrl.url);
  await assert.rejects(() => provider.createSignedUrl({ key: 'recordings/a', expiresInSec: 900000 }), { code: 'STORAGE_INVALID_EXPIRY', status: 400 });
  await assert.rejects(() => provider.createSignedUrl({ key: '../escape', expiresInSec: 60 }), { code: 'STORAGE_INVALID_KEY', status: 400 });
  await assert.rejects(() => provider.createSignedUrl({ key: 'a', operation: 'delete' }), { code: 'STORAGE_INVALID_OPERATION', status: 400 });
});

test('S3 provider supports exists, metadata, delete, download and maps upstream failures', async () => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const calls = [];
  let mode = 'ok';
  const provider = createS3StorageProvider({
    env: s3Env(),
    now: () => now,
    fetch: async (url, options) => {
      calls.push({ url, method: options.method });
      if (mode === 'network') throw new Error('socket hang up');
      if (options.method === 'HEAD') {
        if (url.endsWith('/missing.m4a')) return fakeResponse({ status: 404 });
        if (mode === 'head-error') return fakeResponse({ status: 500 });
        return fakeResponse({
          status: 200,
          headers: {
            'content-length': '5',
            'content-type': 'audio/mp4',
            etag: '"etag-value"',
            'x-amz-meta-companyid': 'company-1',
            'last-modified': 'Thu, 17 Dec 2026 10:00:00 GMT',
          },
        });
      }
      if (options.method === 'GET') return fakeResponse({ status: 200, body: 'hello' });
      if (options.method === 'DELETE') return fakeResponse({ status: 204 });
      return fakeResponse({ status: 200 });
    },
  });

  assert.equal(await provider.exists({ key: 'recordings/a.m4a' }), true);
  assert.equal(await provider.exists({ key: 'missing.m4a' }), false);
  const metadata = await provider.getMetadata({ key: 'recordings/a.m4a' });
  assert.equal(metadata.provider, 's3');
  assert.equal(metadata.size, 5);
  assert.equal(metadata.contentType, 'audio/mp4');
  assert.equal(metadata.etag, 'etag-value');
  assert.deepEqual(metadata.metadata, { companyid: 'company-1' });
  assert.equal(metadata.updatedAt, 'Thu, 17 Dec 2026 10:00:00 GMT');
  const downloaded = await provider.download({ key: 'recordings/a.m4a' });
  assert.equal(downloaded.toString(), 'hello');
  const deleted = await provider.delete({ key: 'recordings/a.m4a' });
  assert.equal(deleted.deleted, true);

  mode = 'head-error';
  await assert.rejects(() => provider.exists({ key: 'recordings/a.m4a' }), { code: 'STORAGE_REQUEST_FAILED', status: 502 });
  mode = 'network';
  await assert.rejects(() => provider.upload({ key: 'recordings/a.m4a', body: Buffer.from('x') }), { code: 'STORAGE_REQUEST_FAILED', status: 502 });
  mode = 'ok';
  const badUpload = createS3StorageProvider({
    env: s3Env(),
    now: () => now,
    fetch: async () => fakeResponse({ status: 500 }),
  });
  await assert.rejects(() => badUpload.upload({ key: 'recordings/a.m4a', body: Buffer.from('x') }), { code: 'STORAGE_UPLOAD_FAILED', status: 502 });
  await assert.rejects(() => badUpload.upload({ key: 'recordings/a.m4a', body: null }), { code: 'STORAGE_INVALID_BODY', status: 400 });
});

test('cloud providers refuse signed URLs and uploads unless fully configured', async () => {
  const s3 = storageService.selectProvider('s3', { env: { AWS_BUCKET: 'bucket-only' } });
  const r2 = storageService.selectProvider('r2', { env: { R2_BUCKET: 'bucket-only' } });
  for (const provider of [s3, r2]) {
    await assert.rejects(() => provider.upload({ key: 'a.m4a', body: 'x' }), { code: 'STORAGE_PROVIDER_NOT_ENABLED', status: 503 });
    await assert.rejects(() => provider.delete({ key: 'a.m4a' }), { code: 'STORAGE_PROVIDER_NOT_ENABLED', status: 503 });
    await assert.rejects(() => provider.exists({ key: 'a.m4a' }), { code: 'STORAGE_PROVIDER_NOT_ENABLED', status: 503 });
    await assert.rejects(() => provider.getMetadata({ key: 'a.m4a' }), { code: 'STORAGE_PROVIDER_NOT_ENABLED', status: 503 });
    await assert.rejects(() => provider.createSignedUrl({ key: 'a.m4a' }), { code: 'STORAGE_PROVIDER_NOT_ENABLED', status: 503 });
  }
  const local = storageService.selectProvider('local', { env: {} });
  const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'goon-phase20-storage-'));
  try {
    const providerOptions = { baseDir, signingSecret: 'secret', env: {} };
    await storageService.uploadFile({ key: 'recordings/local.m4a', buffer: Buffer.from('local-audio'), contentType: 'audio/mp4', provider: 'local', providerOptions });
    const downloaded = await storageService.downloadFile({ key: 'recordings/local.m4a', provider: 'local', providerOptions });
    assert.equal(downloaded.toString(), 'local-audio');
  } finally {
    await fs.rm(baseDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Mobile audio capture (Expo logic tested through Babel transform)
// ---------------------------------------------------------------------------

const frontendBabel = require('../../frontend/node_modules/@babel/core');
const commonjsPlugin = require.resolve('../../frontend/node_modules/@babel/plugin-transform-modules-commonjs');
const meetingAudioDir = path.join(__dirname, '..', '..', 'frontend', 'features', 'meetingAudio');

function loadMobileModule(file, dependencies = {}) {
  const source = fsSync.readFileSync(path.join(meetingAudioDir, file), 'utf8');
  const code = frontendBabel.transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [commonjsPlugin],
  }).code;
  const moduleUnderTest = { exports: {} };
  const localRequire = (name) => {
    if (Object.prototype.hasOwnProperty.call(dependencies, name)) return dependencies[name];
    return require(name);
  };
  new Function('module', 'exports', 'require', 'Buffer', 'TextEncoder', 'TextDecoder', code)(
    moduleUnderTest,
    moduleUnderTest.exports,
    localRequire,
    Buffer,
    TextEncoder,
    TextDecoder
  );
  return moduleUnderTest.exports;
}

const nodeCrypto = require('node:crypto');
const nodeAesGcm = (key, nonce, aad) => ({
  encrypt(plain) {
    const cipher = nodeCrypto.createCipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(nonce));
    cipher.setAAD(Buffer.from(aad));
    return Buffer.concat([cipher.update(Buffer.from(plain)), cipher.final(), cipher.getAuthTag()]);
  },
  decrypt(data) {
    const input = Buffer.from(data);
    const tag = input.subarray(input.length - 16);
    const ciphertext = input.subarray(0, input.length - 16);
    const decipher = nodeCrypto.createDecipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(nonce));
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  },
});

const mobilePermissions = loadMobileModule('permissions.js');
const mobileRecorder = loadMobileModule('recorderService.js', { './permissions': mobilePermissions });
const mobileUpload = loadMobileModule('audioUploadService.js', {
  '@noble/ciphers/aes.js': { gcm: nodeAesGcm },
});

function createFakeAudioModule({ granted = true } = {}) {
  const calls = [];
  const module = {
    calls,
    RecordingPresets: { HIGH_QUALITY: { sampleRate: 44100 } },
    audioMode: null,
    async requestRecordingPermissionsAsync() {
      calls.push('requestPermission');
      return { granted, status: granted ? 'granted' : 'denied', canAskAgain: true };
    },
    async getRecordingPermissionsAsync() {
      calls.push('getPermission');
      return { granted, status: granted ? 'granted' : 'denied', canAskAgain: true };
    },
    async setAudioModeAsync(mode) {
      calls.push('setAudioMode');
      module.audioMode = mode;
    },
    AudioRecorder: class FakeAudioRecorder {
      constructor(options) {
        calls.push('newRecorder');
        this.options = options;
        this.uri = null;
      }
      async prepareToRecordAsync() { calls.push('prepare'); }
      record() { calls.push('record'); this.uri = 'file:///recording.m4a'; }
      pause() { calls.push('pause'); }
      async stop() { calls.push('stop'); this.uri = this.uri || 'file:///recording.m4a'; }
    },
  };
  return module;
}

test('mobile microphone permissions handle granted, denied and unavailable module', async () => {
  const granted = await mobilePermissions.requestMicrophonePermission({ audioModule: createFakeAudioModule({ granted: true }) });
  assert.equal(granted.granted, true);
  assert.equal(granted.status, 'granted');

  const denied = await mobilePermissions.requestMicrophonePermission({ audioModule: createFakeAudioModule({ granted: false }) });
  assert.equal(denied.granted, false);
  assert.equal(denied.status, 'denied');
  assert.equal(denied.canAskAgain, true);
  assert.match(mobilePermissions.permissionDeniedMessage(denied), /microphone/i);

  const unavailable = await mobilePermissions.requestMicrophonePermission({ audioModule: {} });
  assert.equal(unavailable.granted, false);
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.error, 'MICROPHONE_UNAVAILABLE');

  const checked = await mobilePermissions.getMicrophonePermission({ audioModule: createFakeAudioModule({ granted: true }) });
  assert.equal(checked.granted, true);
});

test('mobile recorder start, pause, resume and stop compute a stable duration', async () => {
  let time = 1000;
  const audio = createFakeAudioModule();
  const events = [];
  const controller = mobileRecorder.createRecorderController({ audioModule: audio, now: () => time, onEvent: (event) => events.push(event) });

  assert.throws(() => controller.pauseRecording(), { code: 'RECORDING_NOT_ACTIVE', status: 409 });

  const started = await controller.startRecording({ meetingId: 'meeting-1', fileName: 'reunion.m4a' });
  assert.equal(started.state, 'recording');
  assert.equal(audio.audioMode.allowsRecording, true);
  assert.equal(audio.audioMode.playsInSilentMode, true);
  await assert.rejects(() => controller.startRecording(), { code: 'RECORDING_ALREADY_ACTIVE', status: 409 });

  time = 3000;
  const paused = controller.pauseRecording();
  assert.equal(paused.state, 'paused');
  time = 5000;
  const resumed = controller.resumeRecording();
  assert.equal(resumed.state, 'recording');
  time = 8000;
  const stopped = await controller.stopRecording();
  assert.equal(stopped.state, 'stopped');
  assert.equal(stopped.uri, 'file:///recording.m4a');
  assert.equal(stopped.durationMs, 5000);
  assert.equal(stopped.reason, 'user');
  assert.equal(stopped.fileName, 'reunion.m4a');
  assert.deepEqual(
    audio.calls.filter((call) => ['prepare', 'record', 'pause', 'stop'].includes(call)),
    ['prepare', 'record', 'pause', 'record', 'stop']
  );
  assert.deepEqual(events.map((event) => event.type), [
    'permission_requested',
    'recording_started',
    'recording_paused',
    'recording_resumed',
    'recording_stopped',
  ]);
  await assert.rejects(() => controller.stopRecording(), { code: 'RECORDING_NOT_ACTIVE', status: 409 });
});

test('mobile recorder refuses start when permission is denied', async () => {
  const audio = createFakeAudioModule({ granted: false });
  const controller = mobileRecorder.createRecorderController({ audioModule: audio });
  await assert.rejects(() => controller.startRecording(), { code: 'MICROPHONE_PERMISSION_DENIED', status: 403 });
  assert.equal(controller.getState().state, 'error');
  assert.equal(controller.getState().lastError, 'MICROPHONE_PERMISSION_DENIED');
  assert.equal(audio.calls.includes('newRecorder'), false);
});

test('mobile recorder handles incoming calls, background and low battery', async () => {
  let time = 0;
  const audio = createFakeAudioModule();
  const controller = mobileRecorder.createRecorderController({ audioModule: audio, now: () => time });
  await controller.startRecording();

  const background = controller.handleAppBackground({ isBackground: true });
  assert.equal(background.handled, true);
  assert.equal(background.background, true);
  assert.equal(background.recordingActive, true);

  time = 1000;
  const paused = controller.handleInterruption({ type: 'incoming_call' });
  assert.equal(paused.handled, true);
  assert.equal(paused.action, 'paused');
  assert.equal(paused.state, 'paused');
  assert.equal(paused.interrupted, true);

  // Low battery while paused auto-stops the recording.
  const stopped = await controller.handleLowBattery({ level: 0.05 });
  assert.equal(stopped.handled, true);
  assert.equal(stopped.action, 'stopped');
  assert.equal(stopped.state, 'stopped');
  assert.equal(stopped.reason, 'low_battery');

  // A manually paused recording is not resumed by interruption_end.
  const controller2 = mobileRecorder.createRecorderController({ audioModule: createFakeAudioModule(), now: () => time });
  await controller2.startRecording();
  controller2.pauseRecording({ reason: 'user' });
  const end = controller2.handleInterruption({ type: 'interruption_end' });
  assert.equal(end.handled, false);
  assert.equal(end.state, 'paused');

  // Incoming call resumes on interruption_end when the user did not pause.
  const controller3 = mobileRecorder.createRecorderController({ audioModule: createFakeAudioModule(), now: () => time });
  await controller3.startRecording();
  controller3.handleInterruption({ type: 'incoming_call' });
  const resumed = controller3.handleInterruption({ type: 'interruption_end' });
  assert.equal(resumed.handled, true);
  assert.equal(resumed.action, 'resumed');
  assert.equal(resumed.state, 'recording');

  // High battery does not stop recording.
  const highBattery = await controller3.handleLowBattery({ level: 0.8 });
  assert.equal(highBattery.handled, false);
  assert.equal(controller3.getState().state, 'recording');
  await assert.rejects(() => controller3.handleLowBattery({ level: 'abc' }), { code: 'INVALID_BATTERY_LEVEL', status: 400 });
});

function createFakeFileSystem(initial = {}) {
  const files = new Map(Object.entries(initial).map(([uri, content]) => [uri, Buffer.from(content)]));
  return {
    files,
    cacheDirectory: 'file:///cache/',
    FileSystemUploadType: { BINARY_CONTENT: 'binary' },
    async readAsStringAsync(uri) {
      if (!files.has(uri)) throw new Error(`ENOENT ${uri}`);
      return files.get(uri).toString('base64');
    },
    async writeAsStringAsync(uri, data) {
      files.set(uri, Buffer.from(data, 'base64'));
    },
    async deleteAsync(uri) {
      files.delete(uri);
    },
  };
}

function createFakeSecureStore() {
  const store = new Map();
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'device-only',
    store,
    async getItemAsync(key) { return store.has(key) ? store.get(key) : null; },
    async setItemAsync(key, value) { store.set(key, value); },
  };
}

const fakeCrypto = {
  async getRandomBytesAsync(length) {
    return Uint8Array.from({ length }, (_, index) => ((index * 7 + 11) % 251) + 1);
  },
};

test('mobile audio files are encrypted with AES-256-GCM before upload and decrypted for transfer', async () => {
  const fileSystem = createFakeFileSystem({ 'file:///tmp/source.m4a': 'very-secret-audio' });
  const secureStore = createFakeSecureStore();
  const encrypted = await mobileUpload.encryptRecordingFile({
    sourceUri: 'file:///tmp/source.m4a',
    destinationUri: 'file:///cache/encrypted.enc',
    fileSystem,
    cryptoModule: fakeCrypto,
    secureStore,
  });
  assert.equal(encrypted.algorithm, 'aes-256-gcm');
  assert.equal(encrypted.encryptedUri, 'file:///cache/encrypted.enc');
  assert.equal(encrypted.sizeBytes, Buffer.byteLength('very-secret-audio'));
  assert.equal(fileSystem.files.has('file:///tmp/source.m4a'), false, 'source file is removed after encryption');
  const storedKey = secureStore.store.get(mobileUpload.AUDIO_ENCRYPTION_KEY_NAME);
  assert.match(storedKey, /^[a-f0-9]{64}$/);
  const envelope = JSON.parse(fileSystem.files.get('file:///cache/encrypted.enc').toString('utf8'));
  assert.equal(envelope.v, 1);
  assert.equal(envelope.alg, 'aes-256-gcm');
  assert.equal(envelope.nonce.length, 24);
  assert.notEqual(envelope.data, Buffer.from('very-secret-audio').toString('hex'));

  const decrypted = await mobileUpload.decryptRecordingFile({
    encryptedUri: 'file:///cache/encrypted.enc',
    destinationUri: 'file:///cache/decrypted.m4a',
    fileSystem,
    cryptoModule: fakeCrypto,
    secureStore,
  });
  assert.equal(fileSystem.files.get('file:///cache/decrypted.m4a').toString(), 'very-secret-audio');
  assert.equal(decrypted.sizeBytes, Buffer.byteLength('very-secret-audio'));

  // Another secure store key cannot decrypt the file.
  const otherSecureStore = createFakeSecureStore();
  const otherCrypto = {
    async getRandomBytesAsync(length) {
      return Uint8Array.from({ length }, (_, index) => ((index * 13 + 3) % 251) + 1);
    },
  };
  await assert.rejects(
    () => mobileUpload.decryptRecordingFile({
      encryptedUri: 'file:///cache/encrypted.enc',
      destinationUri: 'file:///cache/other.m4a',
      fileSystem,
      cryptoModule: otherCrypto,
      secureStore: otherSecureStore,
    }),
    { code: 'AUDIO_DECRYPT_FAILED', status: 422 }
  );
  assert.equal(fileSystem.files.has('file:///cache/other.m4a'), false);
});

test('mobile upload retries network interruptions with exponential backoff', async () => {
  let attempts = 0;
  const delays = [];
  const retries = [];
  const result = await mobileUpload.uploadWithRetry({
    maxAttempts: 3,
    retryDelayMs: 100,
    sleep: async (ms) => { delays.push(ms); },
    onRetry: (entry) => retries.push(entry.attempt),
    uploadFn: async (attempt) => {
      attempts = attempt;
      if (attempt < 3) {
        const error = new Error('network down');
        error.code = 'AUDIO_UPLOAD_FAILED';
        throw error;
      }
      return { ok: true };
    },
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [100, 200]);
  assert.deepEqual(retries, [1, 2]);

  let failed = 0;
  await assert.rejects(
    () => mobileUpload.uploadWithRetry({
      maxAttempts: 2,
      retryDelayMs: 1,
      sleep: async () => {},
      uploadFn: async () => {
        failed += 1;
        throw Object.assign(new Error('still offline'), { code: 'AUDIO_UPLOAD_FAILED' });
      },
    }),
    { code: 'AUDIO_UPLOAD_FAILED' }
  );
  assert.equal(failed, 2);
  await assert.rejects(() => mobileUpload.uploadWithRetry({}), { code: 'AUDIO_UPLOAD_INVALID', status: 400 });
});

test('mobile uploadRecording encrypts, uploads with signed URL retry and completes', async () => {
  const fileSystem = createFakeFileSystem({ 'file:///tmp/meeting.m4a': 'audio-payload' });
  const secureStore = createFakeSecureStore();
  const postCalls = [];
  const uploadCalls = [];
  const delays = [];
  const api = {
    async post(url, body) {
      postCalls.push({ url, body });
      if (url.endsWith('/recordings/upload-url')) {
        return { data: { data: { uploadUrl: 'https://r2.example/put', method: 'PUT', expiresAt: '2026-12-17T10:15:00.000Z' } } };
      }
      if (url.endsWith('/recordings/recording-1/complete')) {
        return { data: { data: { _id: 'recording-1', status: 'uploaded' } } };
      }
      throw new Error(`unexpected POST ${url}`);
    },
  };
  const result = await mobileUpload.uploadRecording({
    fileUri: 'file:///tmp/meeting.m4a',
    meetingId: 'meeting-1',
    recordingId: 'recording-1',
    fileName: 'meeting.m4a',
    mimeType: 'audio/mp4',
    size: 13,
    duration: 42,
    api,
    fileSystem,
    secureStore,
    cryptoModule: fakeCrypto,
    sleep: async (ms) => { delays.push(ms); },
    uploadFn: async (args) => {
      uploadCalls.push(args);
      if (args.attempt === 1) {
        throw Object.assign(new Error('network interrupted'), { code: 'AUDIO_UPLOAD_FAILED' });
      }
      return { status: 200 };
    },
  });
  assert.equal(result.recordingId, 'recording-1');
  assert.equal(result.recording.status, 'uploaded');
  assert.equal(uploadCalls.length, 2);
  assert.equal(uploadCalls[0].uploadUrl, 'https://r2.example/put');
  assert.equal(uploadCalls[0].method, 'PUT');
  assert.deepEqual(uploadCalls[0].headers, { 'Content-Type': 'audio/mp4' });
  assert.match(uploadCalls[0].fileUri, /^file:\/\/\/cache\/meeting-audio-/);
  assert.deepEqual(delays, [500]);
  assert.equal(postCalls[0].url, '/meetings/meeting-1/recordings/upload-url');
  assert.equal(postCalls[0].body.recordingId, 'recording-1');
  assert.equal(postCalls[0].body.mimeType, 'audio/mp4');
  assert.equal(postCalls[1].url, '/meetings/meeting-1/recordings/recording-1/complete');
  assert.equal(postCalls[1].body.size, 13);
  assert.equal(postCalls[1].body.duration, 42);
  assert.equal(fileSystem.files.size, 0, 'temporary encrypted and upload files are cleaned after success');

  // Failure keeps the encrypted temp file for a later retry and skips complete.
  const failedFs = createFakeFileSystem({ 'file:///tmp/fail.m4a': 'audio-payload' });
  const failedPosts = [];
  let failure;
  await assert.rejects(
    () => mobileUpload.uploadRecording({
      fileUri: 'file:///tmp/fail.m4a',
      meetingId: 'meeting-1',
      recordingId: 'recording-2',
      api: {
        async post(url, body) {
          failedPosts.push({ url, body });
          if (url.endsWith('/recordings/upload-url')) {
            return { data: { data: { uploadUrl: 'https://r2.example/put', method: 'PUT' } } };
          }
          throw new Error('complete should not be called');
        },
      },
      fileSystem: failedFs,
      secureStore: createFakeSecureStore(),
      cryptoModule: fakeCrypto,
      maxAttempts: 2,
      retryDelayMs: 1,
      sleep: async () => {},
      uploadFn: async () => {
        throw Object.assign(new Error('offline'), { code: 'AUDIO_UPLOAD_FAILED' });
      },
    }),
    (error) => {
      failure = error;
      return error.code === 'AUDIO_UPLOAD_FAILED';
    }
  );
  assert.equal(failedPosts.length, 1);
  assert.ok(failure.pendingUpload.encryptedUri);
  assert.equal(failedFs.files.has(failure.pendingUpload.encryptedUri), true);
  assert.equal(failedFs.files.size, 1);

  await assert.rejects(() => mobileUpload.uploadRecording({}), { code: 'AUDIO_FILE_MISSING', status: 400 });
  await assert.rejects(
    () => mobileUpload.uploadRecording({ fileUri: 'file:///tmp/a.m4a', meetingId: 'm', recordingId: 'r' }),
    { code: 'AUDIO_UPLOAD_INVALID', status: 400 }
  );
});

test('mobile module index exports the recording and upload API', () => {
  const fakeHook = () => ({});
  const recorder = loadMobileModule('recorderService.js', { './permissions': mobilePermissions });
  const upload = loadMobileModule('audioUploadService.js', {
    '@noble/ciphers/aes.js': { gcm: nodeAesGcm },
  });
  const index = loadMobileModule('index.js', {
    './permissions': mobilePermissions,
    './recorderService': recorder,
    './audioUploadService': upload,
    './hooks/useMeetingRecorder': { useMeetingRecorder: fakeHook },
  });
  for (const name of [
    'requestMicrophonePermission',
    'startRecording',
    'pauseRecording',
    'resumeRecording',
    'stopRecording',
    'uploadRecording',
    'useMeetingRecorder',
    'encryptRecordingFile',
    'decryptRecordingFile',
  ]) {
    assert.equal(typeof index[name], 'function', `${name} is exported`);
  }
});

// ---------------------------------------------------------------------------
// STT provider abstraction
// ---------------------------------------------------------------------------

test('STT config resolves provider, model, language and fallback from env', () => {
  const config = speechToTextProviderService.resolveSTTConfig({}, {
    STT_PROVIDER: 'deepgram',
    STT_MODEL: 'nova-3',
    STT_LANGUAGE: 'en',
    STT_FALLBACK_PROVIDER: 'whisper',
  });
  assert.deepEqual(config, {
    provider: 'deepgram',
    model: 'nova-3',
    language: 'en',
    fallbackProvider: 'openai',
    fallbackModel: 'whisper-1',
  });
  assert.equal(speechToTextProviderService.normalizeSTTProviderName('openai-whisper'), 'openai');
  assert.throws(() => speechToTextProviderService.normalizeSTTProviderName('unknown'), { code: 'STT_PROVIDER_UNKNOWN', status: 400 });
  assert.throws(() => speechToTextProviderService.resolveSTTConfig({ language: 'not a lang' }, {}), { code: 'STT_CONFIG_INVALID', status: 400 });
  const chain = speechToTextProviderService.buildProviderChain(config);
  assert.deepEqual(chain.map((step) => [step.provider, step.model, step.role]), [
    ['deepgram', 'nova-3', 'primary'],
    ['openai', 'whisper-1', 'fallback'],
  ]);
  const deduped = speechToTextProviderService.buildProviderChain({ provider: 'openai', model: 'whisper-1', fallbackProvider: 'openai', fallbackModel: 'whisper-1' });
  assert.equal(deduped.length, 1);
});

test('STT providers build compliant requests for OpenAI, Google and Deepgram', () => {
  const audioBuffer = Buffer.from('fake-audio');
  const openaiRequest = openaiWhisperProvider.buildRequest(
    { audioBuffer, mimeType: 'audio/mp4', fileName: 'reunion.m4a' },
    { model: 'whisper-1', language: 'fr' },
    { OPENAI_API_KEY: 'sk-test' }
  );
  assert.equal(openaiRequest.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(openaiRequest.headers.Authorization, 'Bearer sk-test');
  assert.equal(openaiRequest.formFields.model, 'whisper-1');
  assert.equal(openaiRequest.formFields.language, 'fr');
  assert.equal(openaiRequest.formFields.response_format, 'verbose_json');
  assert.throws(() => openaiWhisperProvider.buildRequest({}, {}, {}), { code: 'STT_AUDIO_MISSING', status: 400 });

  const googleRequest = googleSTTProvider.buildRequest(
    { audioBuffer, mimeType: 'audio/wav' },
    { model: 'latest_long', language: 'fr' },
    { GOOGLE_STT_API_KEY: 'google-key' }
  );
  assert.match(googleRequest.url, /^https:\/\/speech\.googleapis\.com\/v1\/speech:recognize\?key=google-key$/);
  assert.equal(googleRequest.body.config.languageCode, 'fr');
  assert.equal(googleRequest.body.config.enableSpeakerDiarization, true);
  assert.equal(googleRequest.body.config.encoding, 'LINEAR16');
  assert.equal(googleRequest.body.audio.content, audioBuffer.toString('base64'));

  const deepgramRequest = deepgramProvider.buildRequest(
    { audioBuffer, mimeType: 'audio/mp4' },
    { model: 'nova-3', language: 'en' },
    { DEEPGRAM_API_KEY: 'dg-key' }
  );
  assert.match(deepgramRequest.url, /^https:\/\/api\.deepgram\.com\/v1\/listen\?/);
  assert.match(deepgramRequest.url, /model=nova-3/);
  assert.match(deepgramRequest.url, /language=en/);
  assert.match(deepgramRequest.url, /diarize=true/);
  assert.equal(deepgramRequest.headers.Authorization, 'Token dg-key');
  assert.equal(deepgramRequest.headers['Content-Type'], 'audio/mp4');
});

test('STT providers parse speech responses with segments and speaker IDs', () => {
  const openai = openaiWhisperProvider.parseResponse({
    duration: 4,
    language: 'fr',
    text: 'Bonjour tout le monde',
    segments: [
      { start: 0, end: 2, text: 'Bonjour', avg_logprob: -0.2 },
      { start: 2, end: 4, text: 'tout le monde', avg_logprob: null },
    ],
  });
  assert.equal(openai.durationSec, 4);
  assert.equal(openai.segments.length, 2);
  assert.ok(Math.abs(openai.segments[0].confidence - Math.exp(-0.2)) < 1e-9);
  assert.equal(openai.segments[1].confidence, null);

  const google = googleSTTProvider.parseResponse({
    results: [{
      alternatives: [{
        transcript: 'Bonjour Alice',
        words: [
          { word: 'Bonjour', startTime: '0s', endTime: '1s', speakerTag: 1, confidence: 0.9 },
          { word: 'Alice', startTime: '1s', endTime: '2s', speakerTag: 2, confidence: 0.8 },
        ],
      }],
    }],
  });
  assert.equal(google.durationSec, 2);
  assert.deepEqual(google.segments.map((segment) => [segment.speakerId, segment.text]), [
    ['speaker_1', 'Bonjour'],
    ['speaker_2', 'Alice'],
  ]);

  const deepgram = deepgramProvider.parseResponse({
    metadata: { duration: 3 },
    results: {
      channels: [{
        detected_language: 'fr',
        alternatives: [{
          transcript: 'Salut Bob',
          words: [
            { word: 'salut', punctuated_word: 'Salut', start: 0, end: 1, speaker: 0, confidence: 0.95 },
            { word: 'bob', punctuated_word: 'Bob', start: 1, end: 2, speaker: 1, confidence: 0.85 },
          ],
        }],
      }],
    },
  });
  assert.equal(deepgram.durationSec, 3);
  assert.equal(deepgram.language, 'fr');
  assert.deepEqual(deepgram.segments.map((segment) => [segment.speakerId, segment.text]), [
    ['speaker_0', 'Salut'],
    ['speaker_1', 'Bob'],
  ]);
});

test('speechToTextProviderService transcribes through the selected provider and falls back on failure', async () => {
  const requests = [];
  const result = await speechToTextProviderService.transcribe(
    { audioBuffer: Buffer.from('fake-audio'), mimeType: 'audio/mp4', durationSec: 10 },
    { provider: 'openai', model: 'whisper-1', language: 'fr', fallbackProvider: 'deepgram', fallbackModel: 'nova-2' },
    {
      env: { OPENAI_API_KEY: 'sk-test', DEEPGRAM_API_KEY: 'dg-key' },
      executors: {
        openai: async (request) => {
          requests.push(request.provider);
          throw Object.assign(new Error('OpenAI timeout'), { code: 'STT_PROVIDER_TIMEOUT', status: 504 });
        },
        deepgram: async (request) => {
          requests.push(request.provider);
          assert.match(request.url, /model=nova-2/);
          return {
            text: 'Bonjour le monde',
            durationSec: 10,
            language: 'fr',
            segments: [{ speakerId: 'speaker_0', startTime: 0, endTime: 2, text: 'Bonjour le monde', confidence: 0.92 }],
          };
        },
      },
    }
  );
  assert.deepEqual(requests, ['openai', 'deepgram']);
  assert.equal(result.provider, 'deepgram');
  assert.equal(result.role, 'fallback');
  assert.equal(result.attempts, 2);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].provider, 'openai');
  assert.equal(result.failures[0].code, 'STT_PROVIDER_TIMEOUT');
  assert.equal(result.segments.length, 1);
  assert.equal(result.segments[0].speakerId, 'speaker_0');

  await assert.rejects(
    () => speechToTextProviderService.transcribe(
      { audioBuffer: Buffer.from('fake-audio') },
      { provider: 'google', fallbackProvider: 'deepgram' },
      {
        env: {},
        executors: {
          google: async () => { throw Object.assign(new Error('google down'), { code: 'STT_GOOGLE_DOWN' }); },
          deepgram: async () => { throw Object.assign(new Error('deepgram down'), { code: 'STT_DEEPGRAM_DOWN' }); },
        },
      }
    ),
    (error) => {
      assert.equal(error.code, 'STT_PROVIDER_UNAVAILABLE');
      assert.equal(error.status, 503);
      assert.deepEqual(error.failures.map((failure) => failure.provider), ['google', 'deepgram']);
      return true;
    }
  );
  await assert.rejects(() => speechToTextProviderService.transcribe({}, {}, {}), { code: 'STT_PROVIDER_UNAVAILABLE', status: 503 });
});

test('STT network calls stay disabled unless explicitly enabled and never expose missing config', async () => {
  await assert.rejects(
    () => openaiWhisperProvider.transcribe({ audioBuffer: Buffer.from('a') }, { model: 'whisper-1', language: 'fr', env: {} }),
    { code: 'STT_PROVIDER_NOT_CONFIGURED', status: 503 }
  );
  await assert.rejects(
    () => openaiWhisperProvider.transcribe({ audioBuffer: Buffer.from('a') }, { model: 'whisper-1', language: 'fr', env: { OPENAI_API_KEY: 'sk-test' } }),
    { code: 'STT_PROVIDER_DISABLED', status: 503 }
  );
  await assert.rejects(
    () => googleSTTProvider.transcribe({ audioBuffer: Buffer.from('a') }, { env: { GOOGLE_API_KEY: 'g' } }),
    { code: 'STT_PROVIDER_DISABLED', status: 503 }
  );
  await assert.rejects(
    () => deepgramProvider.transcribe({ audioBuffer: Buffer.from('a') }, { env: { DEEPGRAM_API_KEY: 'd' } }),
    { code: 'STT_PROVIDER_DISABLED', status: 503 }
  );

  let captured;
  const result = await speechToTextProviderService.transcribe(
    { audioBuffer: Buffer.from('fake-audio'), mimeType: 'audio/mp4', durationSec: 5 },
    { provider: 'openai', model: 'whisper-1', language: 'fr' },
    {
      env: { OPENAI_API_KEY: 'sk-test', STT_NETWORK_ENABLED: 'true' },
      fetch: async (url, options) => {
        captured = { url, options };
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              text: 'Bonjour',
              duration: 5,
              language: 'fr',
              segments: [{ start: 0, end: 1, text: 'Bonjour', avg_logprob: -0.1 }],
            };
          },
        };
      },
    }
  );
  assert.equal(captured.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(captured.options.headers.Authorization, 'Bearer sk-test');
  assert.equal(result.provider, 'openai');
  assert.equal(result.model, 'whisper-1');
  assert.equal(result.language, 'fr');
  assert.equal(result.segments.length, 1);
  assert.equal(result.text, 'Bonjour');

  const failingFetch = await speechToTextProviderService.transcribe(
    { audioBuffer: Buffer.from('a') },
    { provider: 'deepgram' },
    {
      env: { DEEPGRAM_API_KEY: 'dg', STT_NETWORK_ENABLED: 'true' },
      fetch: async () => ({ ok: false, status: 503, async json() { return {}; } }),
    }
  ).catch((error) => error);
  assert.equal(failingFetch.code, 'STT_PROVIDER_UNAVAILABLE');
  assert.equal(failingFetch.failures[0].code, 'STT_PROVIDER_HTTP_ERROR');
});

test('STT provider status, cancellation and configuration listing work without network calls', () => {
  const env = { OPENAI_API_KEY: 'sk-test', DEEPGRAM_API_KEY: '' };
  assert.equal(speechToTextProviderService.getStatus('openai', { env }).configured, true);
  assert.equal(speechToTextProviderService.getStatus('deepgram', { env }).configured, false);
  const cancelled = speechToTextProviderService.cancel({ provider: 'deepgram', jobId: 'job-1' });
  assert.deepEqual(cancelled, { provider: 'deepgram', cancelled: true, jobId: 'job-1' });
  const list = speechToTextProviderService.listSTTProviders(env);
  assert.deepEqual(list.map((item) => item.name), ['openai', 'google', 'deepgram']);
  assert.equal(list[0].configured, true);
  assert.equal(list[1].configured, false);
});

// ---------------------------------------------------------------------------
// Transcription pipeline, cost control, speaker analysis, worker and jobs
// ---------------------------------------------------------------------------

function setupTranscriptionMocks(context, {
  recordingStatus = 'uploaded',
  recordingExists = true,
  existingTranscript = null,
  analyticsDoc = null,
  durationSec = 120,
} = {}) {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const transcriptId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-17T10:00:00.000Z');
  const captures = {
    companyId,
    meetingId,
    recordingId,
    transcriptId,
    userId,
    now,
    events: [],
    recordingUpdates: [],
    transcriptUpdates: [],
    createdTranscripts: [],
    failedTranscripts: [],
    speakerUpserts: [],
    aiLogs: [],
    metrics: [],
    analytics: [],
    transcriptFindCalls: 0,
  };
  const recording = recordingExists ? {
    _id: recordingId,
    companyId,
    meetingId,
    status: recordingStatus,
    storageKey: `recordings/${companyId}/${meetingId}/${recordingId}.m4a`,
    storageProvider: 'r2',
    mimeType: 'audio/mp4',
    duration: durationSec,
    metadata: {},
  } : null;

  context.mock.method(MeetingRecording, 'findOne', (filter) => {
    captures.recordingFilter = filter;
    return query(recording);
  });
  context.mock.method(MeetingRecording, 'updateOne', async (filter, update) => {
    captures.recordingUpdates.push({ filter, update });
    return { acknowledged: true };
  });
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update, options) => {
    captures.recordingUpdates.push({ filter, update, options });
    return { _id: recordingId, ...update.$set };
  });
  context.mock.method(MeetingTranscript, 'findOne', (filter) => {
    captures.transcriptFindCalls += 1;
    captures.transcriptFilter = filter;
    return query(existingTranscript);
  });
  context.mock.method(MeetingTranscript, 'updateOne', async (filter, update) => {
    captures.transcriptUpdates.push({ filter, update });
    return { acknowledged: true };
  });
  context.mock.method(MeetingTranscript, 'findOneAndUpdate', async (filter, update) => {
    captures.transcriptUpdates.push({ filter, update });
    return { _id: existingTranscript?._id || transcriptId, ...update.$set };
  });
  context.mock.method(meetingTranscriptService, 'createTranscript', async (input) => {
    captures.createdTranscripts.push(input);
    return { _id: transcriptId, status: 'pending', ...input };
  });
  context.mock.method(meetingTranscriptService, 'failTranscript', async (input) => {
    captures.failedTranscripts.push(input);
    return { _id: input.transcriptId, status: 'failed' };
  });
  context.mock.method(MeetingSpeaker, 'findOneAndUpdate', async (filter, update) => {
    captures.speakerUpserts.push({ filter, update });
    return { _id: new mongoose.Types.ObjectId(), speakerId: filter.speakerId, ...update.$set };
  });
  context.mock.method(MeetingSpeaker, 'updateOne', async () => ({ acknowledged: true }));
  context.mock.method(MeetingParticipant, 'find', () => query([]));
  context.mock.method(MeetingAIRequestLog, 'countDocuments', async () => 0);
  context.mock.method(MeetingAnalytics, 'findOne', () => query(analyticsDoc));
  context.mock.method(MeetingEventOutbox, 'create', async (doc) => {
    const row = { ...doc, _id: new mongoose.Types.ObjectId(), status: 'pending' };
    captures.events.push(row);
    return row;
  });
  context.mock.method(aiRequestLogService, 'recordAIRequest', async (input) => {
    captures.aiLogs.push(input);
    return input;
  });
  context.mock.method(meetingMetricsService, 'recordAIMetric', async (input) => {
    captures.metrics.push(input);
    return input;
  });
  context.mock.method(meetingAnalyticsService, 'recordMeetingAnalytics', async (input) => {
    captures.analytics.push(input);
    return input;
  });
  return captures;
}

function transcriptionJob(captures, overrides = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    type: 'TRANSCRIPTION',
    companyId: String(captures.companyId),
    meetingId: String(captures.meetingId),
    payload: {
      recordingId: String(captures.recordingId),
      provider: 'google',
      model: 'latest_long',
      language: 'fr',
      userId: String(captures.userId),
      ...overrides,
    },
  };
}

test('transcription job runs cost guard, STT, speakers, transcript updates, events and metrics', async (context) => {
  const captures = setupTranscriptionMocks(context);
  const executorRequests = [];
  const result = await transcriptionService.processTranscriptionJob(transcriptionJob(captures), {
    env: {},
    plan: 'free',
    now: captures.now,
    audioBuffer: Buffer.from('fake-audio-bytes'),
    executors: {
      google: async (request) => {
        executorRequests.push(request);
        return {
          text: 'Bonjour à tous',
          durationSec: 120,
          language: 'fr',
          segments: [
            { speakerId: 'speaker_0', startTime: 0, endTime: 2.5, text: 'Bonjour', confidence: 0.9 },
            { speakerId: 'speaker_1', startTime: 2.5, endTime: 5, text: 'à tous', confidence: 0.8 },
          ],
        };
      },
    },
  });

  assert.equal(executorRequests.length, 1);
  assert.equal(result.recordingId, String(captures.recordingId));
  assert.equal(result.provider, 'google');
  assert.equal(result.model, 'latest_long');
  assert.equal(result.segmentCount, 2);
  assert.equal(result.speakerCount, 2);
  assert.equal(result.durationSec, 120);
  assert.equal(result.costUsd, 0.032);

  // Recording lookup is tenant scoped.
  assert.equal(captures.recordingFilter.companyId, String(captures.companyId));
  assert.equal(captures.recordingFilter.meetingId, String(captures.meetingId));
  assert.equal(captures.recordingFilter._id, String(captures.recordingId));

  // Transcript created then completed with segments, provider, duration and processing time.
  assert.equal(captures.createdTranscripts.length, 1);
  assert.equal(captures.createdTranscripts[0].recordingId, String(captures.recordingId));
  assert.equal(captures.transcriptUpdates[0].update.$set.status, 'processing');
  const completedUpdate = captures.transcriptUpdates[1];
  assert.equal(completedUpdate.update.$set.status, 'completed');
  assert.equal(completedUpdate.update.$set.provider, 'google');
  assert.equal(completedUpdate.update.$set.recordingId, String(captures.recordingId));
  assert.equal(completedUpdate.update.$set.duration, 120);
  assert.equal(typeof completedUpdate.update.$set.processingTime, 'number');
  assert.equal(completedUpdate.update.$set.segments.length, 2);
  assert.deepEqual(completedUpdate.update.$set.speakerMapping, {});
  assert.equal(completedUpdate.update.$set.processingMetadata.provider, 'google');
  assert.equal(completedUpdate.update.$set.processingMetadata.model, 'latest_long');
  assert.equal(completedUpdate.update.$set.completedAt.getTime(), captures.now.getTime());

  // Speakers upserted and recording completed.
  assert.deepEqual(captures.speakerUpserts.map((entry) => entry.filter.speakerId), ['speaker_0', 'speaker_1']);
  assert.equal(captures.speakerUpserts[0].filter.companyId, String(captures.companyId));
  const recordingCompleted = captures.recordingUpdates.find((entry) => entry.update.$set.status === 'completed');
  assert.ok(recordingCompleted);
  assert.equal(recordingCompleted.update.$set.metadata.transcription.provider, 'google');

  // Outbox events: started, completed, speaker.detected.
  assert.deepEqual(captures.events.map((event) => event.eventType), [
    'meeting.transcription.started',
    'meeting.transcription.completed',
    'meeting.speaker.detected',
  ]);
  assert.equal(captures.events[0].payload.companyId, String(captures.companyId));
  assert.equal(captures.events[0].payload.data.provider, 'google');
  assert.equal(captures.events[1].payload.data.transcriptId, String(captures.transcriptId));
  assert.equal(captures.events[1].payload.data.segmentCount, 2);
  assert.deepEqual(captures.events[2].payload.data.speakerIds, ['speaker_0', 'speaker_1']);
  assert.equal(captures.events[2].aggregateType, 'meeting_recording');

  // AI logs, metrics and analytics recorded after success.
  assert.equal(captures.aiLogs.length, 1);
  assert.equal(captures.aiLogs[0].status, 'success');
  assert.equal(captures.aiLogs[0].operation, 'transcription');
  assert.equal(captures.aiLogs[0].provider, 'google');
  assert.equal(captures.aiLogs[0].cost, 0.032);
  assert.equal(captures.metrics.length, 1);
  assert.equal(captures.metrics[0].success, true);
  assert.equal(captures.metrics[0].costUsd, 0.032);
  assert.equal(captures.analytics.length, 1);
  assert.equal(captures.analytics[0].aiMinutesUsed, 2);
  assert.equal(captures.analytics[0].aiCostUsd, 0.032);
  assert.equal(captures.analytics[0].plan, 'free');
});

test('transcription job retries reuse an existing transcript and plain text becomes one segment', async (context) => {
  const existingTranscript = { _id: new mongoose.Types.ObjectId(), metadata: { previous: true } };
  const captures = setupTranscriptionMocks(context, { existingTranscript });
  const result = await transcriptionService.processTranscriptionJob(transcriptionJob(captures), {
    env: {},
    now: captures.now,
    audioBuffer: Buffer.from('audio'),
    executors: {
      google: async () => ({ text: 'Texte simple', durationSec: 30, language: 'fr' }),
    },
  });
  assert.equal(captures.createdTranscripts.length, 0);
  assert.equal(captures.transcriptUpdates[0].update.$set.status, 'processing');
  assert.equal(captures.transcriptUpdates[0].update.$set.recordingId, String(captures.recordingId));
  assert.equal(result.transcriptId, String(existingTranscript._id));
  assert.equal(result.segmentCount, 1);
  assert.equal(result.speakerCount, 0);
  const finalUpdate = captures.transcriptUpdates[1].update.$set;
  assert.equal(finalUpdate.segments.length, 1);
  assert.equal(finalUpdate.segments[0].text, 'Texte simple');
  assert.equal(finalUpdate.metadata.transcription.provider, 'google');
  assert.deepEqual(captures.events.map((event) => event.eventType), [
    'meeting.transcription.started',
    'meeting.transcription.completed',
  ]);
});

test('transcription cost guard blocks expensive jobs before any STT call', async (context) => {
  const captures = setupTranscriptionMocks(context, { analyticsDoc: { aiMinutesUsed: 100 } });
  let sttCalls = 0;
  await assert.rejects(
    () => transcriptionService.processTranscriptionJob(transcriptionJob(captures), {
      env: {},
      plan: 'free',
      now: captures.now,
      audioBuffer: Buffer.from('audio'),
      executors: {
        google: async () => {
          sttCalls += 1;
          return { text: 'should not run' };
        },
      },
    }),
    (error) => {
      assert.equal(error.code, 'AI_USAGE_LIMIT_EXCEEDED');
      assert.equal(error.status, 403);
      return true;
    }
  );
  assert.equal(sttCalls, 0);
  assert.equal(captures.transcriptFindCalls, 0);
  assert.equal(captures.createdTranscripts.length, 0);
  assert.deepEqual(captures.events.map((event) => event.eventType), ['meeting.transcription.failed']);
  assert.equal(captures.events[0].payload.data.code, 'AI_USAGE_LIMIT_EXCEEDED');
  assert.equal(captures.aiLogs.length, 1);
  assert.equal(captures.aiLogs[0].status, 'blocked');
  assert.equal(captures.metrics.length, 1);
  assert.equal(captures.metrics[0].success, false);
});

test('transcription failures mark the transcript failed, emit an event and reject for retry', async (context) => {
  const captures = setupTranscriptionMocks(context);
  await assert.rejects(
    () => transcriptionService.processTranscriptionJob(transcriptionJob(captures, { provider: 'openai', model: 'whisper-1' }), {
      env: {},
      plan: 'free',
      now: captures.now,
      audioBuffer: Buffer.from('audio'),
      executors: {
        openai: async () => {
          throw Object.assign(new Error('provider down'), { code: 'STT_OPENAI_DOWN', status: 502 });
        },
      },
    }),
    { code: 'STT_PROVIDER_UNAVAILABLE', status: 503 }
  );
  assert.equal(captures.failedTranscripts.length, 1);
  assert.equal(captures.failedTranscripts[0].transcriptId, String(captures.transcriptId));
  assert.equal(captures.transcriptUpdates.some((entry) => entry.update.$set.status === 'completed'), false);
  const errorUpdate = captures.recordingUpdates.find((entry) => entry.update.$set.error);
  assert.ok(errorUpdate);
  assert.deepEqual(captures.events.map((event) => event.eventType), [
    'meeting.transcription.started',
    'meeting.transcription.failed',
  ]);
  assert.equal(captures.events[1].payload.data.code, 'STT_PROVIDER_UNAVAILABLE');
  assert.equal(captures.aiLogs.at(-1).status, 'failed');
  assert.equal(captures.metrics.at(-1).success, false);
  assert.equal(captures.analytics.length, 0);
});

test('transcription rejects recordings that are not ready or belong to another company', async (context) => {
  let captures = setupTranscriptionMocks(context, { recordingStatus: 'pending' });
  await assert.rejects(
    () => transcriptionService.processTranscriptionJob(transcriptionJob(captures), { env: {}, now: captures.now, audioBuffer: Buffer.from('a') }),
    { code: 'RECORDING_NOT_READY', status: 409 }
  );
  assert.equal(captures.events.length, 0);
  assert.equal(captures.transcriptFindCalls, 0);

  captures = setupTranscriptionMocks(context, { recordingExists: false });
  await assert.rejects(
    () => transcriptionService.processTranscriptionJob(transcriptionJob(captures), { env: {}, now: captures.now, audioBuffer: Buffer.from('a') }),
    { code: 'MEETING_RECORDING_NOT_FOUND', status: 404 }
  );
  assert.equal(captures.recordingFilter.companyId, String(captures.companyId));
  assert.equal(captures.events.length, 0);
});

test('transcription downloads audio from tenant storage when no buffer is injected', async (context) => {
  const captures = setupTranscriptionMocks(context);
  const downloadCalls = [];
  const result = await transcriptionService.processTranscriptionJob(transcriptionJob(captures), {
    env: {},
    now: captures.now,
    downloadAudio: async (recording) => {
      downloadCalls.push(recording.storageKey);
      return Buffer.from('downloaded-audio');
    },
    executors: {
      google: async (request) => {
        assert.ok(Buffer.isBuffer(request.audioBuffer));
        return { text: 'Audio distant', durationSec: 10, language: 'fr' };
      },
    },
  });
  assert.deepEqual(downloadCalls, [`recordings/${captures.companyId}/${captures.meetingId}/${captures.recordingId}.m4a`]);
  assert.equal(result.segmentCount, 1);
  assert.equal(captures.events.some((event) => event.eventType === 'meeting.transcription.completed'), true);
});

test('speakerAnalysisService detects speakers, maps participants and assigns segments', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const upserts = [];
  context.mock.method(MeetingSpeaker, 'findOneAndUpdate', async (filter, update, options) => {
    upserts.push({ filter, update, options });
    return { _id: new mongoose.Types.ObjectId(), speakerId: filter.speakerId, displayName: filter.speakerId, ...update.$set };
  });
  const session = { id: 'tx' };
  const speakers = await speakerAnalysisService.detectSpeakers({
    companyId,
    meetingId,
    session,
    segments: [
      { speakerId: 'speaker_0', startTime: 0, endTime: 1, text: 'a', confidence: 0.8 },
      { speakerId: 'speaker_0', startTime: 1, endTime: 2, text: 'b', confidence: 0.6 },
      { speakerId: 'speaker_1', startTime: 2, endTime: 3, text: 'c', confidence: null },
    ],
  });
  assert.equal(speakers.length, 2);
  assert.equal(upserts[0].filter.companyId, String(companyId));
  assert.equal(upserts[0].filter.meetingId, String(meetingId));
  assert.equal(upserts[0].options.upsert, true);
  assert.equal(upserts[0].options.session, session);
  assert.equal(upserts[0].update.$set.confidence, 0.7);
  assert.equal(upserts[0].update.$set['metadata.segmentCount'], 2);
  assert.equal(upserts[1].update.$set.confidence, null);
  await assert.rejects(() => speakerAnalysisService.detectSpeakers({ companyId: 'bad', meetingId }), { status: 400 });

  const updates = [];
  context.mock.method(MeetingSpeaker, 'updateOne', async (filter, update) => {
    updates.push({ filter, update });
    return { acknowledged: true };
  });
  const mapping = await speakerAnalysisService.mapParticipants({
    companyId,
    meetingId,
    speakers: [
      { speakerId: 'speaker_0', displayName: 'Alice' },
      { speakerId: 'speaker_1', participantKey: 'bob' },
      { speakerId: 'speaker_2', displayName: 'Inconnu' },
    ],
    participants: [
      { _id: participantId, participantKey: 'alice-key', name: 'Alice' },
      { _id: new mongoose.Types.ObjectId(), participantKey: 'bob', name: 'Bob' },
    ],
    apply: true,
  });
  assert.deepEqual(mapping.speakerMapping, { speaker_0: 'alice-key', speaker_1: 'bob' });
  assert.equal(mapping.assigned.length, 2);
  assert.equal(updates.length, 2);
  assert.equal(updates[0].update.$set.participantKey, 'alice-key');
  assert.equal(updates[0].update.$set.type, 'participant');

  const assigned = speakerAnalysisService.assignSegments({
    segments: [
      { speakerId: 'speaker_0', startTime: 0, endTime: 1, text: 'a', confidence: 0.5 },
      { speakerId: 'speaker_1', startTime: 1, endTime: 2, text: 'b', confidence: 0.5 },
      { speakerId: 'speaker_2', startTime: 2, endTime: 3, text: 'c', confidence: 0.5 },
    ],
    speakerMapping: { speaker_0: 'participant-1', speaker_1: { participantKey: 'participant-2' } },
  });
  assert.deepEqual(assigned.map((segment) => segment.speakerId), ['participant-1', 'participant-2', 'speaker_2']);
});

test('meetingJobWorker handles TRANSCRIPTION jobs and keeps the legacy disabled guard', async (context) => {
  await assert.rejects(
    () => defaultMeetingJobHandler({ type: 'TRANSCRIPTION' }),
    { code: 'AI_EXECUTION_DISABLED', status: 503 }
  );
  await assert.rejects(
    () => defaultMeetingJobHandler({ type: 'TRANSCRIPTION', companyId: 'c', meetingId: 'm', payload: {} }),
    { code: 'AI_EXECUTION_DISABLED', status: 503 }
  );

  const calls = [];
  context.mock.method(transcriptionService, 'processTranscriptionJob', async (job, options) => {
    calls.push({ job, options });
    return { transcriptId: 't1', segmentCount: 2 };
  });
  const job = {
    _id: new mongoose.Types.ObjectId(),
    type: 'TRANSCRIPTION',
    companyId: 'company-1',
    meetingId: 'meeting-1',
    payload: { recordingId: 'recording-1' },
  };
  const options = { env: { STT_PROVIDER: 'deepgram' }, plan: 'pro' };
  const result = await defaultMeetingJobHandler(job, options);
  assert.deepEqual(result, { transcriptId: 't1', segmentCount: 2 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].job, job);
  assert.equal(calls[0].options, options);
});

test('meeting jobs enqueue TRANSCRIPTION and move through retry until completion or definitive failure', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const created = [];
  context.mock.method(MeetingJob, 'create', async (doc) => {
    created.push(doc);
    return { _id: new mongoose.Types.ObjectId(), ...doc };
  });
  await meetingJobService.enqueueMeetingJob({
    type: 'TRANSCRIPTION',
    companyId,
    meetingId,
    payload: { recordingId: String(recordingId) },
    jobKey: `transcription:${recordingId}`,
    maxAttempts: 3,
  });
  assert.equal(created.length, 1);
  assert.equal(created[0].type, 'TRANSCRIPTION');
  assert.equal(created[0].status, 'queued');
  assert.equal(created[0].attempts, 0);
  assert.equal(created[0].maxAttempts, 3);
  assert.equal(created[0].jobKey, `transcription:${recordingId}`);
  assert.equal(created[0].payload.recordingId, String(recordingId));
  await assert.rejects(() => meetingJobService.enqueueMeetingJob({ type: 'UNKNOWN' }), { code: 'INVALID_MEETING_JOB' });

  function fakeJob(maxAttempts = 3) {
    return {
      status: 'queued',
      attempts: 0,
      maxAttempts,
      logs: [],
      saveCalls: 0,
      async save() { this.saveCalls += 1; },
    };
  }

  const retryJob = fakeJob(3);
  const first = await meetingJobService.processMeetingJob(
    retryJob,
    async () => { throw Object.assign(new Error('temporary STT outage'), { code: 'STT_PROVIDER_UNAVAILABLE' }); },
    { now: new Date('2026-12-17T10:00:00.000Z') }
  );
  assert.equal(first.status, 'retrying');
  assert.equal(retryJob.attempts, 1);
  assert.equal(retryJob.status, 'retrying');
  assert.equal(retryJob.errorCode, 'STT_PROVIDER_UNAVAILABLE');
  assert.equal(retryJob.runAt.toISOString(), '2026-12-17T10:00:30.000Z');
  assert.ok(retryJob.logs.some((log) => /Retry scheduled/.test(log.message)));

  const second = await meetingJobService.processMeetingJob(
    retryJob,
    async () => { throw new Error('still down'); },
    { now: new Date('2026-12-17T10:01:00.000Z') }
  );
  assert.equal(second.status, 'retrying');
  assert.equal(retryJob.attempts, 2);
  assert.equal(retryJob.runAt.toISOString(), '2026-12-17T10:02:00.000Z');

  const third = await meetingJobService.processMeetingJob(
    retryJob,
    async () => { throw new Error('still down'); },
    { now: new Date('2026-12-17T10:05:00.000Z') }
  );
  assert.equal(third.status, 'failed');
  assert.equal(retryJob.attempts, 3);
  assert.equal(retryJob.status, 'failed');
  assert.ok(retryJob.logs.some((log) => /Job failed/.test(log.message)));

  const successJob = fakeJob(3);
  const done = await meetingJobService.processMeetingJob(
    successJob,
    async (job) => {
      assert.equal(job.status, 'processing');
      return { transcriptId: 't1', segmentCount: 2 };
    },
    { now: new Date('2026-12-17T10:00:00.000Z'), finishedAt: new Date('2026-12-17T10:00:02.500Z') }
  );
  assert.equal(done.status, 'completed');
  assert.equal(successJob.status, 'completed');
  assert.equal(successJob.durationMs, 2500);
  assert.deepEqual(successJob.result, { transcriptId: 't1', segmentCount: 2 });
  assert.ok(successJob.logs.some((log) => log.message === 'Job completed'));
});

test('Phase 2.0 outbox events are registered, valid and published through the event outbox', async (context) => {
  const expectedTypes = [
    'meeting.recording.started',
    'meeting.recording.uploaded',
    'meeting.recording.ready',
    'meeting.transcription.started',
    'meeting.transcription.completed',
    'meeting.transcription.failed',
    'meeting.speaker.detected',
  ];
  const registered = eventBusService.listMeetingEventTypes();
  for (const type of expectedTypes) {
    assert.equal(registered.includes(type), true, `${type} registered`);
    assert.equal(eventBusService.normalizeEventType(type), type);
  }
  const built = transcriptionService.buildTranscriptionEvents({
    companyId: 'c1', meetingId: 'm1', recordingId: 'r1', userId: 'u1', transcriptId: 't1',
    provider: 'deepgram', model: 'nova-2', segmentCount: 1, durationSec: 10, processingTimeMs: 5,
  });
  assert.equal(built.started.eventType, 'meeting.transcription.started');
  assert.equal(built.completed.eventType, 'meeting.transcription.completed');
  assert.equal(built.failed(new Error('x')).eventType, 'meeting.transcription.failed');
  assert.equal(built.speakerDetected(['s1']).eventType, 'meeting.speaker.detected');

  const outboxRows = [];
  context.mock.method(MeetingEventOutbox, 'create', async (doc) => {
    outboxRows.push(doc);
    return { _id: new mongoose.Types.ObjectId(), ...doc };
  });
  for (const eventType of expectedTypes) {
    const created = await eventOutboxService.createEvent({
      eventType,
      aggregateId: 'recording-1',
      aggregateType: 'meeting_recording',
      payload: { companyId: 'c1', meetingId: 'm1', data: { recordingId: 'recording-1' } },
    });
    assert.equal(created.eventType, eventType);
    assert.equal(created.status, 'pending');
  }
  assert.equal(outboxRows.length, expectedTypes.length);
  assert.equal(outboxRows.every((row) => row.payload.companyId === 'c1'), true);
  await assert.rejects(
    () => eventOutboxService.createEvent({ eventType: 'meeting.unknown.event', aggregateId: 'x' }),
    { code: 'INVALID_MEETING_EVENT' }
  );

  const published = [];
  const unsubscribe = eventBusService.subscribeMeetingEvent('meeting.transcription.completed', (event) => published.push(event));
  try {
    eventOutboxService.dispatchOutboxEvent(outboxRows.find((row) => row.eventType === 'meeting.transcription.completed'));
  } finally {
    unsubscribe();
  }
  assert.equal(published.length, 1);
  assert.equal(published[0].companyId, 'c1');
  assert.equal(published[0].meetingId, 'm1');
  assert.equal(published[0].payload.recordingId, 'recording-1');
});

test('transactional actions accept an array of outbox events for recording completion', async (context) => {
  const events = [];
  const action = await meetingTransactionService.executeMeetingAction({
    action: 'meeting.recording.complete',
    work: async () => ({ _id: 'recording-1', status: 'uploaded' }),
    event: (recording) => [
      { eventType: 'meeting.recording.uploaded', aggregateId: recording._id, payload: { data: {} } },
      { eventType: 'meeting.recording.ready', aggregateId: recording._id, payload: { data: {} } },
    ],
    createEvent: async (input) => {
      events.push(input);
      return { ...input, status: 'pending' };
    },
  });
  assert.equal(action.result.status, 'uploaded');
  assert.equal(action.events.length, 2);
  assert.equal(action.event.eventType, 'meeting.recording.uploaded');
  assert.deepEqual(events.map((event) => event.eventType), ['meeting.recording.uploaded', 'meeting.recording.ready']);
});

test('transcript model stores recordingId, provider, duration, processingTime and segments', () => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const transcript = new MeetingTranscript({
    companyId,
    meetingId,
    recordingId,
    status: 'completed',
    provider: 'google',
    duration: 120,
    processingTime: 1500,
    segments: [{ speakerId: 'speaker_0', startTime: 0, endTime: 2, text: 'Bonjour', confidence: 0.9 }],
  });
  assert.equal(transcript.validateSync(), undefined);
  assert.equal(transcript.recordingId.toString(), String(recordingId));
  assert.equal(transcript.provider, 'google');
  assert.equal(transcript.duration, 120);
  assert.equal(transcript.processingTime, 1500);
  assert.equal(transcript.segments[0].text, 'Bonjour');
  assert.ok(new MeetingTranscript({ companyId, meetingId, segments: [{ startTime: -1, endTime: 1, text: 'x' }] }).validateSync()?.errors?.['segments.0.startTime']);
});
