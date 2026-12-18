const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const authMiddleware = require('../middleware/authMiddleware');
const storageService = require('../services/storage/storageService');
const rbacService = require('../services/rbacService');
const meetingTransactionService = require('../services/meetingTransactionService');
const privacyPolicyService = require('../services/privacy/privacyPolicyService');
const personalAssistantService = require('../services/personalAssistantService');
const personalMemoryService = require('../services/personalMemoryService');
const meetingCompanionService = require('../services/meetingCompanionService');
const personalMeetingCaptureService = require('../services/personalMeetingCaptureService');
const personalSuggestionService = require('../services/personalSuggestionService');
const personalCoachService = require('../services/personalCoachService');
const dailyCompanionService = require('../services/dailyCompanionService');
const User = require('../models/User');
const MeetingRecording = require('../models/MeetingRecording');
const PersonalAppointment = require('../models/PersonalAppointment');
const Appointment = require('../models/Appointment');
const {
  asArray,
  findMany,
  findOneLean,
  isValidObjectId,
  resolveModels,
  serializeEntity,
} = require('../services/personalAssistant/personalCore');

const router = express.Router();
router.use(authMiddleware);

const uploadPersonalAudio = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 1 },
}).single('file');

const FAILURES = {
  assistant: 'Impossible de charger votre assistant IA personnel.',
  update: 'Impossible de modifier votre assistant IA personnel.',
  dashboard: 'Impossible de charger votre assistant personnel.',
  brief: 'Impossible de générer votre brief personnel.',
  reflection: 'Impossible de générer votre réflexion du soir.',
  prepare: 'Impossible de préparer cette réunion.',
  recording: 'Impossible de traiter l’enregistrement de la réunion.',
  report: 'Impossible de générer le rapport personnel.',
  insights: 'Impossible d’analyser la réunion.',
  memory: 'Impossible de traiter votre mémoire personnelle.',
  search: 'Impossible d’exécuter la recherche personnelle.',
  suggestions: 'Impossible de traiter les suggestions.',
  coach: 'Impossible de générer votre rapport de coach.',
  data: 'Impossible de supprimer vos données personnelles.',
};

function sendError(res, error, fallback = 'Erreur interne.') {
  const status = Number(error?.status) || 500;
  const payload = { error: status < 500 ? error.message : fallback };
  if (error?.code) payload.code = error.code;
  return res.status(status).json(payload);
}

async function currentUser(req) {
  if (!req.user?.uid) return null;
  return User.findOne({ firebaseUid: req.user.uid }).select('_id name email language');
}

async function requireUser(req, res) {
  const user = await currentUser(req);
  if (!user) {
    res.status(401).json({ error: 'Utilisateur authentifié introuvable.' });
    return null;
  }
  return user;
}

async function resolveCompany(req, res, companyId) {
  try {
    return await personalAssistantService.resolvePersonalCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId,
      permission: 'meetings:read',
      rbac: rbacService,
    });
  } catch (error) {
    sendError(res, error, 'Accès entreprise refusé.');
    return null;
  }
}

async function emitEvent({ action, work, eventType, aggregateId, companyId = null, userId, data = {} }) {
  const executed = await meetingTransactionService.executeMeetingAction({
    action,
    work: async () => work(),
    event: (result) => personalAssistantService.buildPersonalOutboxEvent({
      eventType: typeof eventType === 'function' ? eventType(result) : eventType,
      aggregateId: typeof aggregateId === 'function' ? aggregateId(result) : aggregateId,
      userId,
      companyId,
      actorId: userId,
      data: typeof data === 'function' ? data(result) : data,
    }),
  });
  return executed.result;
}

function serializeList(rows) {
  return asArray(rows).map((row) => serializeEntity(row));
}

async function findOwnedAppointment({ userId, appointmentId, models = {} }) {
  const id = String(appointmentId || '').trim();
  if (!id) return null;
  if (!isValidObjectId(id)) {
    const error = new Error('Identifiant de rendez-vous invalide.');
    error.status = 400;
    throw error;
  }
  const M = resolveModels(models);
  const personal = await findOneLean(M.PersonalAppointment, { _id: id, userId });
  if (personal && String(personal.userId) === String(userId)) {
    return { ...personal, _source: 'personal' };
  }
  let goon = null;
  if (M.Appointment && typeof M.Appointment.findById === 'function') {
    goon = await M.Appointment.findById(id).lean();
  } else {
    goon = await findOneLean(M.Appointment, { _id: id });
  }
  if (goon && (String(goon.senderId) === String(userId) || String(goon.receiverId) === String(userId))) {
    return { ...goon, _source: 'goon' };
  }
  return null;
}

router.get('/me/assistant', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.query?.companyId);
    if (!company) return;
    const assistant = await personalAssistantService.getOrCreateAssistant({
      userId: user._id,
      companyId: company.companyId,
      models: {},
    });
    const policy = company.companyId
      ? await privacyPolicyService.resolveRuntimePolicy({ companyId: company.companyId }).catch(() => null)
      : null;
    return res.json({
      success: true,
      data: {
        assistant,
        privacyPolicy: policy ? {
          source: policy.source,
          profileKey: policy.profileKey,
          aiMode: policy.aiMode,
          notice: policy.notice || '',
        } : null,
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURES.assistant);
  }
});

router.patch('/me/assistant', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const assistant = await emitEvent({
      action: 'personal.assistant.update',
      work: () => personalAssistantService.updateAssistant({
        userId: user._id,
        updates: req.body || {},
        models: {},
      }),
      eventType: 'personal.assistant.updated',
      aggregateId: user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { changedFields: Object.keys(req.body || {}) },
    });
    return res.json({ success: true, data: assistant });
  } catch (error) {
    return sendError(res, error, FAILURES.update);
  }
});

router.patch('/me/privacy', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const assistant = await emitEvent({
      action: 'personal.privacy.update',
      work: () => personalAssistantService.updatePrivacySettings({
        userId: user._id,
        privacyMode: req.body?.privacyMode,
        permissions: req.body?.permissions,
        models: {},
      }),
      eventType: 'personal.privacy.updated',
      aggregateId: user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { privacyMode: req.body?.privacyMode, permissions: req.body?.permissions || {} },
    });
    return res.json({ success: true, data: assistant });
  } catch (error) {
    return sendError(res, error, FAILURES.update);
  }
});

router.get('/me/dashboard', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.query?.companyId);
    if (!company) return;
    const [dashboard, context] = await Promise.all([
      dailyCompanionService.getPersonalDashboard({ userId: user._id, companyId: company.companyId }),
      dailyCompanionService.collectPersonalContext({ userId: user._id, companyId: company.companyId }),
    ]);
    return res.json({
      success: true,
      data: {
        ...dashboard,
        userName: user.name || '',
        meetings: context.upcomingAppointments,
        todayMeetings: context.todayAppointments,
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURES.dashboard);
  }
});

router.post('/me/brief/generate', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const brief = await emitEvent({
      action: 'personal.brief.generate',
      work: async () => {
        const context = await dailyCompanionService.collectPersonalContext({ userId: user._id, companyId: company.companyId });
        return dailyCompanionService.generateDailyPersonalBrief({
          userId: user._id,
          companyId: company.companyId,
          userName: user.name,
          appointments: req.body?.appointments || (context.todayAppointments.length ? context.todayAppointments : context.upcomingAppointments),
          tasks: req.body?.tasks || context.openTasks,
          followUps: req.body?.followUps || [],
          opportunities: req.body?.opportunities || [],
        });
      },
      eventType: 'personal.brief.generated',
      aggregateId: user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { dateKey: new Date().toISOString().slice(0, 10) },
    });
    return res.json({ success: true, data: brief });
  } catch (error) {
    return sendError(res, error, FAILURES.brief);
  }
});

router.post('/me/reflection/generate', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const reflection = await emitEvent({
      action: 'personal.reflection.generate',
      work: () => dailyCompanionService.generateDailyReflection({
        userId: user._id,
        companyId: company.companyId,
        meetingsCompleted: req.body?.meetingsCompleted,
        goalsReached: req.body?.goalsReached,
        tasksCompleted: req.body?.tasksCompleted,
        blockers: req.body?.blockers,
        recommendations: req.body?.recommendations,
      }),
      eventType: 'personal.reflection.generated',
      aggregateId: user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { dateKey: new Date().toISOString().slice(0, 10) },
    });
    return res.json({ success: true, data: reflection });
  } catch (error) {
    return sendError(res, error, FAILURES.reflection);
  }
});

router.get('/me/briefs', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const kind = String(req.query?.kind || '').trim().toLowerCase();
    const rows = await findMany(
      require('../models/DailyPersonalBrief'),
      kind ? { userId: String(user._id), kind } : { userId: String(user._id) },
      { sort: { generatedAt: -1 }, limit: Math.min(100, Math.max(1, Number(req.query?.limit) || 30)) },
    );
    return res.json({
      success: true,
      data: rows.filter((row) => String(row.userId) === String(user._id)).map(dailyCompanionService.serializeBrief),
    });
  } catch (error) {
    return sendError(res, error, FAILURES.dashboard);
  }
});

router.get('/me/meetings', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.query?.companyId);
    if (!company) return;
    const context = await dailyCompanionService.collectPersonalContext({ userId: user._id, companyId: company.companyId });
    const preparations = await meetingCompanionService.listPreparationBriefs({ userId: user._id, limit: 50 });
    return res.json({
      success: true,
      data: {
        meetings: context.upcomingAppointments,
        today: context.todayAppointments,
        preparations,
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURES.dashboard);
  }
});

router.post('/me/meetings/recordings/start', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const owned = req.body?.appointmentId
      ? await findOwnedAppointment({ userId: user._id, appointmentId: req.body.appointmentId })
      : null;
    if (req.body?.appointmentId && !owned) {
      return res.status(404).json({ error: 'Rendez-vous introuvable pour cet utilisateur.' });
    }
    const result = await emitEvent({
      action: 'personal.recording.start',
      work: () => personalMeetingCaptureService.startPersonalRecording({
        userId: user._id,
        companyId: company.companyId,
        appointment: req.body?.appointment || owned || null,
        appointmentId: req.body?.appointmentId || '',
        title: req.body?.title || owned?.title || '',
        language: req.body?.language || user.language || 'fr',
        fileName: req.body?.fileName || '',
        mimeType: req.body?.mimeType || 'audio/mp4',
        consentGranted: req.body?.consentGranted === true,
        participants: req.body?.participants || [],
      }),
      eventType: 'personal.recording.started',
      aggregateId: (created) => created?.recordingId || user._id,
      userId: user._id,
      companyId: company.companyId,
      data: (created) => ({
        meetingId: created?.meetingId || '',
        recordingId: created?.recordingId || '',
        consentGranted: true,
        consentVersion: created?.consentVersion || '',
        audioStored: false,
      }),
    });
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.recording);
  }
});

router.post('/me/meetings/:meetingId/recordings/upload-url', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const result = await personalMeetingCaptureService.createPersonalUploadUrl({
      userId: user._id,
      meetingId: req.params.meetingId,
      recordingId: req.body?.recordingId,
      companyId: company.companyId,
      fileName: req.body?.fileName || '',
      mimeType: req.body?.mimeType || '',
      size: req.body?.size,
      duration: req.body?.duration,
      expiresInSec: req.body?.expiresInSec,
      storageProvider: req.body?.storageProvider,
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.recording);
  }
});

// Local storage cannot be reached from a phone: the app sends the audio file over HTTP.
router.post('/me/meetings/:meetingId/recordings/:recordingId/upload', uploadPersonalAudio, async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const recording = await MeetingRecording.findOne({
      _id: req.params.recordingId,
      meetingId: req.params.meetingId,
      'metadata.personalAssistant': true,
      'metadata.personalUserId': String(user._id),
    });
    if (!recording) {
      return res.status(404).json({ error: 'Enregistrement personnel introuvable.', code: 'PERSONAL_RECORDING_NOT_FOUND' });
    }
    if (!['pending', 'uploading', 'failed'].includes(recording.status)) {
      return res.status(409).json({ error: 'Cet enregistrement n’est plus en attente d’upload.', code: 'RECORDING_NOT_UPLOADABLE' });
    }
    if (!recording.storageKey) {
      return res.status(409).json({ error: 'Aucune clé de stockage associée à cet enregistrement.', code: 'RECORDING_UPLOAD_MISSING' });
    }
    if (!req.file?.buffer?.length) {
      return res.status(400).json({ error: 'Fichier audio manquant.', code: 'AUDIO_FILE_MISSING' });
    }
    const uploaded = await storageService.uploadFile({
      key: recording.storageKey,
      buffer: req.file.buffer,
      contentType: req.file.mimetype || recording.mimeType || 'audio/mp4',
      provider: recording.storageProvider || 'local',
      providerOptions: { env: process.env },
    });
    await MeetingRecording.updateOne(
      { _id: recording._id },
      { $set: { size: req.file.size, mimeType: req.file.mimetype || recording.mimeType || 'audio/mp4', error: '' } }
    );
    return res.json({
      success: true,
      data: { recordingId: String(recording._id), key: uploaded.key, size: uploaded.size, storageProvider: uploaded.provider },
    });
  } catch (error) {
    return sendError(res, error, FAILURES.recording);
  }
});

router.post('/me/meetings/:meetingId/recordings/:recordingId/complete', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const result = await emitEvent({
      action: 'personal.recording.complete',
      work: () => personalMeetingCaptureService.completePersonalRecording({
        userId: user._id,
        meetingId: req.params.meetingId,
        recordingId: req.params.recordingId,
        companyId: company.companyId,
        fileName: req.body?.fileName || '',
        mimeType: req.body?.mimeType || '',
        size: req.body?.size,
        duration: req.body?.duration,
      }),
      eventType: 'personal.recording.completed',
      aggregateId: (completed) => completed?.recordingId || req.params.recordingId,
      userId: user._id,
      companyId: company.companyId,
      data: (completed) => ({
        meetingId: completed?.meetingId || req.params.meetingId,
        recordingId: completed?.recordingId || req.params.recordingId,
        jobId: completed?.job?.id || '',
        autoReport: true,
        externalSendTriggered: false,
      }),
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.recording);
  }
});

router.get('/me/meetings/:meetingId/recordings/:recordingId/status', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.query?.companyId);
    if (!company) return;
    const result = await personalMeetingCaptureService.getPersonalRecordingStatus({
      userId: user._id,
      meetingId: req.params.meetingId,
      recordingId: req.params.recordingId,
      companyId: company.companyId,
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.recording);
  }
});

router.post('/me/meetings/prepare', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const owned = await findOwnedAppointment({ userId: user._id, appointmentId: req.body?.appointmentId });
    if (req.body?.appointmentId && !owned) {
      return res.status(404).json({ error: 'Rendez-vous introuvable pour cet utilisateur.' });
    }
    if (!owned && !req.body?.title && !req.body?.appointment?.title) {
      return res.status(400).json({ error: 'Rendez-vous ou intitulé obligatoire pour préparer la réunion.' });
    }
    const brief = await emitEvent({
      action: 'personal.meeting.prepare',
      work: () => meetingCompanionService.prepareMeetingBrief({
        userId: user._id,
        appointment: req.body?.appointment || owned || {},
        appointmentId: req.body?.appointmentId || '',
        companyId: company.companyId,
        history: req.body?.history || [],
        decisions: req.body?.decisions || [],
        notes: req.body?.notes || owned?.notes || '',
        personName: req.body?.personName || owned?.personName || owned?.senderName || '',
        title: req.body?.title || '',
        models: {},
      }),
      eventType: 'personal.meeting.prepared',
      aggregateId: (result) => result?.id || req.body?.appointmentId || user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { appointmentId: req.body?.appointmentId || '', aiActionEngine: false },
    });
    return res.json({ success: true, data: brief });
  } catch (error) {
    return sendError(res, error, FAILURES.prepare);
  }
});

router.post('/me/meetings/report', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const owned = await findOwnedAppointment({ userId: user._id, appointmentId: req.body?.appointmentId });
    if (req.body?.appointmentId && !owned) {
      return res.status(404).json({ error: 'Rendez-vous introuvable pour cet utilisateur.' });
    }
    const report = await emitEvent({
      action: 'personal.meeting.report',
      work: () => meetingCompanionService.generateMeetingReport({
        userId: user._id,
        appointment: req.body?.appointment || owned || {},
        appointmentId: req.body?.appointmentId || '',
        companyId: company.companyId,
        title: req.body?.title || '',
        transcript: req.body?.transcript || '',
        notes: req.body?.notes || owned?.notes || '',
        decisions: req.body?.decisions || [],
        actions: req.body?.actions || [],
      }),
      eventType: 'personal.report.generated',
      aggregateId: (result) => result?.id || req.body?.appointmentId || user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { appointmentId: req.body?.appointmentId || '', externalSendTriggered: false },
    });
    return res.json({ success: true, data: report });
  } catch (error) {
    return sendError(res, error, FAILURES.report);
  }
});

router.get('/me/reports', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const reports = await meetingCompanionService.listMeetingReports({ userId: user._id, limit: req.query?.limit });
    return res.json({ success: true, data: reports });
  } catch (error) {
    return sendError(res, error, FAILURES.dashboard);
  }
});

router.post('/me/live-insights', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    if (req.body?.appointmentId) {
      const owned = await findOwnedAppointment({ userId: user._id, appointmentId: req.body.appointmentId });
      if (!owned) return res.status(404).json({ error: 'Rendez-vous introuvable pour cet utilisateur.' });
    }
    const result = await emitEvent({
      action: 'personal.insight.create',
      work: () => meetingCompanionService.createLiveInsights({
        userId: user._id,
        text: req.body?.text,
        speaker: req.body?.speaker || '',
        appointmentId: req.body?.appointmentId || '',
        companyId: company.companyId,
        consentGranted: req.body?.consentGranted === true,
        timestamp: req.body?.timestamp || null,
      }),
      eventType: 'personal.insight.created',
      aggregateId: user._id,
      userId: user._id,
      companyId: company.companyId,
      data: (resultData) => ({ count: resultData?.count || 0, appointmentId: req.body?.appointmentId || '' }),
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.insights);
  }
});

router.get('/me/live-insights', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const insights = await meetingCompanionService.listLiveInsights({
      userId: user._id,
      appointmentId: req.query?.appointmentId || '',
      limit: req.query?.limit,
    });
    return res.json({ success: true, data: insights });
  } catch (error) {
    return sendError(res, error, FAILURES.insights);
  }
});

router.get('/me/memory', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const result = await personalMemoryService.listPersonalMemories({
      userId: user._id,
      level: req.query?.level || '',
      query: req.query?.query || '',
      limit: req.query?.limit,
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.memory);
  }
});

router.post('/me/memory', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const memory = await emitEvent({
      action: 'personal.memory.create',
      work: () => personalMemoryService.createPersonalMemory({
        userId: user._id,
        input: req.body || {},
        companyId: company.companyId,
      }),
      eventType: 'personal.memory.created',
      aggregateId: (result) => result?.id || user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { level: req.body?.level || 'short_term' },
    });
    return res.status(201).json({ success: true, data: memory });
  } catch (error) {
    return sendError(res, error, FAILURES.memory);
  }
});

router.delete('/me/memory/:memoryId', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const result = await emitEvent({
      action: 'personal.memory.delete',
      work: () => personalMemoryService.deletePersonalMemory({ userId: user._id, memoryId: req.params.memoryId }),
      eventType: 'personal.memory.deleted',
      aggregateId: req.params.memoryId,
      userId: user._id,
      data: { clearedAll: false },
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.memory);
  }
});

router.delete('/me/memory', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const result = await emitEvent({
      action: 'personal.memory.clear',
      work: () => personalMemoryService.clearPersonalMemories({ userId: user._id }),
      eventType: 'personal.memory.deleted',
      aggregateId: user._id,
      userId: user._id,
      data: { clearedAll: true },
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.memory);
  }
});

router.post('/me/search', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const assistant = await personalAssistantService.getOrCreateAssistant({ userId: user._id, companyId: company.companyId });
    const result = await emitEvent({
      action: 'personal.search.execute',
      work: () => personalMemoryService.searchPersonalKnowledge({
        userId: user._id,
        query: req.body?.query,
        companyId: company.companyId,
        privacyMode: assistant.privacyMode,
        limit: req.body?.limit,
      }),
      eventType: 'personal.search.executed',
      aggregateId: user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { privacyMode: assistant.privacyMode, searchedCompanyData: Boolean(company.companyId && assistant.privacyMode !== 'private') },
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.search);
  }
});

router.get('/me/suggestions', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const result = await personalSuggestionService.listPersonalSuggestions({
      userId: user._id,
      status: req.query?.status || '',
      type: req.query?.type || '',
      limit: req.query?.limit,
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.suggestions);
  }
});

router.post('/me/suggestions', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const suggestion = await emitEvent({
      action: 'personal.suggestion.create',
      work: () => personalSuggestionService.createPersonalSuggestion({
        userId: user._id,
        input: req.body || {},
        companyId: company.companyId,
      }),
      eventType: 'personal.suggestion.created',
      aggregateId: (result) => result?.id || user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { type: req.body?.type || '' },
    });
    return res.status(201).json({ success: true, data: suggestion });
  } catch (error) {
    return sendError(res, error, FAILURES.suggestions);
  }
});

router.post('/me/suggestions/:suggestionId/decide', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const result = await emitEvent({
      action: 'personal.suggestion.decide',
      work: () => personalSuggestionService.decidePersonalSuggestion({
        userId: user._id,
        suggestionId: req.params.suggestionId,
        decision: req.body?.decision,
        autoApprove: false,
      }),
      eventType: (decided) => decided?.eventType || 'personal.suggestion.approved',
      aggregateId: req.params.suggestionId,
      userId: user._id,
      companyId: company.companyId,
      data: (decided) => ({
        approved: decided?.approved === true,
        externalSendTriggered: false,
        actionEngineUsed: Boolean(decided?.actionPlan),
      }),
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.suggestions);
  }
});

router.get('/me/coach', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const report = await personalCoachService.getLatestCoachReport({ userId: user._id });
    return res.json({ success: true, data: report });
  } catch (error) {
    return sendError(res, error, FAILURES.coach);
  }
});

router.post('/me/coach/generate', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const company = await resolveCompany(req, res, req.body?.companyId || req.query?.companyId);
    if (!company) return;
    const report = await emitEvent({
      action: 'personal.coach.generate',
      work: async () => {
        const context = await dailyCompanionService.collectPersonalContext({ userId: user._id, companyId: company.companyId });
        const suggestions = await findMany(require('../models/PersonalSuggestion'), { userId: String(user._id) }, { limit: 200 });
        return personalCoachService.generateCoachReport({
          userId: user._id,
          companyId: company.companyId,
          periodType: req.body?.periodType || 'month',
          period: req.body?.period || null,
          meetings: req.body?.meetings || context.appointments.map((appointment) => ({
            status: appointment.status === 'completed' ? 'completed' : 'planned',
            durationMinutes: appointment.durationMinutes || 0,
            followUpDone: false,
          })),
          tasks: req.body?.tasks || context.tasks,
          suggestions: req.body?.suggestions || suggestions.filter((row) => String(row.userId) === String(user._id)),
        });
      },
      eventType: 'personal.coach.generated',
      aggregateId: user._id,
      userId: user._id,
      companyId: company.companyId,
      data: { periodType: req.body?.periodType || 'month' },
    });
    return res.json({ success: true, data: report });
  } catch (error) {
    return sendError(res, error, FAILURES.coach);
  }
});

router.delete('/me/data', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const result = await emitEvent({
      action: 'personal.data.delete',
      work: () => personalAssistantService.deletePersonalData({ userId: user._id }),
      eventType: 'personal.data.deleted',
      aggregateId: user._id,
      userId: user._id,
      data: { includeAssistant: false, externalActionsTriggered: false },
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURES.data);
  }
});

module.exports = router;
