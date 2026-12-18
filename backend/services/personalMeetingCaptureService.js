const crypto = require('crypto');
const User = require('../models/User');
const { notificationEngine } = require('./notificationEngine');
const { extractPreferredPushTokens } = require('../utils/pushTokenSelection');
const personalAssistantService = require('./personalAssistantService');
const meetingCompanionService = require('./meetingCompanionService');
const meetingRecordingService = require('./meetingRecordingService');
const meetingJobService = require('./meetingJobService');
const eventOutboxService = require('./eventOutboxService');
const privacyPolicyService = require('./privacy/privacyPolicyService');
const privacyConsentService = require('./privacy/privacyConsentService');
const {
  asArray,
  findOneLean,
  invalid,
  isValidObjectId,
  normalizeLanguage,
  requireUserId,
  resolveModels,
  serializeEntity,
  toPlain,
  truncate,
} = require('./personalAssistant/personalCore');

const CONSENT_VERSION = 'personal-v1';
const CONSENT_TEXT = 'Consentement explicite pour l’enregistrement audio et la transcription de cette réunion avec l’assistant IA personnel.';
const PERSONAL_SCOPE_PREFIX = 'goon:personal-meeting-scope:';

function resolvePersonalScopeId({ userId, companyId = null, assistant = null } = {}) {
  const uid = requireUserId(userId);
  const candidate = String(companyId || assistant?.companyId || '').trim();
  if (isValidObjectId(candidate)) return candidate;
  return crypto.createHash('sha256').update(`${PERSONAL_SCOPE_PREFIX}${uid}`).digest('hex').slice(0, 24);
}

function consentTextHash() {
  return crypto.createHash('sha256').update(CONSENT_TEXT).digest('hex');
}

function normalizeParticipants(participants = []) {
  return asArray(participants)
    .map((participant, index) => {
      if (typeof participant === 'string') {
        return { participantKey: `participant-${index + 1}`, participantName: truncate(participant, 160) };
      }
      if (!participant || typeof participant !== 'object') return null;
      const participantKey = truncate(participant.participantKey || participant.key || participant.id || `participant-${index + 1}`, 40);
      return {
        participantKey,
        participantName: truncate(participant.participantName || participant.name || participantKey, 160),
      };
    })
    .filter(Boolean)
    .slice(0, 50);
}

function normalizeAppointment({ appointment = null, appointmentId = '', title = '' } = {}) {
  const plain = toPlain(appointment) || {};
  const id = String(appointmentId || plain.id || plain._id || '').trim();
  return {
    id: isValidObjectId(id) ? id : '',
    rawId: id,
    title: truncate(title || plain.title || plain.serviceName || plain.subject || 'Réunion personnelle', 160),
    personName: truncate(plain.personName || plain.clientName || plain.customerName || plain.employerName || '', 160),
  };
}

async function requireAssistantForCapture({ userId, companyId = null, models, now, requireListening = true }) {
  const uid = requireUserId(userId);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models, now });
  personalAssistantService.assertAssistantActive(assistant);
  personalAssistantService.assertAssistantPermission(assistant, 'allowAiAnalysis');
  if (requireListening) personalAssistantService.assertAssistantPermission(assistant, 'allowMeetingListening');
  return { uid, assistant };
}

async function startPersonalRecording({
  userId,
  companyId = null,
  appointment = null,
  appointmentId = '',
  title = '',
  language = 'fr',
  fileName = '',
  mimeType = 'audio/mp4',
  consentGranted = false,
  participants = [],
  models = {},
  recordingService = meetingRecordingService,
  privacy = {},
  now = new Date(),
} = {}) {
  const M = resolveModels(models);
  const { uid, assistant } = await requireAssistantForCapture({ userId, companyId, models: M, now });
  if (consentGranted !== true) {
    throw invalid('Le consentement des participants est requis avant d’enregistrer la réunion.', 403, 'PERSONAL_MEETING_CONSENT_REQUIRED');
  }
  const normalizedAppointment = normalizeAppointment({ appointment, appointmentId, title });
  const scopeId = resolvePersonalScopeId({ userId: uid, companyId, assistant });
  const consentHash = consentTextHash();
  const normalizedParticipants = normalizeParticipants(participants);
  const SessionModel = M.MeetingSession;
  const ConsentModel = M.MeetingConsent;
  const session = await SessionModel.create({
    companyId: scopeId,
    ownerId: uid,
    createdBy: uid,
    appointmentId: normalizedAppointment.id || null,
    title: normalizedAppointment.title,
    kind: 'call',
    status: 'recording',
    startedAt: now,
    language: normalizeLanguage(language, assistant.language || 'fr'),
    retentionDays: 30,
    recordingRetentionDays: 30,
    traceId: `personal:${uid}`,
  });
  const sessionId = String(session._id || session.id);

  const ownerConsent = await ConsentModel.create({
    companyId: scopeId,
    meetingId: sessionId,
    userId: uid,
    participantKey: 'owner',
    participantName: 'Utilisateur',
    consentVersion: CONSENT_VERSION,
    consentTextHash: consentHash,
    method: 'explicit_confirmation',
    grantedAt: now,
    revokedAt: null,
  });
  const participantConsents = [];
  for (const participant of normalizedParticipants) {
    const doc = await ConsentModel.create({
      companyId: scopeId,
      meetingId: sessionId,
      userId: uid,
      participantKey: participant.participantKey,
      participantName: participant.participantName,
      consentVersion: CONSENT_VERSION,
      consentTextHash: consentHash,
      method: 'explicit_confirmation',
      grantedAt: now,
      revokedAt: null,
    });
    participantConsents.push(doc);
  }

  const resolvePolicy = typeof privacy.resolvePolicy === 'function'
    ? privacy.resolvePolicy
    : privacyPolicyService.resolveRuntimePolicy;
  const verifyProcessing = typeof privacy.verifyProcessing === 'function'
    ? privacy.verifyProcessing
    : privacyConsentService.verifyProcessing;
  const policy = await resolvePolicy({ companyId: scopeId, meetingId: sessionId, session, models: M, env: process.env });
  await verifyProcessing({
    companyId: scopeId,
    meetingId: sessionId,
    action: 'recording',
    session,
    policy,
    consents: [ownerConsent, ...participantConsents].map(toPlain),
    participants: normalizedParticipants.map((participant) => ({
      participantKey: participant.participantKey,
      participantName: participant.participantName,
      isActive: true,
      consentStatus: 'granted',
    })),
    actorId: uid,
    now,
    audit: false,
    resourceType: 'meeting_recording',
    resourceId: sessionId,
  });

  const recording = await recordingService.startRecording({
    companyId: scopeId,
    meetingId: sessionId,
    storageProvider: process.env.STORAGE_PROVIDER || 'local',
    mimeType,
    fileType: 'audio',
    retentionDays: 30,
    now,
    metadata: {
      personalAssistant: true,
      personalUserId: uid,
      personalAppointmentId: normalizedAppointment.id || '',
      personalTitle: normalizedAppointment.title,
      personalLanguage: normalizeLanguage(language, assistant.language || 'fr'),
      personalConsentVersion: CONSENT_VERSION,
      ...(fileName ? { originalFileName: truncate(fileName, 200) } : {}),
    },
  });

  return {
    scopeId,
    meetingId: sessionId,
    recordingId: String(recording._id || recording.id),
    consentIds: [String(ownerConsent._id || ownerConsent.id), ...participantConsents.map((doc) => String(doc._id || doc.id))],
    consentVersion: CONSENT_VERSION,
    consentGranted: true,
    session: serializeEntity(session),
    recording: serializeEntity(recording),
  };
}

async function getOwnedPersonalSession({ userId, meetingId, companyId = null, models = {}, now = new Date(), SessionModel = null } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  if (!isValidObjectId(meetingId)) throw invalid('Identifiant de session de réunion invalide.', 400, 'INVALID_PERSONAL_MEETING_SESSION');
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now });
  const scopeId = resolvePersonalScopeId({ userId: uid, companyId, assistant });
  const session = await findOneLean(SessionModel || M.MeetingSession, { _id: String(meetingId), companyId: scopeId, ownerId: uid });
  if (!session) throw invalid('Session d’enregistrement personnelle introuvable.', 404, 'PERSONAL_MEETING_SESSION_NOT_FOUND');
  return { uid, assistant, scopeId, session };
}

async function createPersonalUploadUrl({
  userId,
  meetingId,
  recordingId,
  companyId = null,
  fileName = '',
  mimeType = '',
  size = null,
  duration = null,
  expiresInSec = undefined,
  storageProvider = undefined,
  models = {},
  recordingService = meetingRecordingService,
  now = new Date(),
} = {}) {
  const { uid, scopeId, session } = await getOwnedPersonalSession({ userId, meetingId, companyId, models, now });
  const recording = await findOneLean(resolveModels(models).MeetingRecording, {
    _id: String(recordingId || '').trim(),
    companyId: scopeId,
    meetingId: String(session._id || meetingId),
  });
  if (!recording || recording.metadata?.personalAssistant !== true || String(recording.metadata?.personalUserId || '') !== uid) {
    throw invalid('Enregistrement personnel introuvable.', 404, 'PERSONAL_RECORDING_NOT_FOUND');
  }
  return recordingService.createUploadUrl({
    companyId: scopeId,
    meetingId: String(session._id || meetingId),
    recordingId: String(recordingId).trim(),
    fileName,
    mimeType: mimeType || recording.mimeType || 'audio/mp4',
    size,
    duration,
    expiresInSec,
    provider: storageProvider,
    env: process.env,
    now,
  });
}

async function completePersonalRecording({
  userId,
  meetingId,
  recordingId,
  companyId = null,
  fileName = '',
  mimeType = '',
  size = null,
  duration = null,
  models = {},
  recordingService = meetingRecordingService,
  jobService = meetingJobService,
  now = new Date(),
} = {}) {
  const M = resolveModels(models);
  const { uid, scopeId, session } = await getOwnedPersonalSession({ userId, meetingId, companyId, models: M, now });
  const sessionId = String(session._id || meetingId);
  const recording = await recordingService.completeRecordingUpload({
    companyId: scopeId,
    meetingId: sessionId,
    recordingId: String(recordingId || '').trim(),
    fileName,
    mimeType,
    size,
    duration,
    env: process.env,
    now,
  });
  const job = await jobService.enqueueMeetingJob({
    type: 'TRANSCRIPTION',
    companyId: scopeId,
    meetingId: sessionId,
    payload: {
      recordingId: String(recording._id || recordingId),
      storageKey: recording.storageKey,
      storageProvider: recording.storageProvider,
      mimeType: recording.mimeType || mimeType || 'audio/mp4',
      durationSec: Number(recording.duration || duration || 0),
      language: session.language || 'fr',
      userId: uid,
      personalAssistant: true,
      personalUserId: uid,
      personalMeetingId: sessionId,
      personalAppointmentId: session.appointmentId ? String(session.appointmentId) : '',
      personalTitle: session.title || '',
    },
    jobKey: `personal-transcription:${recording._id || recordingId}`,
    maxAttempts: 3,
    now,
  });
  const SessionModel = M.MeetingSession;
  if (SessionModel && typeof SessionModel.updateOne === 'function') {
    await SessionModel.updateOne(
      { _id: sessionId, ownerId: uid },
      { $set: { status: 'processing', endedAt: now } },
    ).catch(() => null);
  }
  return {
    meetingId: sessionId,
    recordingId: String(recording._id || recordingId),
    recording: serializeEntity(recording),
    job: serializeEntity(job),
    status: 'processing',
    autoReport: true,
  };
}

async function defaultNotifyReportReady({ userId, report, now = new Date() }) {
  const user = await User.findById(userId).select('_id language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations').lean();
  if (!user) return null;
  const tokens = extractPreferredPushTokens(user);
  return notificationEngine.notify({
    receiver: user,
    notification: {
      senderType: 'system',
      senderName: 'GoOn Assistant',
      title: normalizeLanguage(user.language) === 'fr' ? 'Rapport de réunion terminé' : 'Meeting report ready',
      message: normalizeLanguage(user.language) === 'fr'
        ? 'Votre rapport personnel est disponible dans Mes rapports.'
        : 'Your personal report is available in My reports.',
      type: 'personal_assistant',
      status: 'reports',
      read: false,
      metadata: {
        section: 'reports',
        personalSection: 'reports',
        personalBriefId: String(report?.id || ''),
        autoGenerated: true,
      },
      idempotencyKey: `personal-auto-report:${userId}:${report?.id || report?.meetingSessionId || 'report'}`,
    },
    data: {
      type: 'personal_assistant',
      section: 'reports',
      personalSection: 'reports',
      personalBriefId: String(report?.id || ''),
      autoGenerated: true,
    },
    pushOptions: { tokens },
    skipDelivery: tokens.length === 0,
  });
}

async function defaultEmitPersonalEvent({ eventType, userId, companyId, aggregateId, data, now }) {
  try {
    return await eventOutboxService.createEvent(personalAssistantService.buildPersonalOutboxEvent({
      eventType,
      aggregateId,
      userId,
      companyId,
      actorId: userId,
      data: { ...(data || {}), generatedAt: (now instanceof Date ? now : new Date(now)).toISOString() },
    }));
  } catch (_) {
    return null;
  }
}

async function handleTranscriptionCompleted({
  userId,
  companyId = null,
  meetingId,
  recordingId,
  transcriptId = '',
  transcriptText = '',
  appointment = null,
  recordingMetadata = {},
  models = {},
  generateReport = meetingCompanionService.generateMeetingReport,
  notifyUser = defaultNotifyReportReady,
  emitEvent = defaultEmitPersonalEvent,
  now = new Date(),
} = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, models: M, now });
  personalAssistantService.assertAssistantActive(assistant);
  personalAssistantService.assertAssistantPermission(assistant, 'allowAiAnalysis');
  const meta = recordingMetadata && typeof recordingMetadata === 'object' ? recordingMetadata : {};
  if (meta.personalAssistant !== true || String(meta.personalUserId || '') !== uid) {
    throw invalid('Enregistrement non lié à cet assistant personnel.', 403, 'PERSONAL_RECORDING_SCOPE_MISMATCH');
  }
  const text = truncate(transcriptText, 200000);
  const reportCompanyId = assistant.companyId || null;
  const sourceAppointment = toPlain(appointment) || {};
  const report = await generateReport({
    userId: uid,
    companyId: reportCompanyId,
    appointment: {
      title: sourceAppointment.title || meta.personalTitle || 'Réunion personnelle',
      personName: sourceAppointment.personName || '',
    },
    appointmentId: sourceAppointment.id || meta.personalAppointmentId || '',
    title: sourceAppointment.title || meta.personalTitle || '',
    transcript: text,
    meetingSessionId: String(meetingId || ''),
    recordingId: String(recordingId || ''),
    source: 'personal_recording',
    autoGenerated: true,
    models: M,
    now,
  });

  const SessionModel = M.MeetingSession;
  if (SessionModel && typeof SessionModel.updateOne === 'function' && isValidObjectId(meetingId)) {
    await SessionModel.updateOne(
      { _id: String(meetingId), ownerId: uid },
      { $set: { status: 'completed', endedAt: now } },
    ).catch(() => null);
  }

  let notified = false;
  try {
    const notification = await notifyUser({ userId: uid, report, now, transcriptId: transcriptId ? String(transcriptId) : '' });
    notified = notification !== null && notification !== undefined;
  } catch (_) {
    notified = false;
  }

  await emitEvent({
    eventType: 'personal.report.generated',
    userId: uid,
    companyId: reportCompanyId,
    aggregateId: report?.id || report?.referenceId || meetingId || uid,
    data: {
      appointmentId: sourceAppointment.id || meta.personalAppointmentId || '',
      meetingSessionId: String(meetingId || ''),
      recordingId: String(recordingId || ''),
      transcriptId: transcriptId ? String(transcriptId) : '',
      autoGenerated: true,
      source: 'personal_recording',
      externalSendTriggered: false,
    },
    now,
  });

  return {
    report,
    autoGenerated: true,
    source: 'personal_recording',
    notified,
    eventType: 'personal.report.generated',
  };
}

async function getPersonalRecordingStatus({
  userId,
  meetingId,
  recordingId,
  companyId = null,
  models = {},
  now = new Date(),
} = {}) {
  const M = resolveModels(models);
  const { uid, scopeId, session } = await getOwnedPersonalSession({ userId, meetingId, companyId, models: M, now });
  const sessionId = String(session._id || meetingId);
  const recording = await findOneLean(M.MeetingRecording, {
    _id: String(recordingId || '').trim(),
    companyId: scopeId,
    meetingId: sessionId,
  });
  if (!recording || recording.metadata?.personalAssistant !== true || String(recording.metadata?.personalUserId || '') !== uid) {
    throw invalid('Enregistrement personnel introuvable.', 404, 'PERSONAL_RECORDING_NOT_FOUND');
  }
  const transcript = await findOneLean(M.MeetingTranscript, { companyId: scopeId, meetingId: sessionId });
  const transcriptText = transcript && transcript.status === 'completed'
    ? asArray(transcript.segments).map((segment) => segment?.text || '').filter(Boolean).join(' ')
    : '';
  const reports = await meetingCompanionService.listMeetingReports({ userId: uid, limit: 50, models: M });
  const report = reports.find((item) => String(item.meetingSessionId || '') === sessionId || String(item.recordingId || '') === String(recordingId))
    || reports.find((item) => session.appointmentId && String(item.appointmentId || '') === String(session.appointmentId))
    || null;
  return {
    meetingId: sessionId,
    recordingId: String(recording._id || recordingId),
    sessionStatus: String(session.status || 'processing'),
    recordingStatus: String(recording.status || 'pending'),
    durationSec: Number(recording.duration || 0),
    transcript: {
      id: transcript ? String(transcript._id || '') : '',
      status: transcript ? String(transcript.status || 'processing') : 'pending',
      text: transcriptText,
      transcriptAvailable: transcript?.status === 'completed',
    },
    report,
    autoReport: true,
  };
}

module.exports = {
  CONSENT_TEXT,
  CONSENT_VERSION,
  completePersonalRecording,
  consentTextHash,
  createPersonalUploadUrl,
  getOwnedPersonalSession,
  getPersonalRecordingStatus,
  handleTranscriptionCompleted,
  normalizeParticipants,
  resolvePersonalScopeId,
  startPersonalRecording,
};
