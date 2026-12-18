const {
  appendHistory,
  invalidInput,
  isValidObjectId,
  normalizeNow,
  parseDate,
  requireObjectId,
  resolveModels,
  safeFindOneLean,
  serializeAction,
  updateActionRecord,
} = require('./actionCore');
const actionPlannerService = require('./actionPlannerService');

async function loadAction({ companyId, actionId, models = {} }) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedActionId = requireObjectId(actionId, 'L’action');
  const M = resolveModels(models);
  const action = await safeFindOneLean(M.AIAgentAction, { _id: normalizedActionId, companyId: normalizedCompanyId });
  if (!action) {
    const error = new Error('Action IA introuvable.');
    error.status = 404;
    error.code = 'AI_ACTION_NOT_FOUND';
    throw error;
  }
  return { action, M, companyId: normalizedCompanyId, actionId: normalizedActionId };
}

function mergePayloadUpdates(action, updates) {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) return { ...(action.payload || {}) };
  return { ...(action.payload || {}), ...updates };
}

async function approveAction({
  companyId,
  actorId,
  actionId,
  payloadUpdates = null,
  modifications = null,
  note = '',
  models = {},
  now = new Date(),
  session = null,
} = {}) {
  const at = normalizeNow(now);
  const { action, M, companyId: cid, actionId: aid } = await loadAction({ companyId, actionId, models });
  if (action.status === 'approved') return { ...serializeAction(action), reused: true };
  if (!['waiting_approval', 'pending'].includes(action.status)) {
    const error = new Error(`Cette action ne peut pas être approuvée dans son état actuel (${action.status}).`);
    error.status = 409;
    error.code = 'AI_ACTION_INVALID_STATE';
    throw error;
  }
  const rawUpdates = modifications && typeof modifications === 'object' ? modifications : payloadUpdates;
  const mergedPayload = rawUpdates ? mergePayloadUpdates(action, rawUpdates) : (action.payload || {});
  const normalizedPayload = actionPlannerService.normalizeActionPayload(action.actionType, mergedPayload, {
    title: action.title,
    summary: action.summary,
    userId: action.userId || actorId,
    now: at,
    source: action.source,
    meetingId: action.meetingId,
  });
  const history = appendHistory(action, {
    at,
    by: actorId || null,
    action: 'approved',
    detail: { modified: Boolean(rawUpdates), note: String(note || '').slice(0, 200) },
  });
  const updated = await updateActionRecord(M.AIAgentAction, action, {
    session,
    set: {
      status: 'approved',
      approvalRequired: true,
      approvedBy: actorId || null,
      approvedAt: at,
      payload: normalizedPayload,
      history,
      lastError: '',
      nextRetryAt: null,
      updatedAt: at,
    },
  });
  return { ...serializeAction(updated), reused: false };
}

async function rejectAction({
  companyId,
  actorId,
  actionId,
  reason = '',
  models = {},
  now = new Date(),
  session = null,
} = {}) {
  const at = normalizeNow(now);
  const { action, M } = await loadAction({ companyId, actionId, models });
  if (action.status === 'cancelled') return { ...serializeAction(action), reused: true };
  if (['executing', 'completed', 'rolled_back'].includes(action.status)) {
    const error = new Error(`Cette action ne peut pas être refusée dans son état actuel (${action.status}).`);
    error.status = 409;
    error.code = 'AI_ACTION_INVALID_STATE';
    throw error;
  }
  const history = appendHistory(action, {
    at,
    by: actorId || null,
    action: 'rejected',
    detail: { reason: String(reason || '').slice(0, 300) },
  });
  const updated = await updateActionRecord(M.AIAgentAction, action, {
    session,
    set: {
      status: 'cancelled',
      rejectedBy: actorId || null,
      rejectedAt: at,
      cancelledAt: at,
      nextRetryAt: null,
      history,
      metadata: { ...(action.metadata || {}), rejectionReason: String(reason || '').slice(0, 300), rejected: true },
      updatedAt: at,
    },
  });
  return { ...serializeAction(updated), reused: false };
}

async function modifyAction({
  companyId,
  actorId,
  actionId,
  payloadUpdates = null,
  modifications = null,
  title = '',
  summary = '',
  scheduledAt = null,
  models = {},
  now = new Date(),
  session = null,
} = {}) {
  const at = normalizeNow(now);
  const { action, M } = await loadAction({ companyId, actionId, models });
  if (!['waiting_approval', 'pending'].includes(action.status)) {
    const error = new Error(`Cette action ne peut pas être modifiée dans son état actuel (${action.status}).`);
    error.status = 409;
    error.code = 'AI_ACTION_INVALID_STATE';
    throw error;
  }
  const rawUpdates = modifications && typeof modifications === 'object' ? modifications : payloadUpdates;
  if (!rawUpdates && !title && !summary && !scheduledAt) {
    throw invalidInput('Aucune modification fournie pour l’action.', 400, 'NO_ACTION_MODIFICATION');
  }
  const mergedPayload = rawUpdates ? mergePayloadUpdates(action, rawUpdates) : (action.payload || {});
  const normalizedTitle = title ? String(title).trim().slice(0, 160) : action.title;
  const normalizedSummary = summary ? String(summary).trim().slice(0, 1000) : action.summary;
  const normalizedPayload = actionPlannerService.normalizeActionPayload(action.actionType, mergedPayload, {
    title: normalizedTitle,
    summary: normalizedSummary,
    userId: action.userId || actorId,
    now: at,
    source: action.source,
    meetingId: action.meetingId,
  });
  const nextScheduledAt = scheduledAt ? parseDate(scheduledAt, null) : action.scheduledAt || null;
  const history = appendHistory(action, {
    at,
    by: actorId || null,
    action: 'modified',
    detail: { fields: Object.keys(rawUpdates || {}), titleChanged: Boolean(title), summaryChanged: Boolean(summary) },
  });
  const updated = await updateActionRecord(M.AIAgentAction, action, {
    session,
    set: {
      payload: normalizedPayload,
      title: normalizedTitle,
      summary: normalizedSummary,
      scheduledAt: nextScheduledAt,
      history,
      updatedAt: at,
    },
  });
  return { ...serializeAction(updated), reused: false };
}

async function postponeAction({
  companyId,
  actorId,
  actionId,
  until = null,
  reason = '',
  models = {},
  now = new Date(),
  session = null,
} = {}) {
  const at = normalizeNow(now);
  const untilDate = parseDate(until, null);
  if (!untilDate) throw invalidInput('Une date de report valide (until) est obligatoire.', 400, 'POSTPONE_DATE_REQUIRED');
  const { action, M } = await loadAction({ companyId, actionId, models });
  if (!['waiting_approval', 'pending', 'approved'].includes(action.status)) {
    const error = new Error(`Cette action ne peut pas être reportée dans son état actuel (${action.status}).`);
    error.status = 409;
    error.code = 'AI_ACTION_INVALID_STATE';
    throw error;
  }
  const history = appendHistory(action, {
    at,
    by: actorId || null,
    action: 'postponed',
    detail: { until: untilDate.toISOString(), reason: String(reason || '').slice(0, 200) },
  });
  const updated = await updateActionRecord(M.AIAgentAction, action, {
    session,
    inc: { postponeCount: 1 },
    set: {
      status: 'waiting_approval',
      approvalRequired: true,
      approvedBy: null,
      approvedAt: null,
      postponedUntil: untilDate,
      scheduledAt: untilDate,
      history,
      nextRetryAt: null,
      metadata: { ...(action.metadata || {}), postponeReason: String(reason || '').slice(0, 300) },
      updatedAt: at,
    },
  });
  return { ...serializeAction(updated), reused: false };
}

async function cancelAction({
  companyId,
  actorId,
  actionId,
  reason = '',
  models = {},
  now = new Date(),
  session = null,
} = {}) {
  const at = normalizeNow(now);
  const { action, M } = await loadAction({ companyId, actionId, models });
  if (action.status === 'cancelled') return { ...serializeAction(action), reused: true };
  if (['executing', 'completed', 'rolled_back'].includes(action.status)) {
    const error = new Error(`Cette action ne peut pas être annulée directement dans son état actuel (${action.status}). Utilisez le rollback si elle est terminée.`);
    error.status = 409;
    error.code = 'AI_ACTION_INVALID_STATE';
    throw error;
  }
  const history = appendHistory(action, {
    at,
    by: actorId || null,
    action: 'cancelled',
    detail: { reason: String(reason || '').slice(0, 300) },
  });
  const updated = await updateActionRecord(M.AIAgentAction, action, {
    session,
    set: {
      status: 'cancelled',
      cancelledAt: at,
      nextRetryAt: null,
      history,
      metadata: { ...(action.metadata || {}), cancelReason: String(reason || '').slice(0, 300) },
      updatedAt: at,
    },
  });
  return { ...serializeAction(updated), reused: false };
}

module.exports = {
  approveAction,
  cancelAction,
  loadAction,
  mergePayloadUpdates,
  modifyAction,
  postponeAction,
  rejectAction,
};
