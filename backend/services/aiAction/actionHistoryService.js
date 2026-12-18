const {
  ACTION_STATUSES,
  ACTION_TIME_SAVED_MINUTES,
  ACTION_TYPES,
  findOneLean,
  normalizeActionType,
  normalizeNow,
  parseDate,
  requireObjectId,
  resolveModels,
  safeFindLean,
  serializeAction,
  toPlain,
} = require('./actionCore');

async function listPendingActions({
  companyId,
  userId = null,
  limit = 50,
  models = {},
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const filter = {
    companyId: normalizedCompanyId,
    status: { $in: ['pending', 'waiting_approval'] },
  };
  if (userId) filter.userId = String(userId);
  const rows = await safeFindLean(M.AIAgentAction, filter, {
    sort: { scheduledAt: 1, createdAt: 1 },
    limit: Math.min(Math.max(Number(limit) || 50, 1), 200),
  });
  return rows.map(toPlain).filter((action) => ['pending', 'waiting_approval'].includes(action.status)).map(serializeAction);
}

async function getActionHistory({
  companyId,
  userId = null,
  status = '',
  actionType = '',
  dateFrom = null,
  dateTo = null,
  limit = 50,
  offset = 0,
  models = {},
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const filter = { companyId: normalizedCompanyId };
  if (userId) filter.userId = String(userId);
  const normalizedStatus = String(status || '').trim().toLowerCase();
  if (ACTION_STATUSES.includes(normalizedStatus)) filter.status = normalizedStatus;
  const normalizedType = String(actionType || '').trim().toLowerCase();
  if (ACTION_TYPES.includes(normalizedType)) filter.actionType = normalizeActionType(normalizedType);
  if (dateFrom || dateTo) {
    const range = {};
    const from = parseDate(dateFrom, null);
    const to = parseDate(dateTo, null);
    if (from) range.$gte = from;
    if (to) range.$lte = to;
    if (Object.keys(range).length) filter.createdAt = range;
  }
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const safeOffset = Math.max(0, Number(offset) || 0);
  const rows = await safeFindLean(M.AIAgentAction, filter, {
    sort: { createdAt: -1 },
    skip: safeOffset,
    limit: safeLimit + 20,
  });
  let actions = rows.map(toPlain);
  actions = actions.filter((action) => {
    if (String(action.companyId) !== normalizedCompanyId) return false;
    if (userId && String(action.userId) !== String(userId)) return false;
    if (filter.status && action.status !== filter.status) return false;
    if (filter.actionType && action.actionType !== filter.actionType) return false;
    if (filter.createdAt) {
      const created = new Date(action.createdAt || 0).getTime();
      if (range.$gte && created < range.$gte.getTime()) return false;
      if (range.$lte && created > range.$lte.getTime()) return false;
    }
    return true;
  }).map(serializeAction).slice(safeOffset, safeOffset + safeLimit);
  return {
    actions,
    count: actions.length,
    limit: safeLimit,
    offset: safeOffset,
  };
}

async function getActionTimeline({ companyId, actionId, models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedActionId = requireObjectId(actionId, 'L’action');
  const M = resolveModels(models);
  const action = await findOneLean(M.AIAgentAction, { _id: normalizedActionId, companyId: normalizedCompanyId });
  if (!action) {
    const error = new Error('Action IA introuvable.');
    error.status = 404;
    error.code = 'AI_ACTION_NOT_FOUND';
    throw error;
  }
  const plain = toPlain(action);
  return {
    action: serializeAction(plain),
    timeline: Array.isArray(plain.history) ? plain.history : [],
  };
}

function getActionTimeSavedMinutes(action) {
  const type = action?.actionType;
  return Number(ACTION_TIME_SAVED_MINUTES[type] || 0);
}

async function getActionAnalytics({
  companyId,
  userId = null,
  periodDays = 30,
  models = {},
  now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const days = Math.min(365, Math.max(1, Number(periodDays) || 30));
  const since = new Date(at.getTime() - days * 86400000);
  const filter = { companyId: normalizedCompanyId };
  if (userId) filter.userId = String(userId);
  const rows = await safeFindLean(M.AIAgentAction, filter, { sort: { createdAt: -1 }, limit: 500 });
  const actions = rows.map(toPlain).filter((action) => {
    if (String(action.companyId) !== normalizedCompanyId) return false;
    if (userId && String(action.userId) !== String(userId)) return false;
    const created = new Date(action.createdAt || action.updatedAt || 0).getTime();
    return !created || created >= since.getTime();
  });

  const counts = {
    proposed: actions.length,
    accepted: 0,
    refused: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    rolledBack: 0,
    waitingApproval: 0,
    approved: 0,
    executing: 0,
  };
  const byType = {};
  let timeSavedMinutes = 0;
  let aiCostUsd = 0;
  let errors = 0;
  let approvalTimeTotalMs = 0;
  let approvalTimeSamples = 0;
  let rollbackCount = 0;

  for (const action of actions) {
    const status = action.status || 'pending';
    if (status === 'waiting_approval' || status === 'pending') counts.waitingApproval += 1;
    if (status === 'approved' || status === 'executing' || status === 'completed') counts.approved += 1;
    if (status === 'completed' || status === 'rolled_back') counts.accepted += 1;
    if (status === 'completed') counts.completed += 1;
    if (status === 'rolled_back') { counts.completed += 1; counts.rolledBack += 1; rollbackCount += 1; }
    if (status === 'failed') { counts.failed += 1; errors += 1; }
    if (status === 'cancelled') {
      counts.refused += 1;
      counts.cancelled += 1;
      counts.accepted = Math.max(0, counts.accepted - 0);
      if (action.rejectedBy || action.metadata?.rejected) counts.refused += 0;
    }
    if (status === 'executing') counts.executing += 1;
    const acceptedNow = ['approved', 'executing', 'completed', 'rolled_back'].includes(status);
    if (acceptedNow) timeSavedMinutes += getActionTimeSavedMinutes(action);
    aiCostUsd += Number(action.metadata?.aiCostUsd || 0);
    if (action.approvedAt && action.createdAt) {
      const delay = new Date(action.approvedAt).getTime() - new Date(action.createdAt).getTime();
      if (delay >= 0) { approvalTimeTotalMs += delay; approvalTimeSamples += 1; }
    }
    const type = action.actionType || 'unknown';
    if (!byType[type]) byType[type] = { proposed: 0, completed: 0, failed: 0, refused: 0, rolledBack: 0 };
    byType[type].proposed += 1;
    if (status === 'completed') byType[type].completed += 1;
    if (status === 'failed') byType[type].failed += 1;
    if (status === 'cancelled') byType[type].refused += 1;
    if (status === 'rolled_back') { byType[type].rolledBack += 1; byType[type].completed += 1; }
  }

  const approvedOrRefused = counts.accepted + counts.refused;
  return {
    companyId: normalizedCompanyId,
    userId: userId ? String(userId) : null,
    periodDays: days,
    from: since.toISOString(),
    to: at.toISOString(),
    proposed: counts.proposed,
    accepted: counts.accepted,
    refused: counts.refused,
    waitingApproval: counts.waitingApproval,
    approved: counts.approved,
    executing: counts.executing,
    completed: counts.completed,
    failed: counts.failed,
    cancelled: counts.cancelled,
    rolledBack: rollbackCount,
    errors,
    aiCostUsd: Math.round(aiCostUsd * 1000000) / 1000000,
    timeSavedMinutes,
    timeSavedHours: Math.round((timeSavedMinutes / 60) * 10) / 10,
    approvalRate: approvedOrRefused ? Math.round((counts.accepted / approvedOrRefused) * 100) : 0,
    refusalRate: approvedOrRefused ? Math.round((counts.refused / approvedOrRefused) * 100) : 0,
    averageApprovalTimeMs: approvalTimeSamples ? Math.round(approvalTimeTotalMs / approvalTimeSamples) : 0,
    byType,
    estimated: true,
    note: 'Le temps économisé est une estimation par type d’action. Les coûts IA proviennent des métadonnées d’action disponibles.',
    generatedAt: at.toISOString(),
  };
}

module.exports = {
  getActionAnalytics,
  getActionHistory,
  getActionTimeSavedMinutes,
  getActionTimeline,
  listPendingActions,
};
