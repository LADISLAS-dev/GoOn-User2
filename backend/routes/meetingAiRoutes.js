const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { logAuditEvent } = require('../services/auditLogService');
const meetingTransactionService = require('../services/meetingTransactionService');
const meetingFeatureFlagService = require('../services/meetingFeatureFlagService');
const meetingOperationsService = require('../services/meetingOperationsService');
const meetingRecordingService = require('../services/meetingRecordingService');
const meetingJobService = require('../services/meetingJobService');
const MeetingSession = require('../models/MeetingSession');
const MeetingParticipant = require('../models/MeetingParticipant');
const MeetingConsent = require('../models/MeetingConsent');
const MeetingUsage = require('../models/MeetingUsage');
const MeetingSettings = require('../models/MeetingSettings');
const Customer = require('../models/Customer');
const BusinessTask = require('../models/BusinessTask');
const BusinessDocument = require('../models/BusinessDocument');
const Invoice = require('../models/Invoice');
const Appointment = require('../models/Appointment');
const meetingAiService = require('../services/meetingAiService');
const MeetingIntelligence = require('../models/MeetingIntelligence');
const MeetingMemory = require('../models/MeetingMemory');
const MeetingTranscript = require('../models/MeetingTranscript');
const PrivacyProfile = require('../models/PrivacyProfile');
const privacyPolicyService = require('../services/privacy/privacyPolicyService');
const privacyConsentService = require('../services/privacy/privacyConsentService');
const privacyAccessService = require('../services/privacy/privacyAccessService');
const privacyEncryptionService = require('../services/privacy/privacyEncryptionService');
const privacyProfiles = require('../services/privacy/privacyProfiles');
const sensitiveDataService = require('../services/privacy/sensitiveDataService');
const dataRedactionService = require('../services/privacy/dataRedactionService');
const complianceReportService = require('../services/privacy/complianceReportService');
const { recordPrivacyEvent, PRIVACY_EVENT_TYPES } = require('../services/privacy/privacyAuditService');
const meetingMemoryService = require('../services/meetingMemoryService');
const intelligencePipelineService = require('../services/meetingIntelligence/intelligencePipelineService');
const meetingCRMService = require('../services/meetingIntelligence/meetingCRMService');

const router = express.Router();
router.use(authMiddleware);

const DEFAULT_SETTINGS = {
  suggestionsEnabled: true,
  coachEnabled: true,
  automationEnabled: false,
  crmAutoApply: false,
  retentionDays: 30,
  recordingRetentionDays: 30,
  providerPolicy: 'default',
  provider: '',
  model: '',
  fallbackProvider: '',
  fallbackModel: '',
  temperature: 0.3,
  maxTokens: 1200,
  language: '',
};

function sendError(res, error, fallback) {
  const status = Number(error?.status) || 500;
  const payload = { error: status < 500 ? error.message : fallback };
  if (error?.code) payload.code = error.code;
  return res.status(status).json(payload);
}

async function authorizePrivacyAction(req, res, { session, access, action, resourceType, resourceId, entityType, entityId, policy, audit = true }) {
  try {
    return await privacyAccessService.authorizePrivacyAccess({
      action,
      companyId: session.companyId,
      meetingId: session._id,
      access,
      session,
      req,
      policy: policy || undefined,
      resourceType: resourceType || 'meeting_session',
      resourceId: resourceId || String(session._id),
      entityType: entityType || 'meeting_session',
      entityId: entityId || String(session._id),
      audit,
    });
  } catch (error) {
    sendError(res, error, 'Accès refusé par la politique de confidentialité.');
    return null;
  }
}

function isValidObjectId(value) {
  return mongoose.Types.ObjectId.isValid(String(value || ''));
}

function plainSession(session) {
  return typeof session?.toObject === 'function' ? session.toObject() : session;
}

// Builds an outbox event written in the same MongoDB transaction as the business change.
function buildOutboxEvent({ eventType, aggregateId, aggregateType = 'meeting', companyId = null, meetingId = null, actorId = null, data = {} }) {
  return {
    eventType,
    aggregateType,
    aggregateId: String(aggregateId),
    payload: {
      companyId: companyId ? String(companyId) : null,
      meetingId: meetingId ? String(meetingId) : null,
      actorId: actorId ? String(actorId) : null,
      data: data && typeof data === 'object' ? data : {},
    },
  };
}

function withSession(options, txSession) {
  return txSession ? { ...options, session: txSession } : options;
}

async function createModelWithSession(Model, data, txSession) {
  if (txSession) {
    const [created] = await Model.create([data], { session: txSession });
    return created;
  }
  return Model.create(data);
}

async function saveDocument(doc, txSession) {
  if (txSession) return doc.save({ session: txSession });
  return doc.save();
}

async function resolveAccess(req, res, companyId, permission) {
  if (!isValidObjectId(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const access = await resolveCompanyAccess({
    firebaseUid: req.user?.uid,
    companyId: String(companyId),
    permission,
  });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  return access;
}

async function resolveSession(req, res, permission) {
  const sessionId = req.params.sessionId;
  if (!isValidObjectId(sessionId)) {
    res.status(400).json({ error: 'Identifiant de séance invalide.' });
    return null;
  }
  const session = await MeetingSession.findById(String(sessionId));
  if (!session) {
    res.status(404).json({ error: 'Séance introuvable.' });
    return null;
  }
  const access = await resolveAccess(req, res, String(session.companyId), permission);
  if (!access) return null;
  return { session, access };
}

async function resolveMeeting(req, res, permission) {
  const meetingId = req.params.meetingId;
  if (!isValidObjectId(meetingId)) {
    res.status(400).json({ error: 'Identifiant de réunion invalide.' });
    return null;
  }
  const session = await MeetingSession.findById(String(meetingId));
  if (!session) {
    res.status(404).json({ error: 'Séance introuvable.' });
    return null;
  }
  const access = await resolveAccess(req, res, String(session.companyId), permission);
  if (!access) return null;
  return { session, access };
}

async function assertCompanyReference(Model, id, companyId, message) {
  if (!id) return;
  const exists = await Model.exists({ _id: id, companyId });
  if (!exists) {
    const error = new Error(message);
    error.status = 400;
    throw error;
  }
}

router.get('/features', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'meetings:read');
    if (!access) return;
    const features = await meetingFeatureFlagService.resolveMeetingFeatures({
      companyId: access.company._id,
      userId: access.user._id,
    });
    return res.json({
      success: true,
      data: { features, keys: meetingFeatureFlagService.listMeetingFeatureKeys() },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les fonctionnalités IA des réunions.');
  }
});

router.patch('/features', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId, 'meetings:settings:manage');
    if (!access) return;

    const scope = String(req.body?.scope || 'company').trim().toLowerCase();
    if (!meetingFeatureFlagService.FEATURE_SCOPES.has(scope)) {
      return res.status(400).json({ error: 'Portée de fonctionnalité invalide.' });
    }
    if (scope === 'global' && !superAdminMiddleware.isSuperAdmin(req.user)) {
      return res.status(403).json({ error: 'Accès réservé au Super Admin pour les fonctionnalités globales.' });
    }

    const updates = meetingFeatureFlagService.normalizeFeatureUpdates(req.body?.features);
    await meetingTransactionService.executeMeetingAction({
      action: 'meeting.features.update',
      work: async (txSession) => meetingFeatureFlagService.updateMeetingFeatureFlags({
        companyId: access.company._id,
        userId: access.user._id,
        scope,
        features: updates,
        actorId: access.user._id,
        ...(txSession ? { session: txSession } : {}),
      }),
      event: buildOutboxEvent({
        eventType: 'meeting.feature.updated',
        aggregateType: 'meeting_feature_flag',
        aggregateId: scope === 'global' ? 'global' : String(access.company._id),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { scope, updated: updates.map((update) => update.key) },
      }),
    });

    const changedFields = [
      'featureKey',
      'enabled',
      ...(updates.some((update) => update.beta !== undefined) ? ['beta'] : []),
      'scope',
    ];
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_feature_flag.update',
      entityType: 'meeting_feature_flag',
      entityId: scope === 'global' ? 'global' : String(access.company._id),
      changedFields,
    });

    const features = await meetingFeatureFlagService.resolveMeetingFeatures({
      companyId: access.company._id,
      userId: access.user._id,
    });

    return res.json({
      success: true,
      data: { features, updated: updates.map((update) => update.key), scope },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer les fonctionnalités IA des réunions.');
  }
});

router.get('/metrics', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'meetings:settings:manage');
    if (!access) return;

    const metrics = await meetingOperationsService.getMeetingOperationsMetrics({
      companyId: String(access.company._id),
      now: new Date(),
    });

    const format = String(req.query.format || 'json').trim().toLowerCase();
    if (format === 'prometheus') {
      res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      return res.status(200).send(meetingOperationsService.renderOperationsPrometheusMetrics(metrics));
    }
    if (format !== 'json') {
      return res.status(400).json({ error: 'Format de métriques invalide.' });
    }
    return res.json({ success: true, data: metrics, format: 'json' });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les métriques des réunions.');
  }
});

router.get('/today', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'meetings:read');
    if (!access) return;

    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const companyId = access.company._id;

    const [sessions, urgentTasks, priorityCustomers] = await Promise.all([
      MeetingSession.find({
        companyId,
        status: { $ne: 'cancelled' },
        $or: [
          { scheduledAt: { $gte: dayStart, $lt: dayEnd } },
          { startedAt: { $gte: dayStart, $lt: dayEnd } },
        ],
      }).sort({ scheduledAt: 1, startedAt: 1 }).limit(50).lean(),
      BusinessTask.find({
        companyId,
        status: { $in: ['todo', 'in_progress', 'blocked'] },
        priority: { $in: ['high', 'urgent'] },
      }).sort({ dueAt: 1 }).limit(10).lean(),
      Customer.find({ companyId, isFavorite: true }).sort({ updatedAt: -1 }).limit(10).lean(),
    ]);

    const reminders = sessions
      .filter((session) => session.scheduledAt && new Date(session.scheduledAt).getTime() >= now.getTime())
      .map((session) => ({
        sessionId: String(session._id),
        title: session.title || '',
        scheduledAt: session.scheduledAt,
      }));

    return res.json({
      success: true,
      data: {
        date: dayStart.toISOString(),
        sessions,
        reminders,
        urgentTasks,
        priorityCustomers,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger l’agenda des réunions.');
  }
});

router.get('/settings', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'meetings:read');
    if (!access) return;
    const settings = await MeetingSettings.findOne({ companyId: access.company._id }).lean();
    return res.json({
      success: true,
      data: settings
        ? { ...DEFAULT_SETTINGS, ...settings }
        : { companyId: String(access.company._id), ...DEFAULT_SETTINGS },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les réglages des réunions.');
  }
});

router.patch('/settings', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId, 'meetings:settings:manage');
    if (!access) return;

    const patch = meetingAiService.normalizeMeetingSettingsInput(req.body || {});
    if (!Object.keys(patch).length) {
      return res.status(400).json({ error: 'Aucune modification de réglage fournie.' });
    }

    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.settings.update',
      work: async (txSession) => {
        const query = MeetingSettings.findOneAndUpdate(
          { companyId: access.company._id },
          { $set: { ...patch, updatedBy: access.user._id } },
          withSession({ upsert: true, new: true, setDefaultsOnInsert: true }, txSession)
        );
        return query.lean();
      },
      event: buildOutboxEvent({
        eventType: 'meeting.settings.updated',
        aggregateType: 'meeting_settings',
        aggregateId: String(access.company._id),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { changedFields: Object.keys(patch) },
      }),
    });
    const settings = action.result;

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_settings.update',
      entityType: 'meeting_settings',
      entityId: String(access.company._id),
      changedFields: Object.keys(patch),
    });

    return res.json({ success: true, data: { ...DEFAULT_SETTINGS, ...settings } });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer les réglages des réunions.');
  }
});

router.post('/sessions', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId, 'meetings:manage');
    if (!access) return;

    const settings = await MeetingSettings.findOne({ companyId: access.company._id }).lean();
    const privacyPolicy = await privacyPolicyService.resolveRuntimePolicy({ companyId: access.company._id });
    const usePolicyRetention = privacyPolicy.source === 'company';
    const input = meetingAiService.normalizeMeetingSessionInput(req.body || {}, {
      defaults: {
        retentionDays: usePolicyRetention ? privacyPolicy.retentionDays : (settings?.retentionDays ?? DEFAULT_SETTINGS.retentionDays),
        recordingRetentionDays: usePolicyRetention ? privacyPolicy.recordingRetentionDays : (settings?.recordingRetentionDays ?? DEFAULT_SETTINGS.recordingRetentionDays),
      },
    });
    if (usePolicyRetention) {
      if (!input.privacyProfileKey) input.privacyProfileKey = privacyPolicy.profileKey;
      if (!input.aiPrivacyMode) input.aiPrivacyMode = privacyPolicy.aiMode;
    }

    await assertCompanyReference(Appointment, input.appointmentId, access.company._id, 'Rendez-vous introuvable pour cette entreprise.');
    await assertCompanyReference(Customer, input.customerId, access.company._id, 'Client introuvable pour cette entreprise.');

    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.session.create',
      work: async (txSession) => createModelWithSession(MeetingSession, {
        ...input,
        companyId: access.company._id,
        ownerId: access.user._id,
        createdBy: access.user._id,
        status: 'scheduled',
        retentionExpiresAt: meetingAiService.computeRetentionExpiry(input.retentionDays),
      }, txSession),
      event: (session) => buildOutboxEvent({
        eventType: 'meeting.created',
        aggregateId: session._id,
        companyId: access.company._id,
        meetingId: session._id,
        actorId: access.user._id,
        data: { status: session.status, title: session.title || '' },
      }),
    });
    const session = action.result;

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_session.create',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: Object.keys(input),
    });

    return res.status(201).json({ success: true, data: session });
  } catch (error) {
    return sendError(res, error, 'Impossible de créer la séance.');
  }
});

router.get('/sessions/:sessionId', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session } = resolved;

    const [consents, participants] = await Promise.all([
      MeetingConsent.find({ meetingId: session._id, revokedAt: null }).select('-ipHash').lean(),
      MeetingParticipant.find({ meetingId: session._id }).select('-__v').lean(),
    ]);

    return res.json({
      success: true,
      data: { ...plainSession(session), consents, participants },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la séance.');
  }
});

router.patch('/sessions/:sessionId', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;

    if (session.status === 'cancelled') {
      return res.status(409).json({ error: 'Cette séance est annulée.', code: 'SESSION_STATE_CONFLICT' });
    }

    const patch = meetingAiService.normalizeMeetingSessionInput(req.body || {}, { partial: true });
    if (!Object.keys(patch).length) {
      return res.status(400).json({ error: 'Aucune modification de séance fournie.' });
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'appointmentId')) {
      await assertCompanyReference(Appointment, patch.appointmentId, access.company._id, 'Rendez-vous introuvable pour cette entreprise.');
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'customerId')) {
      await assertCompanyReference(Customer, patch.customerId, access.company._id, 'Client introuvable pour cette entreprise.');
    }

    Object.assign(session, patch);
    if (Object.prototype.hasOwnProperty.call(patch, 'retentionDays')) {
      const base = session.createdAt ? new Date(session.createdAt) : new Date();
      session.retentionExpiresAt = meetingAiService.computeRetentionExpiry(session.retentionDays, base);
    }
    await session.save();

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_session.update',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: Object.keys(patch),
    });

    return res.json({ success: true, data: session });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier la séance.');
  }
});

router.delete('/sessions/:sessionId', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;

    if (session.status !== 'cancelled') {
      await meetingTransactionService.executeMeetingAction({
        action: 'meeting.session.cancel',
        work: async (txSession) => {
          session.status = 'cancelled';
          session.cancelledAt = new Date();
          await saveDocument(session, txSession);
          return session;
        },
        event: (updated) => buildOutboxEvent({
          eventType: 'meeting.cancelled',
          aggregateId: updated._id,
          companyId: access.company._id,
          meetingId: updated._id,
          actorId: access.user._id,
          data: { status: updated.status, cancelledAt: updated.cancelledAt },
        }),
      });
      await logAuditEvent(req, {
        companyId: access.company._id,
        actorId: access.user._id,
        action: 'meeting_session.cancel',
        entityType: 'meeting_session',
        entityId: String(session._id),
        changedFields: ['status'],
      });
    }

    return res.json({ success: true, data: session });
  } catch (error) {
    return sendError(res, error, 'Impossible d’annuler la séance.');
  }
});

router.post('/sessions/:sessionId/consent', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;

    if (session.status === 'cancelled') {
      return res.status(409).json({ error: 'Cette séance est annulée.', code: 'SESSION_STATE_CONFLICT' });
    }

    const input = meetingAiService.normalizeConsentInput(req.body || {});
    const now = new Date();

    await MeetingParticipant.findOneAndUpdate(
      { companyId: session.companyId, meetingId: session._id, participantKey: input.participantKey },
      {
        $set: {
          name: input.participantName,
          consentStatus: 'granted',
        },
        $setOnInsert: {
          companyId: session.companyId,
          meetingId: session._id,
          participantKey: input.participantKey,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const fields = {
      participantName: input.participantName,
      consentVersion: input.consentVersion,
      consentTextHash: input.consentTextHash,
      method: input.method,
      grantedAt: now,
      userId: access.user._id,
      ipHash: meetingAiService.hashIp(req.ip),
      deviceInfo: String(req.get?.('user-agent') || '').slice(0, 200),
      retentionExpiresAt: meetingAiService.computeRetentionExpiry(session.retentionDays),
    };

    const existing = await MeetingConsent.findOne({
      companyId: session.companyId,
      meetingId: session._id,
      participantKey: input.participantKey,
      revokedAt: null,
    });

    let consent;
    if (existing) {
      Object.assign(existing, fields);
      await existing.save();
      consent = existing;
    } else {
      consent = await MeetingConsent.create({
        ...fields,
        companyId: session.companyId,
        meetingId: session._id,
        participantKey: input.participantKey,
      });
    }

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_session.consent_grant',
      entityType: 'meeting_consent',
      entityId: String(consent._id),
      changedFields: ['participantKey', 'participantName', 'consentVersion', 'method'],
    });

    return res.status(201).json({ success: true, data: meetingAiService.sanitizeConsent(consent) });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer le consentement.');
  }
});

router.delete('/sessions/:sessionId/consent/:participantKey', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;

    const participantKey = String(req.params.participantKey || '').trim().slice(0, 40);
    if (!participantKey) {
      return res.status(400).json({ error: 'Identifiant du participant invalide.' });
    }

    const consent = await MeetingConsent.findOne({
      companyId: session.companyId,
      meetingId: session._id,
      participantKey,
      revokedAt: null,
    });
    if (!consent) {
      return res.status(404).json({ error: 'Consentement introuvable.' });
    }

    consent.revokedAt = new Date();
    await consent.save();

    await MeetingParticipant.updateOne(
      { companyId: session.companyId, meetingId: session._id, participantKey },
      { $set: { consentStatus: 'revoked' } }
    );

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_session.consent_revoke',
      entityType: 'meeting_consent',
      entityId: String(consent._id),
      changedFields: ['participantKey'],
    });

    return res.json({
      success: true,
      data: { participantKey, revokedAt: consent.revokedAt },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de révoquer le consentement.');
  }
});

router.post('/sessions/:sessionId/start', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    const now = new Date();

    if (!['scheduled', 'consent_pending'].includes(session.status)) {
      return res.status(409).json({
        error: 'La séance ne peut pas être démarrée dans son état actuel.',
        code: 'SESSION_STATE_CONFLICT',
      });
    }

    const activeConsent = await MeetingConsent.exists({
      companyId: session.companyId,
      meetingId: session._id,
      revokedAt: null,
    });
    if (!activeConsent) {
      return res.status(409).json({
        error: 'Consentement requis avant de démarrer l’enregistrement.',
        code: 'CONSENT_REQUIRED',
      });
    }

    if (privacyPolicyService.isDbConnected()) {
      try {
        await privacyConsentService.verifyProcessing({
          companyId: session.companyId,
          meetingId: session._id,
          action: 'audio',
          provider: req.body?.provider || '',
          session,
          req,
          actorId: access.user._id,
          now,
          resourceType: 'meeting_session',
          resourceId: String(session._id),
        });
      } catch (error) {
        return sendError(res, error, 'Traitement audio bloqué par la politique de confidentialité.');
      }
    }

    const periodKey = meetingAiService.getPeriodKey(now);
    const monthlyLimit = meetingAiService.getMonthlyMinutesLimit();
    const usage = await MeetingUsage.findOne({ companyId: session.companyId, periodKey }).lean();
    const usedMinutes = Number(usage?.minutesUsed || 0);
    const limit = Number(usage?.minutesLimit ?? monthlyLimit);
    if (usedMinutes >= limit) {
      return res.status(429).json({
        error: 'Quota de minutes de réunion atteint pour cette période.',
        code: 'QUOTA_EXCEEDED',
      });
    }

    await meetingTransactionService.executeMeetingAction({
      action: 'meeting.session.start',
      work: async (txSession) => {
        meetingAiService.startSession(session, now);
        await MeetingUsage.findOneAndUpdate(
          { companyId: session.companyId, periodKey },
          { $setOnInsert: { minutesLimit: monthlyLimit }, $inc: { sessionsStarted: 1 } },
          withSession({ upsert: true, new: true, setDefaultsOnInsert: true }, txSession)
        );
        await saveDocument(session, txSession);
        return session;
      },
      event: buildOutboxEvent({
        eventType: 'meeting.started',
        aggregateId: session._id,
        companyId: access.company._id,
        meetingId: session._id,
        actorId: access.user._id,
        data: { status: session.status, startedAt: session.startedAt },
      }),
    });

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_session.start',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['status', 'startedAt'],
    });

    return res.json({ success: true, data: session });
  } catch (error) {
    return sendError(res, error, 'Impossible de démarrer la séance.');
  }
});

router.post('/sessions/:sessionId/pause', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;

    await meetingTransactionService.executeMeetingAction({
      action: 'meeting.session.pause',
      work: async (txSession) => {
        meetingAiService.pauseSession(session, new Date());
        await saveDocument(session, txSession);
        return session;
      },
      event: buildOutboxEvent({
        eventType: 'meeting.paused',
        aggregateId: session._id,
        companyId: access.company._id,
        meetingId: session._id,
        actorId: access.user._id,
        data: { status: session.status, pausedAt: session.pausedAt },
      }),
    });

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_session.pause',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['status'],
    });

    return res.json({ success: true, data: session });
  } catch (error) {
    return sendError(res, error, 'Impossible de mettre la séance en pause.');
  }
});

router.post('/sessions/:sessionId/resume', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;

    await meetingTransactionService.executeMeetingAction({
      action: 'meeting.session.resume',
      work: async (txSession) => {
        meetingAiService.resumeSession(session, new Date());
        await saveDocument(session, txSession);
        return session;
      },
      event: buildOutboxEvent({
        eventType: 'meeting.resumed',
        aggregateId: session._id,
        companyId: access.company._id,
        meetingId: session._id,
        actorId: access.user._id,
        data: { status: session.status, pausedSec: session.pausedSec },
      }),
    });

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_session.resume',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['status'],
    });

    return res.json({ success: true, data: session });
  } catch (error) {
    return sendError(res, error, 'Impossible de reprendre la séance.');
  }
});

router.post('/sessions/:sessionId/stop', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    const now = new Date();

    const periodKey = meetingAiService.getPeriodKey(now);
    const monthlyLimit = meetingAiService.getMonthlyMinutesLimit();
    await meetingTransactionService.executeMeetingAction({
      action: 'meeting.session.stop',
      work: async (txSession) => {
        meetingAiService.stopSession(session, now);
        session.retentionExpiresAt = meetingAiService.computeRetentionExpiry(session.retentionDays, now);
        await saveDocument(session, txSession);
        const minutes = Math.max(0, Math.ceil(Number(session.durationSec || 0) / 60));
        await MeetingUsage.findOneAndUpdate(
          { companyId: session.companyId, periodKey },
          {
            $setOnInsert: { minutesLimit: monthlyLimit },
            $inc: { minutesUsed: minutes, sessionsCompleted: 1 },
          },
          withSession({ upsert: true, new: true, setDefaultsOnInsert: true }, txSession)
        );
        return session;
      },
      event: buildOutboxEvent({
        eventType: 'meeting.completed',
        aggregateId: session._id,
        companyId: access.company._id,
        meetingId: session._id,
        actorId: access.user._id,
        data: { status: session.status, durationSec: session.durationSec },
      }),
    });

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_session.stop',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['status', 'endedAt', 'durationSec'],
    });

    return res.json({ success: true, data: session });
  } catch (error) {
    return sendError(res, error, 'Impossible d’arrêter la séance.');
  }
});

router.post('/:meetingId/recordings/start', async (req, res) => {
  try {
    const resolved = await resolveMeeting(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    if (['cancelled', 'completed', 'failed', 'expired', 'archived', 'deleted'].includes(session.status)) {
      return res.status(409).json({
        error: 'La réunion ne permet pas de démarrer un enregistrement.',
        code: 'SESSION_STATE_CONFLICT',
      });
    }

    const now = new Date();
    const recordingPolicy = await privacyPolicyService.resolveRuntimePolicy({
      companyId: session.companyId,
      meetingId: session._id,
      session,
    });
    if (privacyPolicyService.isDbConnected()) {
      try {
        await privacyConsentService.verifyProcessing({
          companyId: session.companyId,
          meetingId: session._id,
          action: 'audio',
          provider: req.body?.provider || '',
          session,
          policy: recordingPolicy,
          req,
          actorId: access.user._id,
          now,
          resourceType: 'meeting_recording',
          resourceId: String(session._id),
          entityType: 'meeting_session',
          entityId: String(session._id),
        });
      } catch (error) {
        return sendError(res, error, 'Enregistrement audio bloqué par la politique de confidentialité.');
      }
    }
    let audioEncryption = null;
    let encryptionVersion = null;
    if (recordingPolicy.encryptionRequired) {
      try {
        const encryptionStatus = privacyEncryptionService.assertEncryptionReady(recordingPolicy, { env: process.env });
        encryptionVersion = encryptionStatus.status?.activeVersion || null;
        audioEncryption = privacyEncryptionService.buildAudioEncryptionMetadata(recordingPolicy, { env: process.env });
      } catch (error) {
        return sendError(res, error, 'Chiffrement obligatoire indisponible pour cet enregistrement.');
      }
    }
    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.recording.start',
      work: async (txSession) => meetingRecordingService.createRecording({
        companyId: session.companyId,
        meetingId: session._id,
        storageProvider: req.body?.storageProvider || process.env.STORAGE_PROVIDER || 'local',
        mimeType: req.body?.mimeType || 'audio/mp4',
        fileType: 'audio',
        encryptionVersion,
        retentionDays: session.recordingRetentionDays ?? (recordingPolicy.source !== 'default' ? recordingPolicy.recordingRetentionDays : 30),
        metadata: {
          startedBy: String(access.user._id),
          startedAt: now.toISOString(),
          privacyProfileKey: recordingPolicy.profileKey,
          ...(audioEncryption ? { audioEncryption } : {}),
          ...(req.body?.fileName ? { originalFileName: String(req.body.fileName).trim().slice(0, 200) } : {}),
        },
        now,
        session: txSession,
      }),
      event: (recording) => buildOutboxEvent({
        eventType: 'meeting.recording.started',
        aggregateType: 'meeting_recording',
        aggregateId: recording._id,
        companyId: session.companyId,
        meetingId: session._id,
        actorId: access.user._id,
        data: {
          recordingId: String(recording._id),
          status: recording.status,
          storageProvider: recording.storageProvider,
        },
      }),
    });
    const recording = action.result;

    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_recording.start',
      entityType: 'meeting_recording',
      entityId: String(recording._id),
      changedFields: ['status', 'storageProvider', 'mimeType'],
    });

    return res.status(201).json({ success: true, data: recording });
  } catch (error) {
    return sendError(res, error, 'Impossible de démarrer l’enregistrement.');
  }
});

router.post('/:meetingId/recordings/upload-url', async (req, res) => {
  try {
    const resolved = await resolveMeeting(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;

    const result = await meetingRecordingService.createUploadUrl({
      companyId: session.companyId,
      meetingId: session._id,
      recordingId: req.body?.recordingId,
      fileName: req.body?.fileName,
      mimeType: req.body?.mimeType,
      size: req.body?.size,
      duration: req.body?.duration,
      expiresInSec: req.body?.expiresInSec,
      provider: req.body?.storageProvider,
      env: process.env,
      now: new Date(),
    });

    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_recording.upload_url',
      entityType: 'meeting_recording',
      entityId: String(result.recordingId),
      changedFields: ['status', 'storageProvider', 'mimeType', 'fileName'],
    });

    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer l’upload audio.');
  }
});

router.post('/:meetingId/recordings/:recordingId/complete', async (req, res) => {
  try {
    const resolved = await resolveMeeting(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    const now = new Date();

    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.recording.complete',
      work: async (txSession) => {
        const updated = await meetingRecordingService.completeRecordingUpload({
          companyId: session.companyId,
          meetingId: session._id,
          recordingId: req.params.recordingId,
          fileName: req.body?.fileName,
          mimeType: req.body?.mimeType,
          size: req.body?.size,
          duration: req.body?.duration,
          env: process.env,
          now,
          session: txSession,
        });

        await meetingJobService.enqueueMeetingJob({
          type: 'TRANSCRIPTION',
          companyId: session.companyId,
          meetingId: session._id,
          payload: {
            recordingId: String(updated._id),
            storageKey: updated.storageKey,
            storageProvider: updated.storageProvider,
            mimeType: updated.mimeType,
            durationSec: updated.duration,
            language: session.language || 'fr',
            userId: String(access.user._id),
          },
          jobKey: `transcription:${updated._id}`,
          maxAttempts: 3,
          now,
          session: txSession,
        });

        return updated;
      },
      event: (recording) => [
        buildOutboxEvent({
          eventType: 'meeting.recording.uploaded',
          aggregateType: 'meeting_recording',
          aggregateId: recording._id,
          companyId: session.companyId,
          meetingId: session._id,
          actorId: access.user._id,
          data: {
            recordingId: String(recording._id),
            status: recording.status,
            size: recording.size,
            duration: recording.duration,
          },
        }),
        buildOutboxEvent({
          eventType: 'meeting.recording.ready',
          aggregateType: 'meeting_recording',
          aggregateId: recording._id,
          companyId: session.companyId,
          meetingId: session._id,
          actorId: access.user._id,
          data: {
            recordingId: String(recording._id),
            storageProvider: recording.storageProvider,
            durationSec: recording.duration,
          },
        }),
      ],
    });
    const recording = action.result;

    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_recording.complete',
      entityType: 'meeting_recording',
      entityId: String(recording._id),
      changedFields: ['status', 'size', 'duration', 'mimeType'],
    });

    return res.json({ success: true, data: recording });
  } catch (error) {
    return sendError(res, error, 'Impossible de finaliser l’upload audio.');
  }
});

router.get('/:meetingId/recordings', async (req, res) => {
  try {
    const resolved = await resolveMeeting(req, res, 'meetings:read');
    if (!resolved) return;
    const { session, access } = resolved;
    const privacy = await authorizePrivacyAction(req, res, {
      session,
      access,
      action: 'recording.read',
      resourceType: 'meeting_recording',
      resourceId: String(session._id),
    });
    if (!privacy) return;
    const recordings = await meetingRecordingService.listRecordings({
      companyId: session.companyId,
      meetingId: session._id,
      limit: req.query?.limit,
    });
    return res.json({ success: true, data: recordings });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les enregistrements de la réunion.');
  }
});

router.delete('/:meetingId/recordings/:recordingId', async (req, res) => {
  try {
    const resolved = await resolveMeeting(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    const privacy = await authorizePrivacyAction(req, res, {
      session,
      access,
      action: 'delete',
      resourceType: 'meeting_recording',
      resourceId: String(req.params.recordingId),
      entityType: 'meeting_recording',
      entityId: String(req.params.recordingId),
    });
    if (!privacy) return;
    const now = new Date();

    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.recording.delete',
      work: async (txSession) => meetingRecordingService.deleteRecording({
        companyId: session.companyId,
        recordingId: req.params.recordingId,
        now,
        session: txSession,
      }),
    });
    const recording = action.result;

    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_recording.delete',
      entityType: 'meeting_recording',
      entityId: String(recording._id),
      changedFields: ['status'],
    });

    return res.json({
      success: true,
      data: { recordingId: String(recording._id), status: 'deleted', deletedAt: recording.deletedAt || now },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de supprimer l’enregistrement.');
  }
});

router.get('/customers/:customerId/brief', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'meetings:read');
    if (!access) return;

    const customerId = req.params.customerId;
    if (!isValidObjectId(customerId)) {
      return res.status(400).json({ error: 'Identifiant de client invalide.' });
    }

    const companyId = access.company._id;
    const customer = await Customer.findOne({ _id: String(customerId), companyId }).lean();
    if (!customer) {
      return res.status(404).json({ error: 'Client introuvable pour cette entreprise.' });
    }

    const [tasks, documents, sessions, invoices] = await Promise.all([
      BusinessTask.find({ companyId, status: { $in: ['todo', 'in_progress', 'blocked'] } })
        .sort({ dueAt: 1 }).limit(20).lean(),
      BusinessDocument.find({ companyId, archivedAt: null })
        .select('title category updatedAt').sort({ updatedAt: -1 }).limit(10).lean(),
      MeetingSession.find({ companyId, customerId: String(customerId), status: { $ne: 'cancelled' } })
        .sort({ createdAt: -1 }).limit(5).lean(),
      Invoice.find({ companyId, customerId: String(customerId), status: { $in: ['issued', 'partially_paid'] } })
        .sort({ dueAt: 1 }).limit(10).lean(),
    ]);

    const data = meetingAiService.buildBriefV1({
      customer,
      tasks,
      documents,
      sessions,
      invoices,
    });

    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer le brief de la réunion.');
  }
});

function emptyIntelligence(session) {
  return {
    companyId: session.companyId,
    meetingId: session._id,
    status: 'pending',
    language: session.language || 'fr',
    preprocessing: {},
    understanding: {},
    summaries: {},
    actions: [],
    decisions: [],
    risks: [],
    opportunities: [],
    followUps: {},
    crm: {},
    coach: {},
    insights: {},
    memoryIds: [],
    stages: {},
    eventsSent: [],
  };
}

async function loadIntelligenceForRoute(req, res, permission) {
  const resolved = await resolveSession(req, res, permission);
  if (!resolved) return null;
  const { session, access } = resolved;
  const intelligence = await MeetingIntelligence.findOne({
    companyId: session.companyId,
    meetingId: session._id,
  }).lean();
  return { session, access, intelligence };
}

function plain(value) {
  return typeof value?.toObject === 'function' ? value.toObject() : value;
}

router.get('/sessions/:sessionId/intelligence', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    return res.json({ success: true, data: result.intelligence || emptyIntelligence(result.session) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger l’intelligence de la réunion.');
  }
});

router.get('/sessions/:sessionId/summaries', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    const privacy = await authorizePrivacyAction(req, res, {
      session: result.session,
      access: result.access,
      action: 'summary.read',
      resourceType: 'meeting_intelligence',
      resourceId: String(result.session._id),
      entityType: 'meeting_intelligence',
      entityId: String(result.session._id),
    });
    if (!privacy) return;
    const data = result.intelligence || emptyIntelligence(result.session);
    const summaries = privacyEncryptionService.decryptSummaries(data.summaries || {}, { env: process.env });
    return res.json({
      success: true,
      data: {
        meetingId: String(result.session._id),
        status: data.status,
        language: data.language,
        understanding: data.understanding || {},
        summaries,
        confidence: data.confidence ?? null,
        provider: data.provider || '',
        model: data.model || '',
        privacyProfileKey: privacy.profileKey,
        generatedAt: data.generatedAt || null,
        completedAt: data.completedAt || null,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les résumés de la réunion.');
  }
});

router.get('/sessions/:sessionId/actions', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    const data = result.intelligence || emptyIntelligence(result.session);
    return res.json({
      success: true,
      data: { meetingId: String(result.session._id), status: data.status, actions: data.actions || [] },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les actions de la réunion.');
  }
});

router.get('/sessions/:sessionId/decisions', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    const data = result.intelligence || emptyIntelligence(result.session);
    return res.json({
      success: true,
      data: { meetingId: String(result.session._id), status: data.status, decisions: data.decisions || [] },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les décisions de la réunion.');
  }
});

router.get('/sessions/:sessionId/risks', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    const data = result.intelligence || emptyIntelligence(result.session);
    return res.json({
      success: true,
      data: { meetingId: String(result.session._id), status: data.status, risks: data.risks || [] },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les risques de la réunion.');
  }
});

router.get('/sessions/:sessionId/opportunities', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    const data = result.intelligence || emptyIntelligence(result.session);
    return res.json({
      success: true,
      data: { meetingId: String(result.session._id), status: data.status, opportunities: data.opportunities || [] },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les opportunités de la réunion.');
  }
});

router.get('/sessions/:sessionId/follow-ups', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    const data = result.intelligence || emptyIntelligence(result.session);
    return res.json({
      success: true,
      data: {
        meetingId: String(result.session._id),
        status: data.status,
        followUps: data.followUps || {},
        requiresValidation: true,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les suggestions de suivi.');
  }
});

router.get('/sessions/:sessionId/coach', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    const data = result.intelligence || emptyIntelligence(result.session);
    return res.json({
      success: true,
      data: {
        meetingId: String(result.session._id),
        status: data.status,
        coach: data.coach || {},
        certainty: 'suggestion',
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger le coach de la réunion.');
  }
});

router.get('/sessions/:sessionId/analytics', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    const data = result.intelligence || emptyIntelligence(result.session);
    return res.json({
      success: true,
      data: {
        meetingId: String(result.session._id),
        status: data.status,
        insights: data.insights || {},
        generatedAt: data.completedAt || data.generatedAt || null,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les analyses de la réunion.');
  }
});

router.get('/sessions/:sessionId/memory', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session } = resolved;
    const companyId = session.companyId;
    const scope = String(req.query?.scope || 'meeting').toLowerCase();
    const intelligence = await MeetingIntelligence.findOne({ companyId, meetingId: session._id }).lean();
    let filter;
    if (scope === 'customer' && session.customerId) {
      filter = { companyId, customerId: session.customerId, status: 'active' };
    } else {
      const memoryIds = (intelligence?.memoryIds || []).filter(isValidObjectId);
      filter = memoryIds.length
        ? { companyId, _id: { $in: memoryIds } }
        : { companyId, meetingId: session._id };
    }
    const entries = await MeetingMemory.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    const decrypted = entries.map((entry) => {
      try {
        const value = meetingMemoryService.decryptMeetingMemoryEntry(entry);
        return { ...plain(value), content: value.content };
      } catch (error) {
        return { ...entry, content: '', decryptionFailed: true, decryptionError: String(error?.code || 'DECRYPTION_FAILED') };
      }
    });
    return res.json({
      success: true,
      data: {
        meetingId: String(session._id),
        customerId: session.customerId || null,
        scope,
        status: intelligence?.status || 'pending',
        memory: decrypted,
        count: decrypted.length,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la mémoire de la réunion.');
  }
});

router.get('/sessions/:sessionId/timeline', async (req, res) => {
  try {
    const result = await loadIntelligenceForRoute(req, res, 'meetings:read');
    if (!result) return;
    const { session } = result;
    const data = result.intelligence || emptyIntelligence(session);
    const items = [];
    const stageEntries = Object.entries(data.stages || {});
    for (const [stage, info] of stageEntries) {
      items.push({
        id: `stage:${stage}`,
        type: 'stage',
        title: stage,
        description: info?.fallback ? 'Traitement déterministe (sans IA)' : 'Traitement IA',
        at: info?.at || data.generatedAt || session.createdAt,
        status: info?.status || 'completed',
        meta: { provider: info?.provider || null, model: info?.model || null },
      });
    }
    for (const action of data.actions || []) {
      items.push({
        id: `action:${action.actionId}`,
        type: 'action',
        title: action.task,
        description: `${action.owner || 'Responsable à définir'}${action.deadline ? ` — ${action.deadline}` : ''}`,
        at: action.dueAt || data.generatedAt || session.createdAt,
        status: action.status || 'todo',
        meta: { priority: action.priority, confidence: action.confidence },
      });
    }
    for (const decision of data.decisions || []) {
      items.push({
        id: `decision:${decision.decisionId}`,
        type: 'decision',
        title: decision.decision,
        description: (decision.participants || []).join(', '),
        at: decision.date || data.generatedAt || session.createdAt,
        status: 'decided',
        meta: { confidence: decision.confidence },
      });
    }
    for (const risk of data.risks || []) {
      items.push({
        id: `risk:${risk.riskId}`,
        type: 'risk',
        title: risk.description,
        description: risk.impact || '',
        at: data.generatedAt || session.createdAt,
        status: risk.severity || 'medium',
        meta: { category: risk.category, confidence: risk.confidence },
      });
    }
    for (const opportunity of data.opportunities || []) {
      items.push({
        id: `opportunity:${opportunity.opportunityId}`,
        type: 'opportunity',
        title: opportunity.description,
        description: opportunity.potentialValue || '',
        at: data.generatedAt || session.createdAt,
        status: 'open',
        meta: { type: opportunity.type, confidence: opportunity.confidence },
      });
    }
    if (data.followUps?.nextMeeting?.suggestedAt) {
      items.push({
        id: 'followup:next-meeting',
        type: 'next_meeting',
        title: data.followUps.nextMeeting.title || 'Prochaine réunion',
        description: 'Proposition à valider',
        at: data.followUps.nextMeeting.suggestedAt,
        status: 'draft',
        meta: { draft: true },
      });
    }
    if (data.crm?.appliedAt) {
      items.push({
        id: 'crm:applied',
        type: 'crm',
        title: 'Mise à jour CRM appliquée',
        description: `Client ${data.customerId || ''}`.trim(),
        at: data.crm.appliedAt,
        status: 'applied',
        meta: { autoApplied: Boolean(data.crm.autoApplied) },
      });
    }
    if (!items.length && session.createdAt) {
      items.push({
        id: 'meeting:created',
        type: 'meeting',
        title: session.title || 'Réunion',
        description: 'Réunion créée',
        at: session.createdAt,
        status: session.status || 'scheduled',
        meta: {},
      });
    }
    const order = String(req.query?.order || 'desc').toLowerCase() === 'asc' ? 1 : -1;
    items.sort((a, b) => {
      const diff = new Date(b.at).getTime() - new Date(a.at).getTime();
      return order === 1 ? -diff : diff;
    });
    return res.json({
      success: true,
      data: { meetingId: String(session._id), status: data.status, timeline: items.filter((item) => Number.isFinite(new Date(item.at).getTime())) },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la chronologie de la réunion.');
  }
});

router.post('/sessions/:sessionId/intelligence/run', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    const force = req.body?.force === true;
    const result = await intelligencePipelineService.enqueueIntelligencePipeline({
      companyId: session.companyId,
      meetingId: session._id,
      actorId: access.user._id,
      traceId: session.traceId || '',
      force,
    });
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_intelligence.run',
      entityType: 'meeting_intelligence',
      entityId: String(session._id),
      changedFields: ['status'],
    });
    return res.status(result.skipped ? 200 : 202).json({
      success: true,
      data: {
        meetingId: String(session._id),
        skipped: Boolean(result.skipped),
        reason: result.reason || null,
        jobId: result.job?._id ? String(result.job._id) : null,
        jobType: result.job?.type || null,
        enqueued: Boolean(result.enqueued),
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de lancer l’intelligence de la réunion.');
  }
});

router.post('/sessions/:sessionId/crm/apply', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    const intelligence = await MeetingIntelligence.findOne({
      companyId: session.companyId,
      meetingId: session._id,
    });
    if (!intelligence) {
      return res.status(404).json({ error: 'Aucune proposition CRM disponible pour cette réunion.', code: 'MEETING_CRM_PROPOSAL_MISSING' });
    }
    const proposal = intelligence.crm?.proposal || null;
    if (!proposal) {
      return res.status(400).json({ error: 'Aucune proposition CRM à appliquer.', code: 'MEETING_CRM_PROPOSAL_MISSING' });
    }
    if (req.body?.proposalId && String(req.body.proposalId) !== String(proposal.proposalId)) {
      return res.status(409).json({ error: 'La proposition CRM a changé. Rechargez la réunion.', code: 'MEETING_CRM_PROPOSAL_CONFLICT' });
    }
    if (intelligence.crm?.status === 'applied') {
      return res.json({
        success: true,
        data: { meetingId: String(session._id), alreadyApplied: true, crm: intelligence.crm },
      });
    }
    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.crm.apply',
      work: async (txSession) => meetingCRMService.applyCrmProposal({
        companyId: session.companyId,
        meetingId: session._id,
        proposal,
        actorId: access.user._id,
        autoApplied: false,
        session: txSession,
      }),
      event: (applied) => buildOutboxEvent({
        eventType: 'meeting.crm.updated',
        aggregateId: String(session._id),
        companyId: session.companyId,
        meetingId: session._id,
        actorId: access.user._id,
        data: {
          meetingId: String(session._id),
          status: 'applied',
          autoApplied: false,
          customerId: applied.customerId,
          tasksCreated: applied.tasksCreated,
          tasksExisting: applied.tasksExisting,
          tasksSkipped: applied.tasksSkipped,
        },
      }),
    });
    const applied = action.result;
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_crm.apply',
      entityType: 'meeting_intelligence',
      entityId: String(session._id),
      changedFields: ['crmStatus', 'customerId'],
    });
    return res.json({
      success: true,
      data: {
        meetingId: String(session._id),
        alreadyApplied: false,
        ...applied,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible d’appliquer les modifications CRM.');
  }
});

router.post('/sessions/:sessionId/crm/reject', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    const intelligence = await MeetingIntelligence.findOne({
      companyId: session.companyId,
      meetingId: session._id,
    });
    if (!intelligence || !intelligence.crm?.proposal) {
      return res.status(404).json({ error: 'Aucune proposition CRM disponible pour cette réunion.', code: 'MEETING_CRM_PROPOSAL_MISSING' });
    }
    if (intelligence.crm.status === 'applied') {
      return res.status(409).json({ error: 'Cette proposition CRM est déjà appliquée.', code: 'MEETING_CRM_ALREADY_APPLIED' });
    }
    await meetingTransactionService.executeMeetingAction({
      action: 'meeting.crm.reject',
      work: async (txSession) => {
        intelligence.crm.status = 'rejected';
        intelligence.crm.rejectedAt = new Date();
        intelligence.crm.rejectedBy = access.user._id;
        intelligence.markModified('crm');
        await saveDocument(intelligence, txSession);
        return intelligence;
      },
      event: buildOutboxEvent({
        eventType: 'meeting.crm.updated',
        aggregateId: String(session._id),
        companyId: session.companyId,
        meetingId: session._id,
        actorId: access.user._id,
        data: { meetingId: String(session._id), status: 'rejected', autoApplied: false },
      }),
    });
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_crm.reject',
      entityType: 'meeting_intelligence',
      entityId: String(session._id),
      changedFields: ['crmStatus'],
    });
    return res.json({ success: true, data: { meetingId: String(session._id), crmStatus: 'rejected' } });
  } catch (error) {
    return sendError(res, error, 'Impossible de refuser la proposition CRM.');
  }
});

// ---------------------------------------------------------------------------
// Phase M — Privacy & Compliance Layer
// ---------------------------------------------------------------------------

router.get('/privacy/profiles', async (req, res) => {
  try {
    return res.json({ success: true, data: privacyProfiles.describeProfiles() });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les profils de confidentialité.');
  }
});

router.get('/privacy/profile', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'meetings:read');
    if (!access) return;
    const policy = await privacyPolicyService.resolveCompanyPolicy({ companyId: access.company._id });
    return res.json({
      success: true,
      data: {
        policy,
        notice: privacyProfiles.NOTICE,
        complianceClaim: false,
        profiles: privacyProfiles.PROFILE_KEYS,
        aiPrivacyModes: privacyProfiles.AI_PRIVACY_MODES,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la politique de confidentialité.');
  }
});

router.patch('/privacy/profile', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId, 'meetings:privacy:manage');
    if (!access) return;
    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.privacy_policy.update',
      work: async () => privacyPolicyService.upsertCompanyPolicy({
        companyId: access.company._id,
        input: req.body || {},
        actorId: access.user._id,
        req,
      }),
      event: buildOutboxEvent({
        eventType: 'meeting.privacy.updated',
        aggregateType: 'privacy_profile',
        aggregateId: String(access.company._id),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { profileKey: req.body?.profileKey || null },
      }),
    });
    const policy = action.result;
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_privacy.policy_update',
      entityType: 'privacy_profile',
      entityId: String(policy.profileDocumentId || access.company._id),
      changedFields: Object.keys(req.body || {}).filter((key) => ['profileKey', 'aiMode', 'allowedAiProviders', 'customConfig', 'isActive'].includes(key)),
    });
    return res.json({ success: true, data: { policy, notice: privacyProfiles.NOTICE, complianceClaim: false } });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer la politique de confidentialité.');
  }
});

router.get('/privacy/compliance-report', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'meetings:privacy:manage');
    if (!access) return;
    const meetingId = req.query?.meetingId ? String(req.query.meetingId) : null;
    const report = await complianceReportService.generateComplianceReport({
      companyId: access.company._id,
      meetingId,
      from: req.query?.from || null,
      to: req.query?.to || null,
      actorId: access.user._id,
      req,
      models: privacyPolicyService.isDbConnected() ? null : { PrivacyEvent: require('../models/PrivacyEvent') },
      audit: privacyPolicyService.isDbConnected(),
    });
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'meeting_privacy.report',
      entityType: 'privacy_profile',
      entityId: String(access.company._id),
      changedFields: ['privacyProfileKey'],
    });
    return res.json({ success: true, data: report });
  } catch (error) {
    return sendError(res, error, 'Impossible de générer le rapport de conformité.');
  }
});

router.get('/sessions/:sessionId/privacy', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session } = resolved;
    const policy = await privacyPolicyService.resolveMeetingPolicy({
      companyId: session.companyId,
      meetingId: session._id,
      session,
    });
    return res.json({
      success: true,
      data: {
        meetingId: String(session._id),
        policy,
        notice: privacyProfiles.NOTICE,
        complianceClaim: false,
        hasMeetingOverride: policy.hasMeetingOverride,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la confidentialité de la réunion.');
  }
});

router.patch('/sessions/:sessionId/privacy', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:privacy:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    if (req.body?.reset === true) {
      const action = await meetingTransactionService.executeMeetingAction({
        action: 'meeting.privacy_policy.reset',
        work: async () => privacyPolicyService.deleteMeetingPolicy({
          companyId: session.companyId,
          meetingId: session._id,
          actorId: access.user._id,
          req,
        }),
        event: buildOutboxEvent({
          eventType: 'meeting.privacy.updated',
          aggregateId: session._id,
          companyId: session.companyId,
          meetingId: session._id,
          actorId: access.user._id,
          data: { reset: true },
        }),
      });
      await logAuditEvent(req, {
        companyId: session.companyId,
        actorId: access.user._id,
        action: 'meeting_privacy.policy_update',
        entityType: 'meeting_session',
        entityId: String(session._id),
        changedFields: ['privacyProfileKey', 'aiPrivacyMode'],
      });
      return res.json({ success: true, data: { policy: action.result, notice: privacyProfiles.NOTICE, reset: true } });
    }
    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.privacy_policy.update',
      work: async () => privacyPolicyService.upsertMeetingPolicy({
        companyId: session.companyId,
        meetingId: session._id,
        input: req.body || {},
        actorId: access.user._id,
        req,
      }),
      event: buildOutboxEvent({
        eventType: 'meeting.privacy.updated',
        aggregateId: session._id,
        companyId: session.companyId,
        meetingId: session._id,
        actorId: access.user._id,
        data: { profileKey: req.body?.profileKey || null, aiMode: req.body?.aiMode || null },
      }),
    });
    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_privacy.policy_update',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: Object.keys(req.body || {}).filter((key) => ['profileKey', 'aiMode', 'allowedAiProviders', 'customConfig', 'isActive'].includes(key)),
    });
    return res.json({
      success: true,
      data: {
        meetingId: String(session._id),
        policy: action.result?.policy || action.result,
        override: action.result?.document || null,
        notice: privacyProfiles.NOTICE,
        complianceClaim: false,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer la confidentialité de la réunion.');
  }
});

router.delete('/sessions/:sessionId/privacy', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:privacy:manage');
    if (!resolved) return;
    const { session, access } = resolved;
    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.privacy_policy.reset',
      work: async () => privacyPolicyService.deleteMeetingPolicy({
        companyId: session.companyId,
        meetingId: session._id,
        actorId: access.user._id,
        req,
      }),
      event: buildOutboxEvent({
        eventType: 'meeting.privacy.updated',
        aggregateId: session._id,
        companyId: session.companyId,
        meetingId: session._id,
        actorId: access.user._id,
        data: { reset: true },
      }),
    });
    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_privacy.policy_update',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['privacyProfileKey', 'aiPrivacyMode'],
    });
    return res.json({ success: true, data: { policy: action.result, notice: privacyProfiles.NOTICE, reset: true } });
  } catch (error) {
    return sendError(res, error, 'Impossible de réinitialiser la confidentialité de la réunion.');
  }
});

router.post('/sessions/:sessionId/privacy/verify', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session, access } = resolved;
    const action = String(req.body?.action || 'audio').trim().toLowerCase();
    const provider = req.body?.provider || req.body?.aiProvider || '';
    const result = await privacyConsentService.verifyProcessing({
      companyId: session.companyId,
      meetingId: session._id,
      action,
      provider,
      session,
      req,
      actorId: access.user._id,
      models: { MeetingConsent, MeetingParticipant },
      resourceType: 'meeting_session',
      resourceId: String(session._id),
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Traitement bloqué par la politique de confidentialité.');
  }
});

router.post('/sessions/:sessionId/privacy/scan', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session, access } = resolved;
    const privacy = await authorizePrivacyAction(req, res, {
      session,
      access,
      action: 'transcript.read',
      resourceType: 'meeting_transcript',
      resourceId: String(session._id),
    });
    if (!privacy) return;
    let text = typeof req.body?.text === 'string' ? req.body.text : '';
    if (!text) {
      const transcript = await MeetingTranscript.findOne({ companyId: session.companyId, meetingId: session._id }).lean();
      if (!transcript) {
        return res.status(404).json({ error: 'Aucune transcription disponible pour cette réunion.', code: 'MEETING_TRANSCRIPT_NOT_FOUND' });
      }
      const segments = privacyEncryptionService.decryptSegments(transcript.segments || [], { env: process.env });
      text = segments.map((segment) => segment.text || '').join(' ');
    }
    const result = sensitiveDataService.detectSensitiveData(text, {
      customCategories: privacy.policy.customCategories || {},
      handling: privacy.policy.masking?.handling || {},
      handlingMode: privacy.policy.masking?.mode || 'report',
      knownNames: Array.isArray(req.body?.knownNames) ? req.body.knownNames : [],
    });
    await recordPrivacyEvent({
      companyId: session.companyId,
      meetingId: session._id,
      actorId: access.user._id,
      req,
      eventType: PRIVACY_EVENT_TYPES.SENSITIVE_SCAN,
      action: 'meeting.privacy.scan',
      resourceType: 'meeting_transcript',
      resourceId: String(session._id),
      entityType: 'meeting_transcript',
      entityId: String(session._id),
      outcome: 'recorded',
      profileKey: privacy.profileKey,
      aiMode: privacy.aiMode,
      message: 'Analyse de données sensibles réalisée.',
      metadata: { total: result.total, riskLevel: result.riskLevel, categories: Object.keys(result.categories || {}) },
      skipAuditLog: true,
    });
    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_privacy.sensitive_scan',
      entityType: 'meeting_transcript',
      entityId: String(session._id),
      changedFields: ['profileKey', 'reasonCode'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible d’analyser les données sensibles.');
  }
});

router.post('/sessions/:sessionId/privacy/redact-preview', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session, access } = resolved;
    const privacy = await authorizePrivacyAction(req, res, {
      session,
      access,
      action: 'summary.read',
      resourceType: 'meeting_intelligence',
      resourceId: String(session._id),
    });
    if (!privacy) return;
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    if (!text) return res.status(400).json({ error: 'Le texte à masquer est obligatoire.', code: 'PRIVACY_REDACTION_TEXT_REQUIRED' });
    const requestedMode = String(req.body?.mode || '').trim().toLowerCase();
    const mode = ['mask', 'tokenize'].includes(requestedMode)
      ? requestedMode
      : (privacy.policy.masking.mode === 'tokenize' ? 'tokenize' : 'mask');
    const result = dataRedactionService.redactText(text, {
      ...privacy.policy.masking,
      enabled: true,
      mode,
      categories: Array.isArray(req.body?.categories) ? req.body.categories : privacy.policy.masking.categories,
      handling: { ...(privacy.policy.masking.handling || {}), ...(req.body?.handling && typeof req.body.handling === 'object' ? req.body.handling : {}) },
      customCategories: privacy.policy.customCategories || {},
      knownNames: Array.isArray(req.body?.knownNames) ? req.body.knownNames : [],
    });
    await recordPrivacyEvent({
      companyId: session.companyId,
      meetingId: session._id,
      actorId: access.user._id,
      req,
      eventType: PRIVACY_EVENT_TYPES.REDACTION_APPLIED,
      action: 'meeting.privacy.redact_preview',
      resourceType: 'meeting_intelligence',
      resourceId: String(session._id),
      entityType: 'meeting_intelligence',
      entityId: String(session._id),
      outcome: 'recorded',
      profileKey: privacy.profileKey,
      aiMode: privacy.aiMode,
      message: 'Aperçu de masquage généré.',
      metadata: { count: result.count, mode: result.mode },
      skipAuditLog: true,
    });
    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_privacy.redaction',
      entityType: 'meeting_intelligence',
      entityId: String(session._id),
      changedFields: ['profileKey', 'reasonCode'],
    });
    return res.json({
      success: true,
      data: {
        redactedText: result.redactedText,
        count: result.count,
        entities: result.entities,
        tokens: result.tokens,
        report: sensitiveDataService.summarizeSensitiveData(result.report),
        mode: result.mode,
        profileKey: privacy.profileKey,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de masquer le texte.');
  }
});

router.get('/sessions/:sessionId/transcript', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session, access } = resolved;
    const privacy = await authorizePrivacyAction(req, res, {
      session,
      access,
      action: 'transcript.read',
      resourceType: 'meeting_transcript',
      resourceId: String(session._id),
    });
    if (!privacy) return;
    const transcript = await MeetingTranscript.findOne({ companyId: session.companyId, meetingId: session._id }).lean();
    if (!transcript) {
      return res.status(404).json({ error: 'Transcription introuvable pour cette réunion.', code: 'MEETING_TRANSCRIPT_NOT_FOUND' });
    }
    const segments = privacyEncryptionService.decryptSegments(transcript.segments || [], { env: process.env });
    const text = segments.map((segment) => segment.text || '').join(' ').trim();
    return res.json({
      success: true,
      data: {
        meetingId: String(session._id),
        transcriptId: transcript._id ? String(transcript._id) : null,
        status: transcript.status || 'pending',
        language: transcript.language || session.language || 'fr',
        segments,
        text,
        encrypted: transcript.metadata?.encrypted === true || (transcript.segments || []).some((segment) => segment.encrypted === true),
        privacyProfileKey: privacy.profileKey,
        profileKey: privacy.profileKey,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la transcription.');
  }
});

router.post('/sessions/:sessionId/export', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session, access } = resolved;
    const privacy = await authorizePrivacyAction(req, res, {
      session,
      access,
      action: 'export',
      resourceType: 'meeting_export',
      resourceId: String(session._id),
    });
    if (!privacy) return;
    const [transcript, intelligence, memoryEntries] = await Promise.all([
      MeetingTranscript.findOne({ companyId: session.companyId, meetingId: session._id }).lean(),
      MeetingIntelligence.findOne({ companyId: session.companyId, meetingId: session._id }).lean(),
      MeetingMemory.find({ companyId: session.companyId, meetingId: session._id }).limit(500).lean(),
    ]);
    const segments = privacyEncryptionService.decryptSegments(transcript?.segments || [], { env: process.env });
    const summaries = privacyEncryptionService.decryptSummaries(intelligence?.summaries || {}, { env: process.env });
    const memory = (Array.isArray(memoryEntries) ? memoryEntries : []).map((entry) => {
      try {
        return meetingMemoryService.decryptMeetingMemoryEntry(entry, { env: process.env });
      } catch (_) {
        return { ...entry, content: '', decryptionFailed: true };
      }
    });
    const mappedPolicy = privacyEncryptionService.isEncryptionRequired(privacy.policy);
    const maskingEnabled = privacy.policy.masking?.enabled === true && ['mask', 'tokenize'].includes(privacy.policy.masking.mode);
    let payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: String(access.user._id),
      meeting: {
        id: String(session._id),
        title: session.title || '',
        status: session.status || '',
        language: session.language || 'fr',
        startedAt: session.startedAt || null,
        endedAt: session.endedAt || null,
        retentionDays: session.retentionDays ?? null,
        recordingRetentionDays: session.recordingRetentionDays ?? null,
      },
      transcript: { status: transcript?.status || 'missing', segments },
      summaries,
      memory,
      privacy: {
        profileKey: privacy.policy.profileKey,
        aiMode: privacy.policy.aiMode,
        encryptionRequired: mappedPolicy,
        redacted: false,
        notice: privacyProfiles.NOTICE,
        complianceClaim: false,
      },
    };
    if (maskingEnabled && req.body?.includeOriginal !== true) {
      payload = dataRedactionService.redactValue(payload, {
        ...privacy.policy.masking,
        enabled: true,
        mode: privacy.policy.masking.mode === 'tokenize' ? 'tokenize' : 'mask',
        customCategories: privacy.policy.customCategories || {},
        knownNames: Array.isArray(req.body?.knownNames) ? req.body.knownNames : [],
      });
      payload.privacy.redacted = true;
    }
    await recordPrivacyEvent({
      companyId: session.companyId,
      meetingId: session._id,
      actorId: access.user._id,
      req,
      eventType: PRIVACY_EVENT_TYPES.DATA_EXPORTED,
      action: 'meeting.privacy.export',
      resourceType: 'meeting_export',
      resourceId: String(session._id),
      entityType: 'meeting_session',
      entityId: String(session._id),
      outcome: 'allowed',
      profileKey: privacy.policy.profileKey,
      aiMode: privacy.policy.aiMode,
      message: 'Export contrôlé des données de réunion.',
      metadata: { redacted: payload.privacy.redacted, segmentCount: segments.length, memoryCount: memory.length },
      skipAuditLog: true,
    });
    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_privacy.export',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['privacyProfileKey', 'exportFormat'],
    });
    return res.json({ success: true, data: payload });
  } catch (error) {
    return sendError(res, error, 'Impossible d’exporter les données de la réunion.');
  }
});

router.delete('/sessions/:sessionId/data', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session, access } = resolved;
    const privacy = await authorizePrivacyAction(req, res, {
      session,
      access,
      action: 'delete',
      resourceType: 'meeting_session',
      resourceId: String(session._id),
    });
    if (!privacy) return;
    if (session.status === 'deleted') {
      return res.status(409).json({ error: 'Les données de cette réunion sont déjà supprimées.', code: 'SESSION_STATE_CONFLICT' });
    }
    const now = new Date();
    await meetingTransactionService.executeMeetingAction({
      action: 'meeting.privacy.delete',
      work: async (txSession) => {
        session.previousStatus = session.status || 'completed';
        session.status = 'deleted';
        session.deletedAt = now;
        session.deletedBy = access.user._id;
        await saveDocument(session, txSession);
        return session;
      },
      event: buildOutboxEvent({
        eventType: 'meeting.deleted',
        aggregateId: session._id,
        companyId: session.companyId,
        meetingId: session._id,
        actorId: access.user._id,
        data: { status: 'deleted', deletedAt: now },
      }),
    });
    await recordPrivacyEvent({
      companyId: session.companyId,
      meetingId: session._id,
      actorId: access.user._id,
      req,
      eventType: PRIVACY_EVENT_TYPES.DATA_DELETED,
      action: 'meeting.privacy.delete',
      resourceType: 'meeting_session',
      resourceId: String(session._id),
      entityType: 'meeting_session',
      entityId: String(session._id),
      outcome: 'allowed',
      profileKey: privacy.profileKey,
      aiMode: privacy.aiMode,
      message: 'Données de réunion supprimées (suppression réversible).',
      metadata: { previousStatus: session.previousStatus },
      skipAuditLog: true,
    });
    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_privacy.delete',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['status'],
    });
    return res.json({
      success: true,
      data: { meetingId: String(session._id), status: 'deleted', deletedAt: now, previousStatus: session.previousStatus },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de supprimer les données de la réunion.');
  }
});

router.post('/sessions/:sessionId/restore', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session, access } = resolved;
    const privacy = await authorizePrivacyAction(req, res, {
      session,
      access,
      action: 'restore',
      resourceType: 'meeting_session',
      resourceId: String(session._id),
    });
    if (!privacy) return;
    if (session.status !== 'deleted') {
      return res.status(409).json({ error: 'Cette réunion n’est pas supprimée et ne peut pas être restaurée.', code: 'SESSION_STATE_CONFLICT' });
    }
    const previousStatus = session.previousStatus && session.previousStatus !== 'deleted' ? session.previousStatus : 'completed';
    await meetingTransactionService.executeMeetingAction({
      action: 'meeting.privacy.restore',
      work: async (txSession) => {
        session.status = previousStatus;
        session.deletedAt = null;
        session.deletedBy = null;
        session.previousStatus = '';
        await saveDocument(session, txSession);
        return session;
      },
      event: buildOutboxEvent({
        eventType: 'meeting.restored',
        aggregateId: session._id,
        companyId: session.companyId,
        meetingId: session._id,
        actorId: access.user._id,
        data: { status: previousStatus },
      }),
    });
    await recordPrivacyEvent({
      companyId: session.companyId,
      meetingId: session._id,
      actorId: access.user._id,
      req,
      eventType: PRIVACY_EVENT_TYPES.DATA_RESTORED,
      action: 'meeting.privacy.restore',
      resourceType: 'meeting_session',
      resourceId: String(session._id),
      entityType: 'meeting_session',
      entityId: String(session._id),
      outcome: 'allowed',
      profileKey: privacy.profileKey,
      aiMode: privacy.aiMode,
      message: 'Données de réunion restaurées.',
      metadata: { restoredStatus: previousStatus },
      skipAuditLog: true,
    });
    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_privacy.restore',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['status'],
    });
    return res.json({ success: true, data: { meetingId: String(session._id), status: previousStatus, restored: true } });
  } catch (error) {
    return sendError(res, error, 'Impossible de restaurer les données de la réunion.');
  }
});

router.post('/sessions/:sessionId/anonymize', async (req, res) => {
  try {
    const resolved = await resolveSession(req, res, 'meetings:read');
    if (!resolved) return;
    const { session, access } = resolved;
    const privacy = await authorizePrivacyAction(req, res, {
      session,
      access,
      action: 'anonymize',
      resourceType: 'meeting_session',
      resourceId: String(session._id),
    });
    if (!privacy) return;
    const now = new Date();
    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.privacy.anonymize',
      work: async (txSession) => {
        const txOptions = txSession ? { session: txSession } : undefined;
        session.title = 'Réunion anonymisée';
        session.objectives = '';
        await saveDocument(session, txSession);
        const transcriptResult = await MeetingTranscript.updateMany(
          { companyId: session.companyId, meetingId: session._id },
          { $set: { segments: [], metadata: { anonymized: true, anonymizedAt: now.toISOString() } } },
          txOptions
        );
        const memoryResult = await MeetingMemory.updateMany(
          { companyId: session.companyId, meetingId: session._id },
          { $set: { content: 'Contenu anonymisé', title: '', tags: [], encrypted: false, status: 'archived' } },
          txOptions
        );
        const intelligenceResult = await MeetingIntelligence.updateOne(
          { companyId: session.companyId, meetingId: session._id },
          { $set: { summaries: {}, preprocessing: {}, understanding: {}, actions: [], decisions: [], risks: [], opportunities: [], privacy: { anonymized: true, anonymizedAt: now.toISOString() } } },
          txOptions
        );
        return {
          transcriptModified: Number(transcriptResult?.modifiedCount) || 0,
          memoryModified: Number(memoryResult?.modifiedCount) || 0,
          intelligenceModified: Number(intelligenceResult?.modifiedCount) || 0,
        };
      },
      event: buildOutboxEvent({
        eventType: 'meeting.anonymized',
        aggregateId: session._id,
        companyId: session.companyId,
        meetingId: session._id,
        actorId: access.user._id,
        data: { anonymizedAt: now },
      }),
    });
    await recordPrivacyEvent({
      companyId: session.companyId,
      meetingId: session._id,
      actorId: access.user._id,
      req,
      eventType: PRIVACY_EVENT_TYPES.DATA_ANONYMIZED,
      action: 'meeting.privacy.anonymize',
      resourceType: 'meeting_session',
      resourceId: String(session._id),
      entityType: 'meeting_session',
      entityId: String(session._id),
      outcome: 'allowed',
      profileKey: privacy.profileKey,
      aiMode: privacy.aiMode,
      message: 'Données de réunion anonymisées.',
      metadata: action.result || {},
      skipAuditLog: true,
    });
    await logAuditEvent(req, {
      companyId: session.companyId,
      actorId: access.user._id,
      action: 'meeting_privacy.anonymize',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['title', 'objectives'],
    });
    return res.json({
      success: true,
      data: { meetingId: String(session._id), anonymized: true, anonymizedAt: now, ...(action.result || {}) },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible d’anonymiser les données de la réunion.');
  }
});

module.exports = router;
