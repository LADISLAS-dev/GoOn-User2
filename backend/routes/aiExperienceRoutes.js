const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { logAuditEvent } = require('../services/auditLogService');
const meetingTransactionService = require('../services/meetingTransactionService');
const meetingFeatureFlagService = require('../services/meetingFeatureFlagService');
const privacyPolicyService = require('../services/privacy/privacyPolicyService');
const privacyAccessService = require('../services/privacy/privacyAccessService');
const privacyConsentService = require('../services/privacy/privacyConsentService');
const MeetingSession = require('../models/MeetingSession');
const aiHomeService = require('../services/aiHomeService');
const dailyBriefService = require('../services/dailyBriefService');
const businessBrainService = require('../services/businessBrainService');
const conversationalSearchService = require('../services/conversationalSearchService');
const preMeetingAssistantService = require('../services/preMeetingAssistantService');
const postMeetingAssistantService = require('../services/postMeetingAssistantService');
const realTimeCoachService = require('../services/realTimeCoachService');
const enterpriseMemoryService = require('../services/enterpriseMemoryService');
const smartAutomationService = require('../services/smartAutomationService');
const executiveAnalyticsService = require('../services/executiveAnalyticsService');
const enterpriseSearchService = require('../services/enterpriseSearchService');
const { parseTimezoneOffsetMinutes, parseLevels } = require('../services/aiExperience/routeHelpers');

const router = express.Router();
router.use(authMiddleware);

const FAILURE_MESSAGES = {
  home: 'Impossible de charger le tableau de bord IA.',
  widgets: 'Impossible de enregistrer la configuration des widgets.',
  brief: 'Impossible de générer le briefing quotidien.',
  brain: 'Impossible d’interroger le Business Brain.',
  search: 'Impossible d’exécuter la recherche.',
  prepare: 'Impossible de préparer la réunion.',
  postMeeting: 'Impossible de générer l’assistance post-réunion.',
  validate: 'Impossible de valider le brouillon de suivi.',
  coach: 'Impossible de générer les suggestions du coach IA.',
  memory: 'Impossible de traiter la mémoire d’entreprise.',
  automation: 'Impossible de traiter l’automatisation.',
  analytics: 'Impossible de charger les analyses exécutives.',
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

function buildOutboxEvent({ eventType, aggregateId, aggregateType = 'ai_experience', companyId = null, meetingId = null, actorId = null, data = {} }) {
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

async function emitOutboxEvent(event) {
  return meetingTransactionService.executeMeetingAction({
    action: event?.payload?.data?.action || 'ai.experience.event',
    work: async () => ({ ok: true }),
    event,
  });
}

async function logExperienceAudit(req, access, { action, entityType, entityId, changedFields = [] }) {
  await logAuditEvent(req, {
    companyId: access.company._id,
    actorId: access.user._id,
    action,
    entityType,
    entityId: String(entityId || access.company._id).slice(0, 80),
    changedFields,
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

async function resolveMeetingAccess(req, res, permission) {
  const meetingId = req.params.meetingId || req.params.sessionId;
  if (!isValidObjectId(meetingId)) {
    res.status(400).json({ error: 'Identifiant de réunion invalide.' });
    return null;
  }
  let session = null;
  if (typeof MeetingSession.findById === 'function') {
    session = await MeetingSession.findById(String(meetingId));
  }
  if (!session && typeof MeetingSession.findOne === 'function') {
    session = await MeetingSession.findOne({ _id: String(meetingId) });
  }
  if (!session) {
    res.status(404).json({ error: 'Séance introuvable.' });
    return null;
  }
  const access = await resolveAccess(req, res, String(session.companyId), permission);
  if (!access) return null;
  if (String(session.companyId) !== String(access.company._id)) {
    res.status(404).json({ error: 'Séance introuvable.' });
    return null;
  }
  return { session, access };
}

async function assertFeature(access, res, featureKey) {
  let features;
  try {
    features = await meetingFeatureFlagService.resolveMeetingFeatures({
      companyId: access.company._id,
      userId: access.user._id,
    });
  } catch (error) {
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

async function authorizePrivacy(req, res, access, { action = 'summary.read', resourceType = 'ai_experience', resourceId = '', entityType = 'business_company', entityId = '', meetingId = null, session = null, policy = null, audit = true } = {}) {
  try {
    return await privacyAccessService.authorizePrivacyAccess({
      action,
      companyId: access.company._id,
      meetingId,
      access,
      req,
      session,
      policy: policy || undefined,
      resourceType,
      resourceId: resourceId || String(access.company._id),
      entityType,
      entityId: entityId || String(access.company._id),
      audit,
    });
  } catch (error) {
    sendError(res, error, 'Accès refusé par la politique de confidentialité.');
    return null;
  }
}

function actorOptions(access, req, extra = {}) {
  const source = req.body && typeof req.body === 'object' ? req.body : {};
  const query = req.query || {};
  const permissions = Array.isArray(access.role?.permissions) ? access.role.permissions : [];
  const isManager = Boolean(
    access.isOwner
    || access.role?.key === 'manager'
    || permissions.includes('ai:analytics:read')
    || permissions.includes('ai:memory:manage')
  );
  const teamId = String(source.teamId || query.teamId || '').trim();
  const teamIds = Array.isArray(source.teamIds) ? source.teamIds : (Array.isArray(query.teamIds) ? query.teamIds : []);
  return {
    userId: access.user._id,
    isManager,
    isOwner: Boolean(access.isOwner),
    teamId,
    teamIds,
    levels: parseLevels(source.levels || query.levels),
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// Phase A — AI Home Dashboard & widgets
// ---------------------------------------------------------------------------

router.get('/home', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'ai:home:read');
    if (!access) return;
    if (!await assertFeature(access, res, 'aiHome')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'ai_home', entityType: 'business_company', entityId: access.company._id, policy })) return;
    const timezoneOffsetMinutes = parseTimezoneOffsetMinutes(req.query.timezoneOffsetMinutes ?? req.get?.('x-timezone-offset'));
    const dashboard = await aiHomeService.buildHomeDashboard({
      companyId: access.company._id,
      userId: access.user._id,
      timezoneOffsetMinutes,
    });
    await emitOutboxEvent(buildOutboxEvent({
      eventType: 'ai.home.viewed',
      aggregateId: access.company._id,
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.home.view', date: dashboard.date },
    }));
    await logExperienceAudit(req, access, { action: 'ai_home.view', entityType: 'business_company', entityId: access.company._id, changedFields: [] });
    return res.json({ success: true, data: dashboard });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.home);
  }
});

router.get('/home/widgets', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'ai:home:read');
    if (!access) return;
    if (!await assertFeature(access, res, 'aiHome')) return;
    const preferences = await aiHomeService.getWidgetPreferences({ companyId: access.company._id, userId: access.user._id });
    return res.json({ success: true, data: { ...preferences, available: aiHomeService.WIDGET_KEYS } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.widgets);
  }
});

router.patch('/home/widgets', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:home:configure');
    if (!access) return;
    if (!await assertFeature(access, res, 'aiHome')) return;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.home.widgets.update',
      work: async (txSession) => aiHomeService.saveWidgetPreferences({
        companyId: access.company._id,
        userId: access.user._id,
        widgets: req.body?.widgets,
        actorId: access.user._id,
        session: txSession,
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.widgets.updated',
        aggregateType: 'ai_widget_preference',
        aggregateId: `${access.company._id}:${access.user._id}`,
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.widgets.update', widgets: (result.widgets || []).map((widget) => ({ key: widget.key, enabled: widget.enabled })) },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'ai_home.widgets_update',
      entityType: 'ai_widget_preference',
      entityId: String(access.user._id),
      changedFields: ['widgets'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.widgets);
  }
});

// ---------------------------------------------------------------------------
// Phase B — Daily Brief
// ---------------------------------------------------------------------------

async function runTodayBrief(req, res, { force = false, trigger = 'api' } = {}) {
  const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, force ? 'ai:brief:generate' : 'ai:brief:read');
  if (!access) return;
  if (!await assertFeature(access, res, 'dailyBrief')) return;
  const policy = await resolvePolicy(access.company._id);
  if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'daily_brief', entityType: 'daily_brief', entityId: access.user._id, policy })) return;
  const timezoneOffsetMinutes = parseTimezoneOffsetMinutes(req.body?.timezoneOffsetMinutes ?? req.query.timezoneOffsetMinutes ?? req.get?.('x-timezone-offset'));
  const now = req.body?.now ? new Date(req.body.now) : new Date();
  const safeNow = Number.isFinite(now.getTime()) ? now : new Date();
  const executed = await meetingTransactionService.executeMeetingAction({
    action: force ? 'ai.daily_brief.generate' : 'ai.daily_brief.read_or_generate',
    work: async (txSession) => dailyBriefService.generateDailyBrief({
      companyId: access.company._id,
      userId: access.user._id,
      now: safeNow,
      timezoneOffsetMinutes,
      force,
      trigger,
      session: txSession,
      idempotencyKey: idempotencyKeyFrom(req),
    }),
    event: (result) => (result?.reused ? null : buildOutboxEvent({
      eventType: 'ai.brief.generated',
      aggregateType: 'daily_brief',
      aggregateId: String(result?.brief?._id || `${access.company._id}:${access.user._id}:${result?.dateKey || ''}`),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.brief.generate', dateKey: result?.dateKey || '', trigger, regenerated: Boolean(result?.regenerated) },
    })),
  });
  await logExperienceAudit(req, access, {
    action: 'daily_brief.generate',
    entityType: 'daily_brief',
    entityId: String(executed.result?.brief?._id || `${access.user._id}:${executed.result?.dateKey || ''}`),
    changedFields: ['dateKey'],
  });
  return res.json({ success: true, data: executed.result });
}

router.get('/brief/today', async (req, res) => {
  try {
    return await runTodayBrief(req, res, { force: false, trigger: 'api' });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.brief);
  }
});

router.post('/brief/generate', async (req, res) => {
  try {
    return await runTodayBrief(req, res, { force: req.body?.force === true, trigger: req.body?.trigger === 'scheduled' ? 'scheduled' : 'manual' });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.brief);
  }
});

router.get('/brief/history', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'ai:brief:read');
    if (!access) return;
    if (!await assertFeature(access, res, 'dailyBrief')) return;
    const briefs = await dailyBriefService.listDailyBriefs({
      companyId: access.company._id,
      userId: access.user._id,
      limit: req.query.limit,
    });
    await logExperienceAudit(req, access, {
      action: 'daily_brief.read',
      entityType: 'daily_brief',
      entityId: String(access.user._id),
      changedFields: [],
    });
    return res.json({ success: true, data: { briefs, count: briefs.length } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.brief);
  }
});

// ---------------------------------------------------------------------------
// Phase C — Business Brain
// ---------------------------------------------------------------------------

router.post('/brain/query', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:brain:query');
    if (!access) return;
    if (!await assertFeature(access, res, 'businessBrain')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'business_brain', entityType: 'business_company', entityId: access.company._id, policy })) return;
    const actor = actorOptions(access, req);
    const question = req.body?.question ?? req.body?.query;
    const result = await businessBrainService.answerBusinessQuestion({
      companyId: access.company._id,
      userId: access.user._id,
      question,
      customerId: req.body?.customerId || null,
      teamId: actor.teamId,
      teamIds: actor.teamIds,
      isManager: actor.isManager,
      levels: actor.levels,
      policy,
      allowSemantic: req.body?.allowSemantic !== false,
      useAi: req.body?.useAi === true,
      conversationId: req.body?.conversationId || null,
    });
    await emitOutboxEvent(buildOutboxEvent({
      eventType: 'ai.brain.queried',
      aggregateId: access.company._id,
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.brain.query', intent: result.intent, searchMode: result.searchMode, sourcesCount: result.sources.length, complete: result.completeness?.complete === true, aiUsed: result.aiUsed, questionLength: String(question || '').length },
    }));
    await logExperienceAudit(req, access, {
      action: 'business_brain.query',
      entityType: 'ai_conversation',
      entityId: String(result.conversation?.conversationId || access.user._id),
      changedFields: ['intent', 'searchMode', 'query'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.brain);
  }
});

// ---------------------------------------------------------------------------
// Phase D — Natural Language Search
// ---------------------------------------------------------------------------

router.post('/search/natural', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:search:query');
    if (!access) return;
    if (!await assertFeature(access, res, 'naturalLanguageSearch')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'conversational_search', entityType: 'business_company', entityId: access.company._id, policy })) return;
    const actor = actorOptions(access, req);
    const result = await conversationalSearchService.executeNaturalLanguageSearch({
      companyId: access.company._id,
      userId: access.user._id,
      query: req.body?.query ?? req.body?.question,
      customerId: req.body?.customerId || null,
      teamId: actor.teamId,
      teamIds: actor.teamIds,
      isManager: actor.isManager,
      levels: actor.levels,
      policy,
      allowSemantic: req.body?.allowSemantic !== false,
      useAi: req.body?.useAi === true,
      timezoneOffsetMinutes: parseTimezoneOffsetMinutes(req.body?.timezoneOffsetMinutes ?? req.query.timezoneOffsetMinutes ?? req.get?.('x-timezone-offset')),
    });
    await emitOutboxEvent(buildOutboxEvent({
      eventType: 'ai.search.executed',
      aggregateId: access.company._id,
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.search.natural', intent: result.intent, resultsCount: result.results.length, complete: result.completeness?.complete === true },
    }));
    await logExperienceAudit(req, access, {
      action: 'conversational_search.query',
      entityType: 'ai_conversation',
      entityId: String(access.user._id),
      changedFields: ['intent', 'query'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.search);
  }
});

// ---------------------------------------------------------------------------
// Phase L — Enterprise Global Search
// ---------------------------------------------------------------------------

async function runGlobalSearch(req, res) {
  const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:search:global');
  if (!access) return;
  if (!await assertFeature(access, res, 'enterpriseSearch')) return;
  const policy = await resolvePolicy(access.company._id);
  if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'enterprise_search', entityType: 'business_company', entityId: access.company._id, policy })) return;
  const actor = actorOptions(access, req);
  const source = req.method === 'POST' ? (req.body || {}) : (req.query || {});
  const filters = {
    types: source.types || source.type,
    dateFrom: source.dateFrom,
    dateTo: source.dateTo,
    userId: source.userId,
    customerId: source.customerId,
    companyId: source.companyId || req.body?.companyId || req.query.companyId,
    project: source.project,
    priority: source.priority,
  };
  const result = await enterpriseSearchService.globalSearch({
    companyId: access.company._id,
    userId: access.user._id,
    query: source.query ?? source.q ?? '',
    filters,
    teamId: actor.teamId,
    teamIds: actor.teamIds,
    isManager: actor.isManager,
    levels: actor.levels,
    policy,
    limit: source.limit,
  });
  await emitOutboxEvent(buildOutboxEvent({
    eventType: 'ai.search.global_executed',
    aggregateId: access.company._id,
    companyId: access.company._id,
    actorId: access.user._id,
    data: { action: 'ai.search.global', total: result.total, returned: result.returned, filters: { types: result.filters.types } },
  }));
  await logExperienceAudit(req, access, {
    action: 'enterprise_search.query',
    entityType: 'business_company',
    entityId: access.company._id,
    changedFields: ['query'],
  });
  return res.json({ success: true, data: result });
}

router.get('/search/global', async (req, res) => {
  try {
    return await runGlobalSearch(req, res);
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.search);
  }
});

router.post('/search/global', async (req, res) => {
  try {
    return await runGlobalSearch(req, res);
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.search);
  }
});

// ---------------------------------------------------------------------------
// Phase E — Pre-meeting Assistant
// ---------------------------------------------------------------------------

async function runPrepareMeeting(req, res) {
  const resolved = await resolveMeetingAccess(req, res, 'ai:premeeting:read');
  if (!resolved) return;
  const { session, access } = resolved;
  if (!await assertFeature(access, res, 'preMeetingAssistant')) return;
  const policy = await resolvePolicy(access.company._id);
  if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'premeeting', resourceId: String(session._id), resourceType: 'meeting_session', entityType: 'meeting_session', entityId: String(session._id), meetingId: session._id, session, policy })) return;
  const actor = actorOptions(access, req);
  const executed = await meetingTransactionService.executeMeetingAction({
    action: 'ai.pre_meeting.prepare',
    work: async () => preMeetingAssistantService.prepareMeeting({
      companyId: access.company._id,
      userId: access.user._id,
      meetingId: session._id,
      customerId: session.customerId || req.body?.customerId || null,
      teamId: actor.teamId,
      teamIds: actor.teamIds,
      isManager: actor.isManager,
      levels: actor.levels,
      policy,
    }),
    event: (result) => buildOutboxEvent({
      eventType: 'ai.meeting.prepared',
      aggregateType: 'meeting',
      aggregateId: String(session._id),
      companyId: access.company._id,
      meetingId: session._id,
      actorId: access.user._id,
      data: { action: 'ai.pre_meeting.prepare', complete: result?.completeness?.complete === true, historyCount: result?.history?.length || 0 },
    }),
  });
  await logExperienceAudit(req, access, {
    action: 'premeeting.prepare',
    entityType: 'meeting_session',
    entityId: String(session._id),
    changedFields: [],
  });
  return res.json({ success: true, data: executed.result });
}

router.post('/meetings/:meetingId/prepare', async (req, res) => {
  try {
    return await runPrepareMeeting(req, res);
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.prepare);
  }
});

router.get('/meetings/:meetingId/prepare', async (req, res) => {
  try {
    return await runPrepareMeeting(req, res);
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.prepare);
  }
});

// ---------------------------------------------------------------------------
// Phase F — Post-meeting Assistant
// ---------------------------------------------------------------------------

router.post('/meetings/:meetingId/post-meeting', async (req, res) => {
  try {
    const resolved = await resolveMeetingAccess(req, res, 'ai:postmeeting:generate');
    if (!resolved) return;
    const { session, access } = resolved;
    if (!await assertFeature(access, res, 'postMeetingAssistant')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'postmeeting', resourceType: 'meeting_session', entityType: 'meeting_session', entityId: String(session._id), meetingId: session._id, session, policy })) return;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.post_meeting.generate',
      work: async () => postMeetingAssistantService.generatePostMeetingAssistant({
        companyId: access.company._id,
        userId: access.user._id,
        meetingId: session._id,
        language: req.body?.language || session.language || 'fr',
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.followup.generated',
        aggregateType: 'meeting',
        aggregateId: String(session._id),
        companyId: access.company._id,
        meetingId: session._id,
        actorId: access.user._id,
        data: { action: 'ai.post_meeting.generate', requiresValidation: true, externalSend: false, actionsCount: result?.actions?.length || 0, decisionsCount: result?.decisions?.length || 0 },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'postmeeting.generate',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: [],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.postMeeting);
  }
});

router.post('/meetings/:meetingId/follow-up/validate', async (req, res) => {
  try {
    const resolved = await resolveMeetingAccess(req, res, 'ai:postmeeting:validate');
    if (!resolved) return;
    const { session, access } = resolved;
    if (!await assertFeature(access, res, 'postMeetingAssistant')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'postmeeting', resourceType: 'meeting_session', entityType: 'meeting_session', entityId: String(session._id), meetingId: session._id, session, policy })) return;
    const channel = String(req.body?.channel || 'email').trim().toLowerCase();
    const approved = req.body?.approved;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.followup.validate',
      work: async (txSession) => postMeetingAssistantService.validateFollowUpDraft({
        companyId: access.company._id,
        userId: access.user._id,
        meetingId: session._id,
        channel,
        approved,
        session: txSession,
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.followup.validated',
        aggregateType: 'meeting',
        aggregateId: String(session._id),
        companyId: access.company._id,
        meetingId: session._id,
        actorId: access.user._id,
        data: { action: 'ai.followup.validate', channel, approved: approved === true, externalSendPerformed: false },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'postmeeting.validate',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: ['status'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.validate);
  }
});

// ---------------------------------------------------------------------------
// Phase G — Real-time AI Coach
// ---------------------------------------------------------------------------

router.post('/meetings/:meetingId/coach/suggestions', async (req, res) => {
  try {
    const resolved = await resolveMeetingAccess(req, res, 'ai:coach:use');
    if (!resolved) return;
    const { session, access } = resolved;
    if (!await assertFeature(access, res, 'realtimeCoach')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'realtime_coach', resourceType: 'meeting_session', entityType: 'meeting_session', entityId: String(session._id), meetingId: session._id, session, policy })) return;
    if (privacyPolicyService.isDbConnected()) {
      try {
        await privacyConsentService.verifyProcessing({
          companyId: access.company._id,
          meetingId: session._id,
          action: 'ai',
          session,
          req,
          actorId: access.user._id,
          resourceType: 'realtime_coach',
          resourceId: String(session._id),
          metadata: { feature: 'realtimeCoach' },
        });
      } catch (error) {
        return sendError(res, error, 'Coach IA bloqué par la politique de consentement.');
      }
    }
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.realtime_coach.suggest',
      work: async () => realTimeCoachService.generateRealtimeSuggestions({
        companyId: access.company._id,
        userId: access.user._id,
        meetingId: session._id,
        consentGranted: req.body?.consentGranted === true,
        consentConfirmed: req.body?.consentConfirmed === true,
        transcriptExcerpt: req.body?.transcriptExcerpt || '',
        section: req.body?.section || 'all',
        policy,
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.coach.suggestion',
        aggregateType: 'meeting',
        aggregateId: String(session._id),
        companyId: access.company._id,
        meetingId: session._id,
        actorId: access.user._id,
        data: { action: 'ai.coach.suggest', suggestionsCount: result?.suggestions?.length || 0, consentVerified: true },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'realtime_coach.suggest',
      entityType: 'meeting_session',
      entityId: String(session._id),
      changedFields: [],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.coach);
  }
});

// ---------------------------------------------------------------------------
// Phase H — Enterprise Memory
// ---------------------------------------------------------------------------

router.get('/memory', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'ai:memory:read');
    if (!access) return;
    if (!await assertFeature(access, res, 'enterpriseMemory')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'enterprise_memory', entityType: 'business_memory', entityId: access.company._id, policy })) return;
    const actor = actorOptions(access, req);
    const memories = await enterpriseMemoryService.listMemories({
      companyId: access.company._id,
      userId: access.user._id,
      teamId: actor.teamId,
      teamIds: actor.teamIds,
      isManager: actor.isManager,
      levels: actor.levels,
      customerId: req.query.customerId || null,
      kind: req.query.kind || '',
      limit: req.query.limit,
    });
    await logExperienceAudit(req, access, {
      action: 'enterprise_memory.read',
      entityType: 'business_memory',
      entityId: access.company._id,
      changedFields: ['memoryLevel'],
    });
    return res.json({
      success: true,
      data: {
        memories,
        count: memories.length,
        levels: enterpriseMemoryService.MEMORY_LEVELS,
        privacyNotice: 'Les mémoires personnelles sont limitées à leur propriétaire ; les mémoires d’équipe, d’entreprise et client respectent vos droits. Les contenus sensibles restent chiffrés au repos.',
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.get('/memory/levels', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'ai:memory:read');
    if (!access) return;
    if (!await assertFeature(access, res, 'enterpriseMemory')) return;
    const actor = actorOptions(access, req);
    const summary = await enterpriseMemoryService.summarizeLevels({
      companyId: access.company._id,
      userId: access.user._id,
      teamId: actor.teamId,
      teamIds: actor.teamIds,
      isManager: actor.isManager,
    });
    await logExperienceAudit(req, access, {
      action: 'enterprise_memory.read',
      entityType: 'business_memory',
      entityId: access.company._id,
      changedFields: ['memoryLevel'],
    });
    return res.json({ success: true, data: summary });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.post('/memory', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:memory:manage');
    if (!access) return;
    if (!await assertFeature(access, res, 'enterpriseMemory')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'enterprise_memory', entityType: 'business_memory', entityId: access.company._id, policy })) return;
    const actor = actorOptions(access, req, { defaultTeamId: req.body?.teamId || '' });
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.memory.create',
      work: async (txSession) => enterpriseMemoryService.createMemory({
        companyId: access.company._id,
        userId: access.user._id,
        input: { ...(req.body || {}), teamId: req.body?.teamId || actor.teamId || actor.defaultTeamId || '' },
        policy,
        session: txSession,
        access,
      }),
      event: (result) => {
        if (result?.deduplicated) return null;
        const memoryId = String(result?.memory?._id || result?.memory?.id || '');
        return buildOutboxEvent({
          eventType: 'ai.memory.created',
          aggregateType: 'business_memory',
          aggregateId: memoryId || `${access.company._id}:${Date.now()}`,
          companyId: access.company._id,
          actorId: access.user._id,
          data: { action: 'ai.memory.create', memoryLevel: result?.memory?.memoryLevel || 'company', sensitive: Boolean(result?.memory?.sensitive), encrypted: Boolean(result?.memory?.encrypted), customerId: result?.memory?.customerId || null },
        });
      },
    });
    await logExperienceAudit(req, access, {
      action: 'enterprise_memory.create',
      entityType: 'business_memory',
      entityId: String(executed.result?.memory?._id || executed.result?.memory?.id || access.company._id),
      changedFields: ['memoryLevel', 'kind', 'sensitive', 'title'],
    });
    return res.status(executed.result?.deduplicated ? 200 : 201).json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.patch('/memory/:memoryId', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:memory:manage');
    if (!access) return;
    if (!await assertFeature(access, res, 'enterpriseMemory')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'enterprise_memory', entityType: 'business_memory', entityId: req.params.memoryId, policy })) return;
    const actor = actorOptions(access, req);
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.memory.update',
      work: async (txSession) => enterpriseMemoryService.updateMemory({
        companyId: access.company._id,
        memoryId: req.params.memoryId,
        userId: access.user._id,
        patch: req.body || {},
        models: {},
        policy,
        session: txSession,
        teamId: actor.teamId,
        teamIds: actor.teamIds,
        isManager: actor.isManager,
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.memory.updated',
        aggregateType: 'business_memory',
        aggregateId: String(req.params.memoryId),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.memory.update', updatedFields: result?.updatedFields || [] },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'enterprise_memory.update',
      entityType: 'business_memory',
      entityId: String(req.params.memoryId),
      changedFields: executed.result?.updatedFields || [],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.delete('/memory/:memoryId', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId || req.body?.companyId, 'ai:memory:manage');
    if (!access) return;
    if (!await assertFeature(access, res, 'enterpriseMemory')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'enterprise_memory', entityType: 'business_memory', entityId: req.params.memoryId, policy })) return;
    const actor = actorOptions(access, req);
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.memory.archive',
      work: async (txSession) => enterpriseMemoryService.archiveMemory({
        companyId: access.company._id,
        memoryId: req.params.memoryId,
        userId: access.user._id,
        session: txSession,
        teamId: actor.teamId,
        teamIds: actor.teamIds,
        isManager: actor.isManager,
      }),
      event: buildOutboxEvent({
        eventType: 'ai.memory.archived',
        aggregateType: 'business_memory',
        aggregateId: String(req.params.memoryId),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.memory.archive' },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'enterprise_memory.archive',
      entityType: 'business_memory',
      entityId: String(req.params.memoryId),
      changedFields: ['status'],
    });
    return res.json({ success: true, data: { memory: executed.result } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

// ---------------------------------------------------------------------------
// Phase I — Smart Automation
// ---------------------------------------------------------------------------

router.get('/automations', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'ai:automations:manage');
    if (!access) return;
    if (!await assertFeature(access, res, 'smartAutomation')) return;
    const rules = await smartAutomationService.listRules({ companyId: access.company._id, userId: access.user._id });
    const runs = await smartAutomationService.listAutomationRuns({ companyId: access.company._id, userId: access.user._id, limit: 20 });
    await logExperienceAudit(req, access, {
      action: 'ai_automation.list',
      entityType: 'ai_automation',
      entityId: access.company._id,
      changedFields: ['automationType'],
    });
    return res.json({
      success: true,
      data: {
        rules,
        runs,
        defaults: smartAutomationService.DEFAULT_RULES,
        notice: 'Les automatisations restent désactivées tant que vous ne les approuvez pas explicitement, sauf configuration explicite de l’entreprise. Les envois externes ne sont jamais automatiques.',
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.automation);
  }
});

router.post('/automations', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:automations:manage');
    if (!access) return;
    if (!await assertFeature(access, res, 'smartAutomation')) return;
    const type = req.body?.type;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.automation.configure',
      work: async (txSession) => smartAutomationService.configureRule({
        companyId: access.company._id,
        userId: access.user._id,
        type,
        settings: req.body?.settings,
        label: req.body?.label,
        session: txSession,
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.automation.configured',
        aggregateType: 'ai_automation',
        aggregateId: String(result?.rule?.id || `${access.company._id}:${access.user._id}:${result?.rule?.type || type}`),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.automation.configure', automationType: result?.rule?.type || type, approvalStatus: 'pending' },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'ai_automation.configure',
      entityType: 'ai_automation',
      entityId: String(executed.result?.rule?.id || access.company._id),
      changedFields: ['automationType', 'approvalStatus'],
    });
    return res.status(201).json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.automation);
  }
});

async function runAutomationApproval(req, res, approved) {
  const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:automations:manage');
  if (!access) return;
  if (!await assertFeature(access, res, 'smartAutomation')) return;
  const type = req.params.type || req.body?.type;
  const executed = await meetingTransactionService.executeMeetingAction({
    action: approved ? 'ai.automation.approve' : 'ai.automation.reject',
    work: async (txSession) => smartAutomationService.approveRule({
      companyId: access.company._id,
      userId: access.user._id,
      type,
      approved,
      session: txSession,
    }),
    event: (result) => buildOutboxEvent({
      eventType: approved ? 'ai.automation.approved' : 'ai.automation.rejected',
      aggregateType: 'ai_automation',
      aggregateId: String(result?.rule?.id || `${access.company._id}:${access.user._id}:${result?.rule?.type || type}`),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: approved ? 'ai.automation.approve' : 'ai.automation.reject', automationType: result?.rule?.type || type, active: approved === true },
    }),
  });
  await logExperienceAudit(req, access, {
    action: approved ? 'ai_automation.approve' : 'ai_automation.reject',
    entityType: 'ai_automation',
    entityId: String(executed.result?.rule?.id || access.company._id),
    changedFields: ['approvalStatus', 'enabled'],
  });
  return res.json({ success: true, data: executed.result });
}

router.post('/automations/:type/approve', async (req, res) => {
  try {
    return await runAutomationApproval(req, res, true);
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.automation);
  }
});

router.post('/automations/:type/reject', async (req, res) => {
  try {
    return await runAutomationApproval(req, res, false);
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.automation);
  }
});

router.post('/automations/company-config', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:automations:manage');
    if (!access) return;
    if (!await assertFeature(access, res, 'smartAutomation')) return;
    const permissions = Array.isArray(access.role?.permissions) ? access.role.permissions : [];
    if (!access.isOwner && !permissions.includes('meetings:settings:manage')) {
      return res.status(403).json({ error: 'Seul le propriétaire ou un rôle autorisé à gérer les réglages peut configurer les automatisations de l’entreprise.' });
    }
    const type = req.body?.type;
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.automation.company_config',
      work: async (txSession) => smartAutomationService.configureCompanyRule({
        companyId: access.company._id,
        actorId: access.user._id,
        type,
        enabled: req.body?.enabled === true,
        explicitCompanyApproval: req.body?.explicitCompanyApproval === true,
        settings: req.body?.settings,
        session: txSession,
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.automation.configured',
        aggregateType: 'ai_automation',
        aggregateId: String(result?.rule?.id || `${access.company._id}:company:${result?.rule?.type || type}`),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.automation.company_config', automationType: result?.rule?.type || type, companyConfigured: result?.companyConfigured === true, active: result?.active === true },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'ai_automation.company_config',
      entityType: 'ai_automation',
      entityId: String(executed.result?.rule?.id || access.company._id),
      changedFields: ['automationType', 'approvalStatus', 'enabled'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.automation);
  }
});

router.post('/automations/:type/run', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.body?.companyId || req.query.companyId, 'ai:automations:manage');
    if (!access) return;
    if (!await assertFeature(access, res, 'smartAutomation')) return;
    const type = req.params.type;
    const idempotencyKey = idempotencyKeyFrom(req) || req.body?.idempotencyKey || '';
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.automation.run',
      work: async (txSession) => smartAutomationService.runAutomation({
        companyId: access.company._id,
        userId: access.user._id,
        type,
        input: req.body?.input || {},
        session: txSession,
        idempotencyKey,
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.automation.executed',
        aggregateType: 'ai_automation_run',
        aggregateId: String(result?.run?._id || `${access.company._id}:${type}`),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.automation.run', automationType: type, executed: result?.executed === true, requiresApproval: result?.requiresApproval === true, appliedCount: result?.run?.appliedCount || 0, externalSendPerformed: false },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'ai_automation.run',
      entityType: 'ai_automation_run',
      entityId: String(executed.result?.run?._id || access.company._id),
      changedFields: ['automationType', 'status'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.automation);
  }
});

// ---------------------------------------------------------------------------
// Phase J — Executive Analytics
// ---------------------------------------------------------------------------

router.get('/analytics/executive', async (req, res) => {
  try {
    const access = await resolveAccess(req, res, req.query.companyId, 'ai:analytics:read');
    if (!access) return;
    if (!await assertFeature(access, res, 'executiveAnalytics')) return;
    const policy = await resolvePolicy(access.company._id);
    if (!await authorizePrivacy(req, res, access, { action: 'summary.read', resourceType: 'executive_analytics', entityType: 'business_company', entityId: access.company._id, policy })) return;
    const actor = actorOptions(access, req);
    const executed = await meetingTransactionService.executeMeetingAction({
      action: 'ai.executive_analytics.view',
      work: async () => executiveAnalyticsService.buildExecutiveAnalytics({
        companyId: access.company._id,
        userId: access.user._id,
        scope: req.query.scope || 'company',
        period: req.query.period,
        periodDays: req.query.periodDays,
        from: req.query.from,
        to: req.query.to,
        teamMemberIds: actor.teamIds.length ? actor.teamIds : undefined,
        teamId: actor.teamId,
        timezoneOffsetMinutes: parseTimezoneOffsetMinutes(req.query.timezoneOffsetMinutes ?? req.get?.('x-timezone-offset')),
        isManager: actor.isManager,
        isOwner: actor.isOwner,
        access,
      }),
      event: (result) => buildOutboxEvent({
        eventType: 'ai.analytics.viewed',
        aggregateId: access.company._id,
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.analytics.view', scope: result?.scope || 'company', periodDays: result?.period?.days || 30 },
      }),
    });
    await logExperienceAudit(req, access, {
      action: 'executive_analytics.view',
      entityType: 'business_company',
      entityId: access.company._id,
      changedFields: ['scopeType'],
    });
    return res.json({ success: true, data: executed.result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.analytics);
  }
});

module.exports = router;
