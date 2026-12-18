const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.MEETING_ENCRYPTION_KEY = process.env.MEETING_ENCRYPTION_KEY || 'a'.repeat(64);

const personalAssistantService = require('../services/personalAssistantService');
const personalMeetingCaptureService = require('../services/personalMeetingCaptureService');
const eventBusService = require('../services/eventBusService');
const MeetingRecording = require('../models/MeetingRecording');
const MeetingTranscript = require('../models/MeetingTranscript');
const MeetingSpeaker = require('../models/MeetingSpeaker');
const MeetingParticipant = require('../models/MeetingParticipant');
const MeetingAnalytics = require('../models/MeetingAnalytics');
const MeetingAIRequestLog = require('../models/MeetingAIRequestLog');
const MeetingEventOutbox = require('../models/MeetingEventOutbox');
const transcriptService = require('../services/meetingTranscriptService');
const transcriptionService = require('../services/transcription/transcriptionService');
const aiRequestLogService = require('../services/aiRequestLogService');
const meetingMetricsService = require('../services/meetingMetricsService');
const meetingAnalyticsService = require('../services/meetingAnalyticsService');

const USER_A = new mongoose.Types.ObjectId().toString();
const USER_B = new mongoose.Types.ObjectId().toString();

function clone(value) {
  if (value === undefined || value === null) return value;
  try { return structuredClone(value); } catch (_) { return JSON.parse(JSON.stringify(value)); }
}

function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, expected]) => {
    if (expected && typeof expected === 'object' && !(expected instanceof Date) && !Array.isArray(expected)) {
      if (Array.isArray(expected.$in)) return expected.$in.some((item) => String(item) === String(doc[key]));
      if (Object.prototype.hasOwnProperty.call(expected, '$ne')) return String(doc[key]) !== String(expected.$ne);
      if (expected.$gt !== undefined || expected.$gte !== undefined || expected.$lt !== undefined || expected.$lte !== undefined) {
        const left = new Date(doc[key] || 0).getTime();
        if (expected.$gt !== undefined && left <= new Date(expected.$gt).getTime()) return false;
        if (expected.$gte !== undefined && left < new Date(expected.$gte).getTime()) return false;
        if (expected.$lt !== undefined && left >= new Date(expected.$lt).getTime()) return false;
        if (expected.$lte !== undefined && left > new Date(expected.$lte).getTime()) return false;
        return true;
      }
    }
    return String(doc[key] ?? '') === String(expected ?? '');
  });
}

function singleQuery(run) {
  const promise = Promise.resolve().then(run);
  for (const method of ['sort', 'limit', 'lean', 'select']) promise[method] = () => promise;
  return promise;
}

function createFakeModel(initial = []) {
  const docs = initial.map((item) => ({ _id: new mongoose.Types.ObjectId().toString(), ...clone(item) }));
  const model = {
    docs,
    async create(data) {
      const now = new Date();
      const doc = { _id: data._id ? String(data._id) : new mongoose.Types.ObjectId().toString(), ...clone(data), createdAt: clone(data.createdAt || now), updatedAt: clone(data.updatedAt || now) };
      docs.push(doc);
      return clone(doc);
    },
    find(filter = {}) {
      return singleQuery(() => docs.filter((doc) => matches(doc, filter)).map(clone));
    },
    findOne(filter = {}) {
      const found = docs.find((doc) => matches(doc, filter));
      return singleQuery(() => (found ? clone(found) : null));
    },
    async findOneAndUpdate(filter = {}, update = {}, options = {}) {
      let index = docs.findIndex((doc) => matches(doc, filter));
      if (index === -1) {
        if (!options.upsert) return null;
        const seed = { _id: new mongoose.Types.ObjectId().toString() };
        for (const [key, value] of Object.entries(filter)) {
          if (!key.startsWith('$')) seed[key] = clone(value);
        }
        const now = new Date();
        const doc = {
          ...seed,
          ...clone(update.$setOnInsert || {}),
          ...clone(update.$set || {}),
          createdAt: clone(update.$setOnInsert?.createdAt || now),
          updatedAt: clone(update.$set?.updatedAt || now),
        };
        docs.push(doc);
        return clone(doc);
      }
      docs[index] = { ...docs[index], ...clone(update.$set || {}), updatedAt: new Date() };
      return clone(docs[index]);
    },
    async updateOne(filter = {}, update = {}) {
      let modifiedCount = 0;
      docs.forEach((doc, index) => {
        if (!matches(doc, filter)) return;
        docs[index] = { ...doc, ...clone(update.$set || {}), updatedAt: new Date() };
        modifiedCount += 1;
      });
      return { modifiedCount };
    },
  };
  return model;
}

function createModels() {
  const names = [
    'PersonalAIAssistant', 'PersonalMemory', 'DailyPersonalBrief', 'MeetingPreparationBrief',
    'LiveMeetingInsight', 'PersonalSuggestion', 'PersonalCoachReport', 'Appointment',
    'PersonalAppointment', 'BusinessTask', 'BusinessDocument', 'Customer', 'MeetingTranscript',
    'MeetingSession', 'MeetingConsent', 'MeetingRecording', 'MeetingJob',
  ];
  return Object.fromEntries(names.map((name) => [name, createFakeModel()]));
}

test('Personal assistant recording flow — consent, upload, transcription job and automatic report', async () => {
  const models = createModels();
  const appointmentId = new mongoose.Types.ObjectId().toString();
  const appointment = { id: appointmentId, title: 'Meeting client X', personName: 'Client X' };

  await personalAssistantService.getOrCreateAssistant({ userId: USER_A, models });
  await assert.rejects(
    () => personalMeetingCaptureService.startPersonalRecording({
      userId: USER_A,
      appointment,
      appointmentId,
      consentGranted: true,
      models,
    }),
    (error) => error.code === 'PERSONAL_MEETING_LISTENING_NOT_ALLOWED' && error.status === 403,
  );
  await personalAssistantService.updatePrivacySettings({ userId: USER_A, permissions: { allowMeetingListening: true }, models });
  await assert.rejects(
    () => personalMeetingCaptureService.startPersonalRecording({
      userId: USER_A,
      appointment,
      appointmentId,
      consentGranted: false,
      models,
    }),
    (error) => error.code === 'PERSONAL_MEETING_CONSENT_REQUIRED' && error.status === 403,
  );

  const recordingCalls = [];
  const recordingService = {
    async startRecording(input) {
      recordingCalls.push({ type: 'start', input });
      return {
        _id: new mongoose.Types.ObjectId().toString(),
        companyId: input.companyId,
        meetingId: input.meetingId,
        status: 'pending',
        storageProvider: input.storageProvider,
        mimeType: input.mimeType,
        fileType: 'audio',
        metadata: { ...input.metadata },
      };
    },
    async createUploadUrl(input) {
      recordingCalls.push({ type: 'uploadUrl', input });
      return { uploadUrl: 'https://storage.test/signed-put', method: 'PUT', recordingId: input.recordingId };
    },
    async completeRecordingUpload(input) {
      recordingCalls.push({ type: 'complete', input });
      return {
        _id: input.recordingId,
        companyId: input.companyId,
        meetingId: input.meetingId,
        status: 'uploaded',
        storageKey: `recordings/${input.companyId}/${input.meetingId}/${input.recordingId}.m4a`,
        storageProvider: 'local',
        mimeType: 'audio/mp4',
        size: Number(input.size || 4096),
        duration: Number(input.duration || 120),
        metadata: { personalAssistant: true, personalUserId: USER_A },
      };
    },
  };
  const jobCalls = [];
  const jobService = {
    async enqueueMeetingJob(input) {
      jobCalls.push(input);
      return { _id: new mongoose.Types.ObjectId().toString(), status: 'queued', type: input.type, payload: input.payload, jobKey: input.jobKey };
    },
  };

  const started = await personalMeetingCaptureService.startPersonalRecording({
    userId: USER_A,
    appointment,
    appointmentId,
    title: appointment.title,
    language: 'fr',
    fileName: 'meeting.m4a',
    mimeType: 'audio/mp4',
    consentGranted: true,
    models,
    recordingService,
  });
  assert.equal(started.consentGranted, true);
  assert.equal(started.consentVersion, 'personal-v1');
  assert.equal(started.consentIds.length, 1);
  assert.match(started.scopeId, /^[a-f0-9]{24}$/);
  assert.notEqual(started.scopeId, USER_A);
  assert.equal(recordingCalls[0].input.metadata.personalAssistant, true);
  assert.equal(recordingCalls[0].input.metadata.personalUserId, USER_A);
  assert.equal(recordingCalls[0].input.metadata.personalAppointmentId, appointmentId);
  assert.equal(recordingCalls[0].input.metadata.personalTitle, 'Meeting client X');

  const sessionDoc = models.MeetingSession.docs.find((doc) => doc._id === started.meetingId);
  assert.ok(sessionDoc);
  assert.equal(sessionDoc.ownerId, USER_A);
  assert.equal(sessionDoc.companyId, started.scopeId);
  assert.equal(sessionDoc.status, 'recording');
  const consentDoc = models.MeetingConsent.docs.find((doc) => doc.meetingId === started.meetingId);
  assert.ok(consentDoc);
  assert.equal(consentDoc.userId, USER_A);
  assert.equal(consentDoc.method, 'explicit_confirmation');
  assert.equal(consentDoc.consentTextHash.length, 64);
  // Simulate the recording document persisted by the existing recording service.
  await models.MeetingRecording.create({ ...recordingCalls[0].input, _id: started.recordingId, status: 'pending', metadata: recordingCalls[0].input.metadata });

  const upload = await personalMeetingCaptureService.createPersonalUploadUrl({
    userId: USER_A,
    meetingId: started.meetingId,
    recordingId: started.recordingId,
    fileName: 'meeting.m4a',
    mimeType: 'audio/mp4',
    models,
    recordingService,
  });
  assert.equal(upload.uploadUrl, 'https://storage.test/signed-put');
  assert.equal(recordingCalls[1].input.companyId, started.scopeId);
  assert.equal(recordingCalls[1].input.meetingId, started.meetingId);

  const completed = await personalMeetingCaptureService.completePersonalRecording({
    userId: USER_A,
    meetingId: started.meetingId,
    recordingId: started.recordingId,
    fileName: 'meeting.m4a',
    mimeType: 'audio/mp4',
    size: 4096,
    duration: 120,
    models,
    recordingService,
    jobService,
  });
  assert.equal(completed.status, 'processing');
  assert.equal(completed.autoReport, true);
  assert.equal(jobCalls.length, 1);
  assert.equal(jobCalls[0].type, 'TRANSCRIPTION');
  assert.equal(jobCalls[0].companyId, started.scopeId);
  assert.equal(jobCalls[0].meetingId, started.meetingId);
  assert.equal(jobCalls[0].payload.recordingId, started.recordingId);
  assert.equal(jobCalls[0].payload.personalAssistant, true);
  assert.equal(jobCalls[0].payload.personalUserId, USER_A);
  assert.equal(jobCalls[0].payload.personalMeetingId, started.meetingId);
  assert.equal(jobCalls[0].payload.personalAppointmentId, appointmentId);
  assert.equal(jobCalls[0].payload.personalTitle, 'Meeting client X');
  assert.equal(jobCalls[0].jobKey, `personal-transcription:${started.recordingId}`);
  assert.equal(models.MeetingSession.docs.find((doc) => doc._id === started.meetingId).status, 'processing');

  // The transcription worker stores the transcript, then the personal hook generates the report.
  const transcriptText = 'Le client hésite sur le budget. Nous avons décidé de proposer une remise. Je vais envoyer le devis demain. Le client doit valider le contrat. Opportunité de vente supplémentaire.';
  await models.MeetingRecording.updateOne({ _id: started.recordingId }, { $set: { status: 'completed', duration: 120 } });
  await models.MeetingTranscript.create({
    companyId: started.scopeId,
    meetingId: started.meetingId,
    recordingId: started.recordingId,
    status: 'completed',
    duration: 120,
    segments: [{ speakerId: 'speaker_0', startTime: 0, endTime: 120, text: transcriptText }],
  });
  const notifications = [];
  const events = [];
  const hookResult = await personalMeetingCaptureService.handleTranscriptionCompleted({
    userId: USER_A,
    companyId: started.scopeId,
    meetingId: started.meetingId,
    recordingId: started.recordingId,
    transcriptId: 'transcript-1',
    transcriptText,
    appointment,
    recordingMetadata: recordingCalls[0].input.metadata,
    models,
    now: new Date('2026-12-18T10:05:00.000Z'),
    notifyUser: async (payload) => {
      notifications.push(payload);
      return { id: 'notification-1' };
    },
    emitEvent: async (payload) => {
      events.push(payload);
      return payload;
    },
  });
  assert.equal(hookResult.autoGenerated, true);
  assert.equal(hookResult.notified, true);
  assert.equal(hookResult.source, 'personal_recording');
  assert.equal(hookResult.report.autoGenerated, true);
  assert.equal(hookResult.report.meetingSessionId, started.meetingId);
  assert.equal(hookResult.report.recordingId, started.recordingId);
  assert.equal(hookResult.report.source, 'personal_recording');
  assert.ok(hookResult.report.decisions.length >= 1);
  assert.ok(hookResult.report.myActions.length >= 1);
  assert.ok(hookResult.report.othersActions.length >= 1);
  assert.ok(hookResult.report.risks.length >= 1);
  assert.ok(hookResult.report.opportunities.length >= 1);
  assert.ok(hookResult.report.recommendations.length >= 1);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].userId, USER_A);
  assert.equal(notifications[0].report.id, hookResult.report.id);
  assert.equal(events.length, 1);
  assert.equal(events[0].eventType, 'personal.report.generated');
  assert.equal(events[0].data.autoGenerated, true);
  assert.equal(events[0].data.recordingId, started.recordingId);
  assert.equal(eventBusService.normalizeEventType('personal.recording.started'), 'personal.recording.started');
  assert.equal(eventBusService.normalizeEventType('personal.recording.completed'), 'personal.recording.completed');
  assert.equal(models.MeetingSession.docs.find((doc) => doc._id === started.meetingId).status, 'completed');
  assert.equal(models.DailyPersonalBrief.docs.filter((doc) => doc.userId === USER_A && doc.kind === 'meeting_report').length, 1);

  const status = await personalMeetingCaptureService.getPersonalRecordingStatus({
    userId: USER_A,
    meetingId: started.meetingId,
    recordingId: started.recordingId,
    models,
  });
  assert.equal(status.sessionStatus, 'completed');
  assert.equal(status.recordingStatus, 'completed');
  assert.equal(status.transcript.status, 'completed');
  assert.match(status.transcript.text, /devis/);
  assert.equal(status.report.id, hookResult.report.id);
  assert.equal(status.autoReport, true);

  // Another user cannot access the recording, upload it or generate its report.
  await assert.rejects(
    () => personalMeetingCaptureService.createPersonalUploadUrl({
      userId: USER_B,
      meetingId: started.meetingId,
      recordingId: started.recordingId,
      models,
      recordingService,
    }),
    (error) => error.status === 404,
  );
  await assert.rejects(
    () => personalMeetingCaptureService.getPersonalRecordingStatus({
      userId: USER_B,
      meetingId: started.meetingId,
      recordingId: started.recordingId,
      models,
    }),
    (error) => error.status === 404,
  );
  await assert.rejects(
    () => personalMeetingCaptureService.handleTranscriptionCompleted({
      userId: USER_B,
      companyId: started.scopeId,
      meetingId: started.meetingId,
      recordingId: started.recordingId,
      transcriptText,
      recordingMetadata: recordingCalls[0].input.metadata,
      models,
      notifyUser: async () => null,
      emitEvent: async () => null,
    }),
    (error) => error.code === 'PERSONAL_RECORDING_SCOPE_MISMATCH',
  );
});

function leanQuery(result) {
  const promise = Promise.resolve(result);
  promise.select = () => promise;
  promise.sort = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('Transcription worker triggers the personal automatic report hook for personal recordings only', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const recordingId = new mongoose.Types.ObjectId();
  const transcriptId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-18T10:10:00.000Z');
  const recording = {
    _id: recordingId,
    companyId,
    meetingId,
    status: 'uploaded',
    storageKey: `recordings/${companyId}/${meetingId}/${recordingId}.m4a`,
    storageProvider: 'local',
    mimeType: 'audio/mp4',
    duration: 120,
    metadata: {
      personalAssistant: true,
      personalUserId: String(userId),
      personalAppointmentId: 'appointment-42',
      personalTitle: 'Meeting client X',
    },
  };
  const events = [];
  context.mock.method(MeetingRecording, 'findOne', () => leanQuery(recording));
  context.mock.method(MeetingRecording, 'updateOne', async () => ({ acknowledged: true }));
  context.mock.method(MeetingRecording, 'findOneAndUpdate', async (filter, update) => ({ _id: recordingId, ...update.$set }));
  context.mock.method(MeetingTranscript, 'findOne', () => leanQuery(null));
  context.mock.method(MeetingTranscript, 'updateOne', async () => ({ acknowledged: true }));
  context.mock.method(MeetingTranscript, 'findOneAndUpdate', async (filter, update) => ({ _id: transcriptId, ...update.$set }));
  context.mock.method(transcriptService, 'createTranscript', async (input) => ({ _id: transcriptId, status: 'pending', ...input }));
  context.mock.method(MeetingSpeaker, 'findOneAndUpdate', async (filter) => ({ _id: new mongoose.Types.ObjectId(), speakerId: filter.speakerId }));
  context.mock.method(MeetingSpeaker, 'updateOne', async () => ({ acknowledged: true }));
  context.mock.method(MeetingParticipant, 'find', () => leanQuery([]));
  context.mock.method(MeetingAIRequestLog, 'countDocuments', async () => 0);
  context.mock.method(MeetingAnalytics, 'findOne', () => leanQuery(null));
  context.mock.method(MeetingEventOutbox, 'create', async (doc) => {
    const row = { ...doc, _id: new mongoose.Types.ObjectId(), status: 'pending' };
    events.push(row);
    return row;
  });
  context.mock.method(aiRequestLogService, 'recordAIRequest', async (input) => input);
  context.mock.method(meetingMetricsService, 'recordAIMetric', async (input) => input);
  context.mock.method(meetingAnalyticsService, 'recordMeetingAnalytics', async (input) => input);

  const hookPayloads = [];
  const result = await transcriptionService.processTranscriptionJob({
    _id: new mongoose.Types.ObjectId(),
    type: 'TRANSCRIPTION',
    companyId: String(companyId),
    meetingId: String(meetingId),
    payload: {
      recordingId: String(recordingId),
      provider: 'google',
      model: 'latest_long',
      language: 'fr',
      userId: String(userId),
      personalAssistant: true,
    },
  }, {
    env: {},
    plan: 'free',
    now,
    audioBuffer: Buffer.from('fake-audio'),
    executors: {
      google: async () => ({
        durationSec: 120,
        language: 'fr',
        segments: [{ speakerId: 'speaker_0', startTime: 0, endTime: 120, text: 'Je vais envoyer le devis demain. Le client doit valider le contrat.' }],
      }),
    },
    personalCompletionHook: async (payload) => {
      hookPayloads.push(payload);
      return { report: { id: 'report-auto-1' }, autoGenerated: true, notified: true };
    },
  });
  assert.equal(hookPayloads.length, 1);
  assert.equal(hookPayloads[0].userId, String(userId));
  assert.equal(hookPayloads[0].meetingId, String(meetingId));
  assert.equal(hookPayloads[0].recordingId, String(recordingId));
  assert.equal(hookPayloads[0].transcriptId, String(transcriptId));
  assert.match(hookPayloads[0].transcriptText, /envoyer le devis/);
  assert.equal(hookPayloads[0].recordingMetadata.personalAssistant, true);
  assert.equal(hookPayloads[0].appointment.id, 'appointment-42');
  assert.equal(hookPayloads[0].appointment.title, 'Meeting client X');
  assert.deepEqual(result.personalReport, { reportId: 'report-auto-1', autoGenerated: true, notified: true });
  assert.equal(result.segmentCount, 1);
  assert.ok(events.some((event) => event.eventType === 'meeting.transcription.completed'));

  // A company meeting without the personal metadata must not trigger the personal hook.
  recording.metadata = {};
  hookPayloads.length = 0;
  await transcriptionService.processTranscriptionJob({
    _id: new mongoose.Types.ObjectId(),
    type: 'TRANSCRIPTION',
    companyId: String(companyId),
    meetingId: String(meetingId),
    payload: { recordingId: String(recordingId), provider: 'google', model: 'latest_long', language: 'fr' },
  }, {
    env: {},
    now,
    audioBuffer: Buffer.from('fake-audio'),
    executors: { google: async () => ({ durationSec: 60, language: 'fr', segments: [{ startTime: 0, endTime: 60, text: 'Bonjour' }] }) },
    personalCompletionHook: async (payload) => {
      hookPayloads.push(payload);
      return { report: { id: 'should-not-run' } };
    },
  });
  assert.equal(hookPayloads.length, 0);
});
