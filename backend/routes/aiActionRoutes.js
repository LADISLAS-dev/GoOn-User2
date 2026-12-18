const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { logAuditEvent } = require('../services/auditLogService');
const meetingTransactionService = require('../services/meetingTransactionService');
const meetingFeatureFlagService = require('../services/meetingFeatureFlagService');
const privacyPolicyService = require('../services/privacy/privacyPolicyService');
const privacyAccessService = require('../services/privacy/privacyAccessService');
const actionPlannerService = require('../services/aiAction/actionPlannerService');
const actionApprovalService = require('../services/aiAction/actionApprovalService');
const actionExecutionService = require('../services/aiAction/actionExecutionService');
const actionHistoryService = require('../services/aiAction/actionHistoryService');
const actionRollbackService = require('../services/aiAction/actionRollbackService');
const aiWorkflowEngine = require('../services/aiAction/aiWorkflowEngine');
const emailAssistantService = require('../services/emailAssistantService');
const communicationAssistantService = require('../services/communicationAssistantService');
const calendarAssistantService = require('../services/calendarAssistantService');
const crmAssistantService = require('../services/crmAssistantService');
const documentAssistantService = require('../services/documentAssistantService');
const MeetingSession = require('../models/MeetingSession');
const MeetingIntelligence = require('../models/MeetingIntelligence');
const Customer = require('../models/Customer');
const Appointment = require('../models/Appointment');
const { parseTimezoneOffsetMinutes } = require('../services/aiExperience/routeHelpers');

const router = express.Router();
router.use(authMiddleware);

const FAILURE_MESSAGES = {
  actions: 'Impossible de traiter l’action IA.',
  approval: 'Impossible de traiter la validation de l’action IA.',
  execution: 'Impossible d’exécuter l’action IA.',
  rollback: 'Impossible d’annuler l’action IA.',
  workflows: 'Impossible de traiter le workflow IA.',
  communication: 'Impossible de traiter la communication IA.',
  calendar: 'Impossible de traiter le calendrier IA.',
  crm: 'Impossible de traiter le CRM IA.',
  documents: 'Impossible de générer le document IA.',
};

function sendError(res, error, fallback = 'Erreur interne.') {
  const status = Number(error?.status) || 500;
  const payload = { error: status < 500 ? error.message : fallback };
  if (error?.code) payload.code = error.code;
  return res.status(status).json(payload);
}

function isValidObjectId(value) {
  return mongoose.Types.ObjectId.isValid(String(value || ''));
}

function idempotencyKeyFrom(req) {
  const value = req.get?.('idempotency-key') || req.headers?.['idempotency-key'] || req.body?.idempotencyKey || '';
  return String(value || '').trim().slice(0, 180);
}

function buildOutboxEvent({ eventType, aggregateId, aggregateType = 'ai_agent_action', companyId = null, actorId = null, data = {} }) {
  return {
    eventType,
    aggregateType,
    aggregateId: String(aggregateId),
    payload: {
      companyId: companyId ? String(companyId) : null,
      actorId: actorId ? String(actorId) : null,
      data: data && typeof data === 'object' ? data : {},
    },
  };
}

async function logAudit(req, access, { action, entityType, entityId, changedFields = [], reason = '' }) {
  await logAuditEvent(req, {
    companyId: access.company._id,
    actorId: access.user._id,
    action,
    entityType,
    entityId: String(entityId || access.company._id).slice(0, 80),
    changedFields,
    ...(reason ? { reason: String(reason).slice(0, 500) } : {}),
  });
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
  if (access?.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  return access;
}

async function assertFeature(access, res, featureKey) {
  let features;
  try {
    features = await meetingFeatureFlagService.resolveMeetingFeatures({
      companyId: access.company._id,
      userId: access.user._id,
    });
  } catch (_) {
    res.status(503).json({ error: 'Les fonctionnalités IA sont temporairement indisponibles.', code: 'FEATURE_FLAGS_UNAVAILABLE' });
    return false;
  }
  const flag = features?.[featureKey];
  if (flag && flag.enabled === false) {
    res.status(403).json({
      error: 'Cette fonctionnalité IA est désactivée pour votre entreprise ou votre compte.',
      code: 'FEATURE_DISABLED',
      feature: featureKey,
    });
    return false;
  }
  return true;
}

async function resolvePolicy(companyId) {
  return privacyPolicyService.resolveRuntimePolicy({ companyId });
}

async function authorizePrivacy(req, res, access, { action = 'summary.read', resourceType = 'ai_action', resourceId = '', entityType = 'ai_agent_action', entityId = '', policy = null } = {}) {
  try {
    return await privacyAccessService.authorizePrivacyAccess({
      action,
      companyId: access.company._id,
      access,
      req,
      policy: policy || undefined,
      resourceType,
      resourceId: resourceId || String(access.company._id),
      entityType,
      entityId: entityId || String(access.company._id),
      audit: true,
    });
  } catch (error) {
    sendError(res, error, 'Accès refusé par la politique de confidentialité.');
    return null;
  }
}

async function prepareContext(req, res, { companyId, permission, feature, resourceType = 'ai_action', entityType = 'ai_agent_action', entityId = '', resourceId = '' }) {
  const access = await resolveAccess(req, res, companyId, permission);
  if (!access) return null;
  if (feature && !await assertFeature(access, res, feature)) return null;
  const policy = await resolvePolicy(access.company._id);
  if (!await authorizePrivacy(req, res, access, { resourceType, entityType, entityId: entityId || access.company._id, resourceId: resourceId || access.company._id, policy })) return null;
  return { access, policy };
}

// ---------------------------------------------------------------------------
// Action planning
// ---------------------------------------------------------------------------

router.post('/actions/plan', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:actions:plan',
      feature: 'aiActionCenter',
    });
    if (!context) return;
    const { access } = context;
    const body = req.body || {};
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.action.plan',
      work: async (txSession) => actionPlannerService.planActions({
        companyId: access.company._id,
        userId: access.user._id,
        source: body.source || 'manual',
        sourceId: body.sourceId || body.meetingId || '',
        suggestions: body.suggestions || [],
        actionType: body.actionType,
        payload: body.payload,
        title: body.title,
        summary: body.summary,
        confidence: body.confidence,
        customerId: body.customerId,
        meetingId: body.meetingId,
        workflowId: body.workflowId,
        scheduledAt: body.scheduledAt,
        idempotencyKey: idempotencyKeyFrom(req),
        session: txSession,
      }),
      event: (result) => (result?.actions || [])
        .filter((action) => action.reused !== true)
        .map((action) => buildOutboxEvent({
          eventType: 'ai.action.planned',
          aggregateId: String(action._id || `${access.company._id}:${action.actionType}`),
          companyId: access.company._id,
          actorId: access.user._id,
          data: { action: 'ai.action.plan', actionType: action.actionType, approvalRequired: action.approvalRequired !== false, source: action.source },
        })),
    });
    await logAudit(req, access, {
      action: 'ai_action.plan',
      entityType: 'ai_agent_action',
      entityId: String(executed.result?.actions?.[0]?._id || access.company._id),
      changedFields: ['actionType', 'status', 'approvalStatus'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.actions);
  }
});

router.post('/meetings/:meetingId/actions/plan', async (req, res) => {
  try {
    const meetingId = req.params.meetingId;
    if (!isValidObjectId(meetingId)) return res.status(400).json({ error: 'Identifiant de réunion invalide.' });
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:actions:plan',
      feature: 'aiActionCenter',
      resourceType: 'meeting_session',
      entityType: 'meeting_session',
      entityId: meetingId,
      resourceId: meetingId,
    });
    if (!context) return;
    const { access } = context;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.action.plan_meeting',
      work: async (txSession) => actionPlannerService.planMeetingActions({
        companyId: access.company._id,
        userId: access.user._id,
        meetingId,
        includeSms: req.body?.includeSms === true,
        maxTasks: req.body?.maxTasks,
        idempotencyKey: idempotencyKeyFrom(req),
        session: txSession,
      }),
      event: (result) => (result?.actions || [])
        .filter((action) => action.reused !== true)
        .map((action) => buildOutboxEvent({
          eventType: 'ai.action.planned',
          aggregateId: String(action._id || `${access.company._id}:${meetingId}`),
          companyId: access.company._id,
          actorId: access.user._id,
          data: { action: 'ai.action.plan_meeting', actionType: action.actionType, meetingId, approvalRequired: true },
        })),
    });
    await logAudit(req, access, {
      action: 'ai_action.plan',
      entityType: 'ai_agent_action',
      entityId: String(executed.result?.actions?.[0]?._id || meetingId),
      changedFields: ['actionType', 'status', 'approvalStatus'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.actions);
  }
});

// ---------------------------------------------------------------------------
// Approval center, pending actions, history, analytics
// ---------------------------------------------------------------------------

router.get('/approval-center', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:actions:read',
      feature: 'aiActionCenter',
    });
    if (!context) return;
    const { access } = context;
    const pending = await actionHistoryService.listPendingActions({
      companyId: access.company._id,
      userId: access.user._id,
      limit: req.query.limit,
    });
    await logAudit(req, access, {
      action: 'ai_action.read',
      entityType: 'ai_agent_action',
      entityId: String(access.user._id),
      changedFields: ['status'],
    });
    return res.json({
      success: true,
      data: {
        pending,
        count: pending.length,
        title: 'GoOn recommande :',
        notice: 'Chaque action reste sous votre contrôle : approuver, modifier, refuser ou reporter. Aucun envoi externe sans validation.',
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.actions);
  }
});

router.get('/actions/pending', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:actions:read',
      feature: 'aiActionCenter',
    });
    if (!context) return;
    const { access } = context;
    const pending = await actionHistoryService.listPendingActions({
      companyId: access.company._id,
      userId: req.query.all === 'true' ? null : access.user._id,
      limit: req.query.limit,
    });
    return res.json({ success: true, data: { pending, count: pending.length } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.actions);
  }
});

router.get('/actions/history', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:actions:read',
      feature: 'aiActionCenter',
    });
    if (!context) return;
    const { access } = context;
    const history = await actionHistoryService.getActionHistory({
      companyId: access.company._id,
      userId: req.query.all === 'true' ? null : access.user._id,
      status: req.query.status,
      actionType: req.query.actionType,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    await logAudit(req, access, {
      action: 'ai_action.read',
      entityType: 'ai_agent_action',
      entityId: String(access.user._id),
      changedFields: ['status', 'actionType'],
    });
    return res.json({ success: true, data: history });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.actions);
  }
});

router.get('/actions/analytics', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:actions:read',
      feature: 'aiActionAnalytics',
    });
    if (!context) return;
    const { access } = context;
    const analytics = await actionHistoryService.getActionAnalytics({
      companyId: access.company._id,
      userId: req.query.all === 'true' ? null : access.user._id,
      periodDays: req.query.periodDays,
    });
    await meetingTransactionService.executeMeetingAction({
      action: 'ai.action.analytics',
      work: async () => ({ ok: true }),
      event: buildOutboxEvent({
        eventType: 'ai.analytics.viewed',
        aggregateId: access.company._id,
        aggregateType: 'business_company',
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.action.analytics', scope: 'actions', periodDays: analytics.periodDays },
      }),
    });
    await logAudit(req, access, {
      action: 'ai_action.analytics',
      entityType: 'ai_agent_action',
      entityId: String(access.company._id),
      changedFields: ['timeSavedMinutes', 'status'],
    });
    return res.json({ success: true, data: analytics });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.actions);
  }
});

router.get('/actions/:actionId', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:actions:read',
      feature: 'aiActionCenter',
      entityId: req.params.actionId,
      resourceId: req.params.actionId,
    });
    if (!context) return;
    const { access } = context;
    const timeline = await actionHistoryService.getActionTimeline({
      companyId: access.company._id,
      actionId: req.params.actionId,
    });
    return res.json({ success: true, data: timeline });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.actions);
  }
});

// ---------------------------------------------------------------------------
// Approval actions
// ---------------------------------------------------------------------------

async function runActionDecision(req, res, { permission = 'ai:actions:approve', auditAction, eventType, work, changedFields = ['status'] }) {
  const context = await prepareContext(req, res, {
    companyId: req.body?.companyId || req.query.companyId,
    permission,
    feature: 'aiActionCenter',
    entityId: req.params.actionId,
    resourceId: req.params.actionId,
  });
  if (!context) return;
  const { access } = context;
  const executed = await meetingTransactionService.executeMeetingAction({
    action: auditAction,
    work: async (txSession) => work({ access, txSession }),
    event: (result) => (result?.reused ? null : buildOutboxEvent({
      eventType,
      aggregateId: String(result?._id || req.params.actionId),
      companyId: access.company._id,
      actorId: access.user._id,
      data: {
        action: auditAction,
        actionType: result?.actionType || null,
        status: result?.status || null,
        externalSendPerformed: false,
      },
    })),
  });
  await logAudit(req, access, {
    action: auditAction,
    entityType: 'ai_agent_action',
    entityId: String(executed.result?._id || req.params.actionId),
    changedFields,
  });
  return res.json({ success: true, data: executed.result });
}

router.post('/actions/:actionId/approve', async (req, res) => {
  try {
    return await runActionDecision(req, res, {
      auditAction: 'ai_action.approve',
      eventType: 'ai.action.approved',
      changedFields: ['status', 'approvedBy'],
      work: ({ access, txSession }) => actionApprovalService.approveAction({
        companyId: access.company._id,
        actorId: access.user._id,
        actionId: req.params.actionId,
        payloadUpdates: req.body?.payloadUpdates || req.body?.payload || null,
        modifications: req.body?.modifications || null,
        note: req.body?.note || '',
        session: txSession,
      }),
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.approval);
  }
});

router.post('/actions/:actionId/modify', async (req, res) => {
  try {
    return await runActionDecision(req, res, {
      auditAction: 'ai_action.modify',
      eventType: 'ai.action.modified',
      changedFields: ['title', 'status'],
      work: ({ access, txSession }) => actionApprovalService.modifyAction({
        companyId: access.company._id,
        actorId: access.user._id,
        actionId: req.params.actionId,
        payloadUpdates: req.body?.payloadUpdates || req.body?.payload || null,
        modifications: req.body?.modifications || null,
        title: req.body?.title || '',
        summary: req.body?.summary || '',
        scheduledAt: req.body?.scheduledAt || null,
        session: txSession,
      }),
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.approval);
  }
});

router.patch('/actions/:actionId', async (req, res) => {
  try {
    return await runActionDecision(req, res, {
      auditAction: 'ai_action.modify',
      eventType: 'ai.action.modified',
      changedFields: ['title', 'status'],
      work: ({ access, txSession }) => actionApprovalService.modifyAction({
        companyId: access.company._id,
        actorId: access.user._id,
        actionId: req.params.actionId,
        payloadUpdates: req.body?.payloadUpdates || req.body?.payload || null,
        modifications: req.body?.modifications || null,
        title: req.body?.title || '',
        summary: req.body?.summary || '',
        scheduledAt: req.body?.scheduledAt || null,
        session: txSession,
      }),
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.approval);
  }
});

router.post('/actions/:actionId/reject', async (req, res) => {
  try {
    return await runActionDecision(req, res, {
      auditAction: 'ai_action.reject',
      eventType: 'ai.action.rejected',
      changedFields: ['status', 'reason'],
      work: ({ access, txSession }) => actionApprovalService.rejectAction({
        companyId: access.company._id,
        actorId: access.user._id,
        actionId: req.params.actionId,
        reason: req.body?.reason || '',
        session: txSession,
      }),
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.approval);
  }
});

router.post('/actions/:actionId/postpone', async (req, res) => {
  try {
    return await runActionDecision(req, res, {
      auditAction: 'ai_action.postpone',
      eventType: 'ai.action.postponed',
      changedFields: ['status', 'postponedUntil'],
      work: ({ access, txSession }) => actionApprovalService.postponeAction({
        companyId: access.company._id,
        actorId: access.user._id,
        actionId: req.params.actionId,
        until: req.body?.until || req.body?.scheduledAt,
        reason: req.body?.reason || '',
        session: txSession,
      }),
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.approval);
  }
});

router.post('/actions/:actionId/cancel', async (req, res) => {
  try {
    return await runActionDecision(req, res, {
      auditAction: 'ai_action.cancel',
      eventType: 'ai.action.cancelled',
      changedFields: ['status'],
      work: ({ access, txSession }) => actionApprovalService.cancelAction({
        companyId: access.company._id,
        actorId: access.user._id,
        actionId: req.params.actionId,
        reason: req.body?.reason || '',
        session: txSession,
      }),
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.approval);
  }
});

router.post('/actions/:actionId/execute', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:actions:execute',
      feature: 'aiActionExecution',
      entityId: req.params.actionId,
      resourceId: req.params.actionId,
    });
    if (!context) return;
    const { access } = context;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.action.execute',
      work: async (txSession) => actionExecutionService.executeAction({
        actionId: req.params.actionId,
        companyId: access.company._id,
        session: txSession,
        now: new Date(),
        transports: {},
      }),
      event: (result) => buildOutboxEvent({
        eventType: result?.status === 'completed' ? 'ai.action.completed' : 'ai.action.failed',
        aggregateId: String(result?._id || req.params.actionId),
        companyId: access.company._id,
        actorId: access.user._id,
        data: {
          action: 'ai.action.execute',
          actionType: result?.actionType || null,
          status: result?.status || 'failed',
          rollbackAvailable: result?.rollbackAvailable === true,
          externalSendPerformed: result?.result?.externalSendPerformed === true,
        },
      }),
    });
    await logAudit(req, access, {
      action: resultAuditAction(executed.result),
      entityType: 'ai_agent_action',
      entityId: String(executed.result?._id || req.params.actionId),
      changedFields: ['status', 'actionType', 'rollbackAvailable'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.execution);
  }
});

function resultAuditAction(result) {
  return result?.status === 'completed' ? 'ai_action.execute' : 'ai_action.fail';
}

router.post('/actions/:actionId/rollback', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:actions:rollback',
      feature: 'aiActionCenter',
      entityId: req.params.actionId,
      resourceId: req.params.actionId,
    });
    if (!context) return;
    const { access } = context;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.action.rollback',
      work: async (txSession) => actionRollbackService.rollbackAction({
        companyId: access.company._id,
        actorId: access.user._id,
        actionId: req.params.actionId,
        reason: req.body?.reason || '',
        session: txSession,
      }),
      event: (result) => (result?.reused ? null : buildOutboxEvent({
        eventType: 'ai.action.rolled_back',
        aggregateId: String(result?._id || req.params.actionId),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.action.rollback', actionType: result?.actionType || null, status: 'rolled_back', reason: req.body?.reason || '' },
      })),
    });
    await logAudit(req, access, {
      action: 'ai_action.rollback',
      entityType: 'ai_agent_action',
      entityId: String(executed.result?._id || req.params.actionId),
      changedFields: ['status', 'rollbackAvailable'],
      reason: req.body?.reason || '',
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.rollback);
  }
});

// ---------------------------------------------------------------------------
// Email intelligence
// ---------------------------------------------------------------------------

router.post('/communications/email/draft', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:communications:draft',
      feature: 'aiCommunicationAssistant',
      resourceType: 'ai_communication',
      entityType: 'business_company',
      entityId: req.body?.companyId || req.query.companyId,
      resourceId: req.body?.companyId || req.query.companyId,
    });
    if (!context) return;
    const { access } = context;
    const body = req.body || {};
    const mode = String(body.mode || 'follow_up').trim().toLowerCase();
    let draft;
    if (mode === 'summarize') {
      draft = emailAssistantService.summarizeBeforeSend({
        subject: body.subject,
        body: body.body,
        recipient: body.to,
        language: body.language,
      });
      await logAudit(req, access, {
        action: 'ai_communication.draft',
        entityType: 'business_company',
        entityId: String(access.company._id),
        changedFields: ['channel'],
      });
      return res.json({ success: true, data: { mode, draft, action: null, requiresValidation: true, externalSendPerformed: false } });
    }
    if (mode === 'reply') {
      draft = emailAssistantService.generateReply({
        incomingMessage: body.incomingMessage || body.body || '',
        intent: body.intent || 'acknowledge',
        customerName: body.customerName || '',
        senderName: body.senderName || '',
        language: body.language,
        tone: body.tone,
      });
    } else if (mode === 'adapt_tone' || mode === 'tone') {
      draft = emailAssistantService.adaptTone({
        text: body.body || body.text || '',
        subject: body.subject || '',
        tone: body.tone,
        language: body.language,
      });
    } else {
      let meeting = null;
      let customer = null;
      let summary = body.summary || '';
      let actions = Array.isArray(body.actions) ? body.actions : [];
      let decisions = Array.isArray(body.decisions) ? body.decisions : [];
      if (body.meetingId && isValidObjectId(body.meetingId)) {
        meeting = await MeetingSession.findOne({ _id: String(body.meetingId), companyId: access.company._id }).lean();
        if (meeting) {
          const intelligence = await MeetingIntelligence.findOne({ companyId: access.company._id, meetingId: String(body.meetingId) }).lean();
          if (intelligence) {
            summary = summary || intelligence.summaries?.executive || intelligence.summaries?.quick || '';
            actions = actions.length ? actions : (intelligence.actions || []);
            decisions = decisions.length ? decisions : (intelligence.decisions || []);
          }
        }
      }
      if (body.customerId && isValidObjectId(body.customerId)) {
        customer = await Customer.findOne({ _id: String(body.customerId), companyId: access.company._id }).lean();
      }
      draft = emailAssistantService.generateFollowUpEmail({
        meeting,
        customer,
        recipientName: body.customerName || customer?.name || '',
        senderName: body.senderName || '',
        summary,
        actions,
        decisions,
        language: body.language,
        tone: body.tone,
      });
      if (!draft.subject && body.subject) draft.subject = String(body.subject).slice(0, 180);
      if (body.overrides?.body) draft.body = String(body.overrides.body).slice(0, 8000);
    }
    const to = String(body.to || draft.recipient || '').trim();
    let planned = null;
    if (body.createAction !== false && to) {
      const suggestion = {
        actionType: 'send_email',
        title: body.title || `Envoyer un email : ${draft.subject || 'suivi'}`,
        summary: 'Brouillon email généré ; validation explicite requise avant envoi externe.',
        confidence: 0.85,
        source: 'email_assistant',
        sourceId: body.meetingId || body.customerId || String(access.user._id),
        customerId: body.customerId || null,
        meetingId: body.meetingId || null,
        metadata: { channel: 'email', draft: true, language: draft.language, tone: draft.tone },
        payload: {
          to,
          subject: draft.subject,
          body: draft.body,
          language: draft.language,
          tone: draft.tone,
          customerId: body.customerId || null,
          meetingId: body.meetingId || null,
        },
      };
      const executed = await meetingTransactionService.executeMeetingAction({
        action: 'ai.communication.email.draft',
        work: async (txSession) => actionPlannerService.planActions({
          companyId: access.company._id,
          userId: access.user._id,
          source: 'email_assistant',
          sourceId: body.meetingId || body.customerId || '',
          suggestions: [suggestion],
          idempotencyKey: idempotencyKeyFrom(req),
          session: txSession,
        }),
        event: (result) => (result?.actions || []).filter((action) => !action.reused).map((action) => buildOutboxEvent({
          eventType: 'ai.communication.drafted',
          aggregateId: String(action._id || access.company._id),
          companyId: access.company._id,
          actorId: access.user._id,
          data: { action: 'ai.communication.email.draft', channel: 'email', actionType: 'send_email', externalSendPerformed: false },
        })),
      });
      planned = executed.result?.actions?.[0] || null;
    }
    await logAudit(req, access, {
      action: 'ai_communication.draft',
      entityType: 'business_company',
      entityId: String(planned?._id || access.company._id),
      changedFields: ['channel', 'language'],
    });
    return res.json({
      success: true,
      data: {
        mode,
        draft,
        action: planned,
        requiresValidation: true,
        externalSendPerformed: false,
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.communication);
  }
});

router.post('/communications/email/summarize', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:communications:draft',
      feature: 'aiCommunicationAssistant',
      resourceType: 'ai_communication',
      entityType: 'business_company',
    });
    if (!context) return;
    const summary = emailAssistantService.summarizeBeforeSend({
      subject: req.body?.subject,
      body: req.body?.body,
      recipient: req.body?.to || req.body?.recipient,
      language: req.body?.language,
    });
    await logAudit(req, context.access, { action: 'ai_communication.draft', entityType: 'business_company', entityId: String(context.access.company._id), changedFields: ['channel'] });
    return res.json({ success: true, data: summary });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.communication);
  }
});

router.post('/communications/email/adapt', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:communications:draft',
      feature: 'aiCommunicationAssistant',
      resourceType: 'ai_communication',
      entityType: 'business_company',
    });
    if (!context) return;
    const draft = emailAssistantService.adaptTone({
      text: req.body?.body || req.body?.text,
      subject: req.body?.subject,
      tone: req.body?.tone,
      language: req.body?.language,
    });
    await logAudit(req, context.access, { action: 'ai_communication.draft', entityType: 'business_company', entityId: String(context.access.company._id), changedFields: ['language'] });
    return res.json({ success: true, data: draft });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.communication);
  }
});

router.post('/communications/sms/draft', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:communications:draft',
      feature: 'aiCommunicationAssistant',
      resourceType: 'ai_communication',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const body = req.body || {};
    let customer = null;
    if (body.customerId && isValidObjectId(body.customerId)) {
      customer = await Customer.findOne({ _id: String(body.customerId), companyId: access.company._id }).lean();
    }
    const draft = await communicationAssistantService.createSmsDraft({
      companyId: access.company._id,
      userId: access.user._id,
      customer,
      customerId: body.customerId || null,
      to: body.to || customer?.phone || '',
      body: body.body || '',
      template: body.template || 'meeting_follow_up',
      language: body.language || 'fr',
      consentRequired: body.consentRequired !== false,
      consentGranted: body.consentGranted === true,
      strict: body.strict === true,
      models: { SmsConsent: require('../models/SmsConsent') },
    });
    let planned = null;
    if (body.createAction !== false) {
      const executed = await meetingTransactionService.executeMeetingAction({
        action: 'ai.communication.sms.draft',
        work: async (txSession) => actionPlannerService.planActions({
          companyId: access.company._id,
          userId: access.user._id,
          source: 'communication_assistant',
          sourceId: body.customerId || '',
          suggestions: [{
            actionType: 'send_sms',
            title: body.title || 'Envoyer un SMS de suivi',
            summary: 'Brouillon SMS ; consentement et validation requis.',
            confidence: 0.82,
            source: 'communication_assistant',
            customerId: body.customerId || null,
            meetingId: body.meetingId || null,
            metadata: { channel: 'sms', draft: true, consentVerified: draft.consent.verified },
            payload: {
              to: draft.to,
              body: draft.body,
              language: draft.language,
              consentGranted: draft.consent.optedIn === true,
              customerId: body.customerId || null,
              meetingId: body.meetingId || null,
            },
          }],
          idempotencyKey: idempotencyKeyFrom(req),
          session: txSession,
        }),
        event: (result) => (result?.actions || []).filter((action) => !action.reused).map((action) => buildOutboxEvent({
          eventType: 'ai.communication.drafted',
          aggregateId: String(action._id || access.company._id),
          companyId: access.company._id,
          actorId: access.user._id,
          data: { action: 'ai.communication.sms.draft', channel: 'sms', actionType: 'send_sms', consentVerified: draft.consent.verified, externalSendPerformed: false },
        })),
      });
      planned = executed.result?.actions?.[0] || null;
    }
    await logAudit(req, access, {
      action: 'ai_communication.draft',
      entityType: 'business_company',
      entityId: String(planned?._id || access.company._id),
      changedFields: ['channel', 'consentVerified'],
    });
    return res.json({ success: true, data: { draft, action: planned, requiresValidation: true, externalSendPerformed: false } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.communication);
  }
});

router.post('/communications/notification/draft', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:communications:draft',
      feature: 'aiCommunicationAssistant',
      resourceType: 'ai_communication',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const body = req.body || {};
    const draft = communicationAssistantService.createNotificationDraft({
      companyId: access.company._id,
      userId: access.user._id,
      receiverId: body.receiverId || '',
      title: body.title,
      message: body.message,
      priority: body.priority,
      channel: body.channel || 'notification',
      language: body.language,
    });
    let planned = null;
    if (body.createAction !== false) {
      const executed = await meetingTransactionService.executeMeetingAction({
        action: 'ai.communication.notification.draft',
        work: async (txSession) => actionPlannerService.planActions({
          companyId: access.company._id,
          userId: access.user._id,
          source: 'communication_assistant',
          sourceId: String(access.user._id),
          suggestions: [{
            actionType: 'send_notification',
            title: body.title || 'Notification interne',
            summary: 'Notification interne proposée ; validation requise.',
            confidence: 0.8,
            source: 'communication_assistant',
            metadata: { channel: draft.channel, draft: true },
            payload: {
              title: draft.title,
              message: draft.message,
              priority: draft.priority,
              channel: draft.channel === 'push' ? 'push' : 'notification',
              receiverId: body.receiverId || null,
            },
          }],
          idempotencyKey: idempotencyKeyFrom(req),
          session: txSession,
        }),
        event: (result) => (result?.actions || []).filter((action) => !action.reused).map((action) => buildOutboxEvent({
          eventType: 'ai.communication.drafted',
          aggregateId: String(action._id || access.company._id),
          companyId: access.company._id,
          actorId: access.user._id,
          data: { action: 'ai.communication.notification.draft', channel: draft.channel, actionType: 'send_notification', externalSendPerformed: false },
        })),
      });
      planned = executed.result?.actions?.[0] || null;
    }
    await logAudit(req, access, { action: 'ai_communication.draft', entityType: 'business_company', entityId: String(planned?._id || access.company._id), changedFields: ['channel'] });
    return res.json({ success: true, data: { draft, action: planned, requiresValidation: true, externalSendPerformed: false } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.communication);
  }
});

router.get('/communications/drafts', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:actions:read',
      feature: 'aiActionCenter',
      resourceType: 'ai_communication',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const history = await communicationAssistantService.listCommunicationHistory({
      companyId: access.company._id,
      userId: req.query.all === 'true' ? null : access.user._id,
      channel: req.query.channel,
      limit: req.query.limit,
      models: { AIAgentAction: require('../models/AIAgentAction') },
    });
    await logAudit(req, access, { action: 'ai_communication.list', entityType: 'business_company', entityId: String(access.company._id), changedFields: ['channel'] });
    return res.json({ success: true, data: { drafts: history, count: history.length, externalSendPerformed: false } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.communication);
  }
});

// ---------------------------------------------------------------------------
// Calendar intelligence
// ---------------------------------------------------------------------------

router.post('/calendar/suggest-slots', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:calendar:manage',
      feature: 'aiCalendarAssistant',
      resourceType: 'ai_calendar',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const body = req.body || {};
    const result = await calendarAssistantService.suggestSlots({
      companyId: access.company._id,
      from: body.from || new Date(),
      timezone: body.timezone,
      durationMinutes: body.durationMinutes,
      workingHours: body.workingHours,
      workingDays: body.workingDays,
      preferences: body.preferences || {},
      busy: body.busy || [],
      appointments: body.appointments || [],
      models: { Appointment },
      maxSlots: body.maxSlots,
      horizonDays: body.horizonDays,
      now: new Date(),
    });
    await meetingTransactionService.executeMeetingAction({
      action: 'ai.calendar.suggest',
      work: async () => ({ ok: true }),
      event: buildOutboxEvent({
        eventType: 'ai.calendar.suggested',
        aggregateId: access.company._id,
        aggregateType: 'business_company',
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.calendar.suggest', slotCount: result.slotCount, timezone: result.timezone },
      }),
    });
    await logAudit(req, access, { action: 'ai_calendar.suggest', entityType: 'business_company', entityId: String(access.company._id), changedFields: ['scheduledAt'] });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.calendar);
  }
});

router.post('/calendar/prepare-agenda', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:calendar:manage',
      feature: 'aiCalendarAssistant',
      resourceType: 'ai_calendar',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const body = req.body || {};
    const meeting = body.meetingId && isValidObjectId(body.meetingId)
      ? await MeetingSession.findOne({ _id: String(body.meetingId), companyId: access.company._id }).lean()
      : null;
    const agenda = calendarAssistantService.prepareAgenda({
      title: body.title,
      date: body.date || new Date(),
      timezone: body.timezone,
      durationMinutes: body.durationMinutes,
      items: body.items || [],
      notes: body.notes || '',
      meeting,
    });
    await logAudit(req, access, { action: 'ai_calendar.agenda', entityType: 'business_company', entityId: String(access.company._id), changedFields: ['scheduledAt'] });
    return res.json({ success: true, data: agenda });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.calendar);
  }
});

router.post('/calendar/conflicts', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:calendar:manage',
      feature: 'aiCalendarAssistant',
      resourceType: 'ai_calendar',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const body = req.body || {};
    let appointments = Array.isArray(body.appointments) ? body.appointments : [];
    if (!appointments.length) {
      const rows = await Appointment.find({ companyId: access.company._id, status: { $in: ['pending', 'accepted'] } }).lean();
      appointments = Array.isArray(rows) ? rows : [];
    }
    const result = calendarAssistantService.detectConflicts({
      startAt: body.startAt,
      endAt: body.endAt,
      durationMinutes: body.durationMinutes,
      busy: body.busy || [],
      appointments,
    });
    await logAudit(req, access, { action: 'ai_calendar.conflicts', entityType: 'business_company', entityId: String(access.company._id), changedFields: ['scheduledAt'] });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.calendar);
  }
});

// ---------------------------------------------------------------------------
// CRM autopilot
// ---------------------------------------------------------------------------

router.post('/crm/suggest', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:crm:suggest',
      feature: 'aiActionCenter',
      resourceType: 'ai_crm',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    if (String(body.mode || 'suggestion').toLowerCase() === 'auto') {
      if (!await assertFeature(access, res, 'aiCrmAutopilot')) return;
    }
    const autopilot = await crmAssistantService.getCrmAutopilot({ companyId: access.company._id });
    const suggestionsResult = await crmAssistantService.suggestCrmProposals({
      companyId: access.company._id,
      userId: access.user._id,
      meetingId: body.meetingId || null,
      customerId: body.customerId || null,
      mode: body.mode || 'suggestion',
      settings: { crmAutopilotEnabled: autopilot.enabled, explicitCompanyApproval: autopilot.explicitCompanyApproval },
    });
    const auto = suggestionsResult.mode === 'auto' && suggestionsResult.autoAllowed === true;
    let planned = null;
    if (suggestionsResult.proposals.length && body.createActions !== false) {
      const suggestions = suggestionsResult.proposals.map((proposal) => ({
        ...proposal,
        source: 'crm',
        autoApprove: auto && proposal.requiresApproval === false,
        approvalRequired: auto ? false : true,
      }));
      const executed = await meetingTransactionService.executeMeetingAction({
        action: 'ai.crm.suggest',
        work: async (txSession) => actionPlannerService.planActions({
          companyId: access.company._id,
          userId: access.user._id,
          source: 'crm',
          sourceId: body.meetingId || body.customerId || String(access.user._id),
          suggestions,
          autoApprove: auto,
          idempotencyKey: idempotencyKeyFrom(req),
          session: txSession,
        }),
        event: (result) => (result?.actions || []).filter((action) => !action.reused).map((action) => buildOutboxEvent({
          eventType: 'ai.crm.suggested',
          aggregateId: String(action._id || access.company._id),
          companyId: access.company._id,
          actorId: access.user._id,
          data: { action: 'ai.crm.suggest', actionType: action.actionType, mode: suggestionsResult.mode, autoDowngraded: suggestionsResult.autoDowngraded, approvalRequired: action.approvalRequired !== false },
        })),
      });
      planned = executed.result;
    }
    await logAudit(req, access, {
      action: 'ai_crm.suggest',
      entityType: 'business_company',
      entityId: String(access.company._id),
      changedFields: ['status', 'actionType'],
    });
    return res.json({
      success: true,
      data: {
        ...suggestionsResult,
        planned,
        requiresApproval: suggestionsResult.requiresApproval,
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.crm);
  }
});

router.get('/crm/autopilot', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:crm:suggest',
      feature: 'aiActionCenter',
      resourceType: 'ai_crm',
      entityType: 'ai_action_setting',
    });
    if (!context) return;
    const { access } = context;
    const setting = await crmAssistantService.getCrmAutopilot({
      companyId: access.company._id,
      models: { AIActionSetting: require('../models/AIActionSetting') },
    });
    return res.json({ success: true, data: { ...setting, featureEnabled: true } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.crm);
  }
});

router.post('/crm/autopilot-config', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:crm:autopilot',
      feature: 'aiCrmAutopilot',
      resourceType: 'ai_crm',
      entityType: 'ai_action_setting',
      entityId: req.body?.companyId || req.query.companyId,
      resourceId: req.body?.companyId || req.query.companyId,
    });
    if (!context) return;
    const { access } = context;
    const result = await crmAssistantService.setCrmAutopilot({
      companyId: access.company._id,
      userId: access.user._id,
      enabled: req.body?.enabled === true,
      explicitCompanyApproval: req.body?.explicitCompanyApproval === true,
      isOwner: Boolean(access.isOwner),
    });
    await meetingTransactionService.executeMeetingAction({
      action: 'ai.crm.autopilot_config',
      work: async () => ({ ok: true }),
      event: buildOutboxEvent({
        eventType: 'ai.crm.autopilot_configured',
        aggregateId: access.company._id,
        aggregateType: 'ai_action_setting',
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.crm.autopilot_config', enabled: result.enabled === true, explicitCompanyApproval: result.explicitCompanyApproval === true },
      }),
    });
    await logAudit(req, access, {
      action: 'ai_crm.autopilot_config',
      entityType: 'ai_action_setting',
      entityId: String(access.company._id),
      changedFields: ['enabled', 'approvalStatus'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.crm);
  }
});

// ---------------------------------------------------------------------------
// Document generator
// ---------------------------------------------------------------------------

router.post('/documents/generate', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:documents:generate',
      feature: 'aiDocumentGenerator',
      resourceType: 'ai_document',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const draft = documentAssistantService.generateDocumentDraft({
      type: body.type || body.documentType,
      title: body.title,
      source: body.source || body.meetingId || body.customerId || 'manual',
      data: body.data || {},
      language: body.language,
      version: body.version,
    });
    let planned = null;
    if (body.createAction !== false) {
      const executed = await meetingTransactionService.executeMeetingAction({
        action: 'ai.document.generate',
        work: async (txSession) => actionPlannerService.planActions({
          companyId: access.company._id,
          userId: access.user._id,
          source: body.source || 'document_assistant',
          sourceId: body.meetingId || body.customerId || '',
          suggestions: [{
            actionType: 'generate_document',
            title: `Générer : ${draft.title}`,
            summary: 'Document généré avec auteur IA, date, source et version ; validation requise avant archivage.',
            confidence: 0.88,
            source: 'document_assistant',
            customerId: body.customerId || null,
            meetingId: body.meetingId || null,
            metadata: { channel: 'document' },
            payload: {
              title: draft.title,
              content: draft.content,
              documentType: draft.metadata.documentType,
              source: draft.metadata.source,
              version: draft.metadata.version,
              language: draft.language,
              customerId: body.customerId || null,
              meetingId: body.meetingId || null,
            },
          }],
          idempotencyKey: idempotencyKeyFrom(req),
          session: txSession,
        }),
        event: (result) => (result?.actions || []).filter((action) => !action.reused).map((action) => buildOutboxEvent({
          eventType: 'ai.document.generated',
          aggregateId: String(action._id || access.company._id),
          companyId: access.company._id,
          actorId: access.user._id,
          data: { action: 'ai.document.generate', documentType: draft.metadata.documentType, version: draft.metadata.version, requiresValidation: true },
        })),
      });
      planned = executed.result?.actions?.[0] || null;
    }
    await logAudit(req, access, {
      action: 'ai_document.generate',
      entityType: 'business_company',
      entityId: String(planned?._id || access.company._id),
      changedFields: ['title', 'version'],
    });
    return res.json({ success: true, data: { draft, action: planned, requiresValidation: true, externalSendPerformed: false } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.documents);
  }
});

// ---------------------------------------------------------------------------
// Smart workflows
// ---------------------------------------------------------------------------

router.get('/workflows', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:workflows:read',
      feature: 'aiWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
    });
    if (!context) return;
    const { access } = context;
    const result = await aiWorkflowEngine.listWorkflows({
      companyId: access.company._id,
      userId: access.user._id,
      models: { AIWorkflow: require('../models/AIWorkflow') },
    });
    await logAudit(req, access, { action: 'ai_workflow.list', entityType: 'ai_workflow', entityId: String(access.company._id), changedFields: ['triggerEvent'] });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

router.post('/workflows', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:workflows:manage',
      feature: 'aiWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
    });
    if (!context) return;
    const { access } = context;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.workflow.create',
      work: async (txSession) => aiWorkflowEngine.createWorkflow({
        companyId: access.company._id,
        userId: access.user._id,
        name: body.name,
        description: body.description,
        triggerEvent: body.triggerEvent,
        steps: body.steps,
        enabled: body.enabled === true,
        approved: body.approved === true,
        source: body.source || 'user',
        settings: body.settings || {},
        models: { AIWorkflow: require('../models/AIWorkflow') },
        session: txSession,
      }),
      event: (workflow) => buildOutboxEvent({
        eventType: 'ai.workflow.created',
        aggregateId: String(workflow?._id || access.company._id),
        aggregateType: 'ai_workflow',
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.workflow.create', triggerEvent: workflow?.triggerEvent, approvalStatus: workflow?.approvalStatus, enabled: workflow?.enabled === true },
      }),
    });
    await logAudit(req, access, {
      action: 'ai_workflow.create',
      entityType: 'ai_workflow',
      entityId: String(executed.result?._id || access.company._id),
      changedFields: ['triggerEvent', 'approvalStatus'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

router.patch('/workflows/:workflowId', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:workflows:manage',
      feature: 'aiWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
      entityId: req.params.workflowId,
      resourceId: req.params.workflowId,
    });
    if (!context) return;
    const { access } = context;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.workflow.update',
      work: async (txSession) => aiWorkflowEngine.updateWorkflow({
        companyId: access.company._id,
        userId: access.user._id,
        workflowId: req.params.workflowId,
        updates: body.updates || {
          name: body.name,
          description: body.description,
          triggerEvent: body.triggerEvent,
          steps: body.steps,
          settings: body.settings,
          enabled: body.enabled,
        },
        approved: body.approved === true ? true : (body.approved === false ? false : null),
        models: { AIWorkflow: require('../models/AIWorkflow') },
        session: txSession,
      }),
      event: (workflow) => buildOutboxEvent({
        eventType: 'ai.workflow.updated',
        aggregateId: String(workflow?._id || req.params.workflowId),
        aggregateType: 'ai_workflow',
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.workflow.update', approvalStatus: workflow?.approvalStatus, enabled: workflow?.enabled === true },
      }),
    });
    await logAudit(req, access, {
      action: 'ai_workflow.update',
      entityType: 'ai_workflow',
      entityId: String(executed.result?._id || req.params.workflowId),
      changedFields: ['triggerEvent', 'approvalStatus'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

router.post('/workflows/:workflowId/approve', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:workflows:manage',
      feature: 'aiWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
      entityId: req.params.workflowId,
      resourceId: req.params.workflowId,
    });
    if (!context) return;
    const { access } = context;
    const workflow = await aiWorkflowEngine.approveWorkflow({
      companyId: access.company._id,
      userId: access.user._id,
      workflowId: req.params.workflowId,
      approved: true,
      models: { AIWorkflow: require('../models/AIWorkflow') },
    });
    await logAudit(req, access, {
      action: 'ai_workflow.approve',
      entityType: 'ai_workflow',
      entityId: String(workflow?._id || req.params.workflowId),
      changedFields: ['approvalStatus', 'enabled'],
    });
    return res.json({ success: true, data: workflow });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

router.post('/workflows/:workflowId/reject', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:workflows:manage',
      feature: 'aiWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
      entityId: req.params.workflowId,
      resourceId: req.params.workflowId,
    });
    if (!context) return;
    const { access } = context;
    const workflow = await aiWorkflowEngine.approveWorkflow({
      companyId: access.company._id,
      userId: access.user._id,
      workflowId: req.params.workflowId,
      approved: false,
      models: { AIWorkflow: require('../models/AIWorkflow') },
    });
    await logAudit(req, access, {
      action: 'ai_workflow.reject',
      entityType: 'ai_workflow',
      entityId: String(workflow?._id || req.params.workflowId),
      changedFields: ['approvalStatus', 'enabled'],
    });
    return res.json({ success: true, data: workflow });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

router.post('/workflows/:workflowId/trigger', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:workflows:manage',
      feature: 'aiWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
      entityId: req.params.workflowId,
      resourceId: req.params.workflowId,
    });
    if (!context) return;
    const { access } = context;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.workflow.trigger',
      work: async (txSession) => aiWorkflowEngine.triggerWorkflow({
        companyId: access.company._id,
        userId: access.user._id,
        workflowId: req.params.workflowId,
        eventType: body.eventType,
        aggregateId: body.aggregateId || '',
        payload: body.payload || {},
        idempotencyKey: idempotencyKeyFrom(req),
        models: { AIWorkflow: require('../models/AIWorkflow') },
        session: txSession,
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.workflow.triggered',
        aggregateId: String(result?.run?._id || req.params.workflowId),
        aggregateType: 'ai_workflow_run',
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.workflow.trigger', workflowId: req.params.workflowId, actionsCreated: result?.actions?.length || 0, reused: result?.reused === true },
      }),
    });
    await logAudit(req, access, {
      action: 'ai_workflow.trigger',
      entityType: 'ai_workflow_run',
      entityId: String(executed.result?.run?._id || req.params.workflowId),
      changedFields: ['triggerEvent', 'status'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

router.post('/workflows/events/trigger', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:workflows:manage',
      feature: 'aiWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
    });
    if (!context) return;
    const { access } = context;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.workflow.event',
      work: async () => aiWorkflowEngine.handleEvent({
        companyId: access.company._id,
        eventType: body.eventType,
        aggregateId: body.aggregateId || '',
        payload: body.payload || {},
        userId: access.user._id,
        idempotencyKey: idempotencyKeyFrom(req),
        models: { AIWorkflow: require('../models/AIWorkflow') },
      }),
      event: (result) => (result?.triggered ? buildOutboxEvent({
        eventType: 'ai.workflow.triggered',
        aggregateId: String(body.aggregateId || body.eventType || access.company._id),
        aggregateType: 'ai_workflow',
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.workflow.event', eventType: body.eventType, triggered: result.triggered, actionsCreated: result.actions?.length || 0 },
      }) : null),
    });
    await logAudit(req, access, {
      action: 'ai_workflow.trigger',
      entityType: 'ai_workflow_run',
      entityId: String(body.aggregateId || body.eventType || access.company._id),
      changedFields: ['triggerEvent', 'status'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

module.exports = router;
