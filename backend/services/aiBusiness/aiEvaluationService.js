const {
  clamp, createRecord, invalidInput, isValidObjectId, normalizeNow, requireObjectId,
  resolveModels, round, safeFindLean, toPlain, truncate,
} = require('./phase5Core');

const FEEDBACK_VERDICTS = Object.freeze(['accepted', 'rejected', 'corrected', 'helpful', 'not_helpful', 'neutral']);
const FEEDBACK_ENTITY_TYPES = Object.freeze(['summary', 'action', 'meeting', 'document', 'email_draft', 'workflow', 'rag_answer', 'copilot', 'search', 'memory', 'feedback']);
const SUMMARY_LIKE_TYPES = new Set(['summary', 'rag_answer', 'copilot', 'search', 'meeting']);
const POSITIVE_VERDICTS = new Set(['accepted', 'helpful']);
const NEGATIVE_VERDICTS = new Set(['rejected', 'not_helpful']);

function normalizeVerdict(value) {
  const verdict = String(value || '').trim().toLowerCase();
  if (!FEEDBACK_VERDICTS.includes(verdict)) {
    throw invalidInput(`Verdict de feedback invalide. Valeurs acceptées : ${FEEDBACK_VERDICTS.join(', ')}.`, 'INVALID_FEEDBACK_VERDICT');
  }
  return verdict;
}

function normalizeEntityType(value) {
  const type = String(value || 'feedback').trim().toLowerCase();
  if (!FEEDBACK_ENTITY_TYPES.includes(type)) return 'feedback';
  return type;
}

function normalizeRating(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.max(1, Math.min(5, Math.round(number)));
}

async function recordFeedback({
  companyId, userId = null, entityType = 'feedback', entityId = '', actionType = '',
  verdict = 'neutral', rating = null, reason = '', correction = '', signals = {}, metadata = {},
  models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const data = {
    companyId: normalizedCompanyId,
    userId: userId && isValidObjectId(userId) ? String(userId) : null,
    entityType: normalizeEntityType(entityType),
    entityId: truncate(entityId, 120),
    actionType: truncate(actionType, 60),
    verdict: normalizeVerdict(verdict),
    rating: normalizeRating(rating),
    reason: truncate(reason, 500),
    correction: truncate(correction, 4000),
    signals: signals && typeof signals === 'object' && !Array.isArray(signals) ? { ...signals } : {},
    learned: false,
    metadata: metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? { ...metadata } : {},
    createdAt: at,
    updatedAt: at,
  };
  const created = await createRecord(M.AIFeedback, data);
  const plain = toPlain(created) || { ...data, _id: null };
  return {
    ...plain,
    _id: plain._id ? String(plain._id) : null,
    companyId: plain.companyId ? String(plain.companyId) : normalizedCompanyId,
    userId: plain.userId ? String(plain.userId) : null,
  };
}

async function listFeedback({ companyId, verdict = '', entityType = '', limit = 100, models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const filter = { companyId: normalizedCompanyId };
  if (verdict && FEEDBACK_VERDICTS.includes(String(verdict))) filter.verdict = String(verdict);
  if (entityType && FEEDBACK_ENTITY_TYPES.includes(String(entityType))) filter.entityType = String(entityType);
  const rows = await safeFindLean(M.AIFeedback, filter, { sort: { createdAt: -1 }, limit: Math.min(Math.max(Number(limit) || 100, 1), 300) });
  return rows
    .filter((row) => String(row.companyId) === normalizedCompanyId)
    .map((row) => ({
      ...row,
      _id: row._id ? String(row._id) : null,
      companyId: row.companyId ? String(row.companyId) : normalizedCompanyId,
      userId: row.userId ? String(row.userId) : null,
    }));
}

function gradeFor(score) {
  const value = Number(score) || 0;
  if (value >= 85) return 'excellent';
  if (value >= 70) return 'good';
  if (value >= 50) return 'medium';
  return 'poor';
}

function computeMetrics({ feedback = [], actions = [] } = {}) {
  const totalFeedback = feedback.length;
  const totalActions = actions.length;
  const verdictCounts = { accepted: 0, rejected: 0, corrected: 0, helpful: 0, not_helpful: 0, neutral: 0 };
  let positiveSummary = 0;
  let summarySample = 0;
  let corrections = 0;
  let refusals = 0;
  let feedbackErrors = 0;
  let actionPositive = 0;
  let actionNegative = 0;
  for (const item of feedback) {
    const verdict = String(item.verdict || 'neutral');
    if (verdictCounts[verdict] !== undefined) verdictCounts[verdict] += 1;
    const signals = item.signals && typeof item.signals === 'object' ? item.signals : {};
    if (verdict === 'corrected' || (typeof item.correction === 'string' && item.correction.trim())) corrections += 1;
    if (signals.refused === true || /refus|rejet|impossible|cannot|policy/i.test(String(item.reason || ''))) refusals += 1;
    if (signals.error === true || Number(signals.errors || 0) > 0) feedbackErrors += 1;
    if (POSITIVE_VERDICTS.has(verdict)) actionPositive += 1;
    if (NEGATIVE_VERDICTS.has(verdict)) actionNegative += 1;
    if (SUMMARY_LIKE_TYPES.has(String(item.entityType || ''))) {
      summarySample += 1;
      if (POSITIVE_VERDICTS.has(verdict) && verdict !== 'corrected') positiveSummary += 1;
      else if (verdict === 'corrected' && !item.correction) positiveSummary += 1;
    }
  }
  let actionsCompleted = 0;
  let actionsFailed = 0;
  for (const action of actions) {
    const status = String(action.status || '');
    if (status === 'completed') actionsCompleted += 1;
    else if (status === 'failed') actionsFailed += 1;
    if (action.error || action.failureReason) feedbackErrors += 1;
  }
  const sampleSize = totalFeedback + totalActions;
  const summaryPrecision = summarySample > 0
    ? round((positiveSummary / summarySample) * 100, 1)
    : (totalActions > 0 ? round((actionsCompleted / totalActions) * 100, 1) : 0);
  const actionDenominator = actionsCompleted + actionsFailed;
  const actionQuality = actionDenominator > 0
    ? round(((actionsCompleted + actionPositive * 0.5) / (actionDenominator + actionPositive + actionNegative * 0.5)) * 100, 1)
    : (totalFeedback > 0 ? round((actionPositive / totalFeedback) * 100, 1) : 0);
  const errorBase = Math.max(1, totalActions + totalFeedback);
  const errorRate = round(clamp((feedbackErrors + actionsFailed) / errorBase, 0, 1, 0) * 100, 1);
  const refusalRate = round(clamp(refusals / Math.max(1, totalFeedback), 0, 1, 0) * 100, 1);
  const humanCorrectionRate = round(clamp(corrections / Math.max(1, totalFeedback), 0, 1, 0) * 100, 1);
  const overallScore = sampleSize > 0
    ? round(clamp(
      summaryPrecision * 0.3
      + actionQuality * 0.3
      + (100 - errorRate) * 0.2
      + (100 - refusalRate) * 0.1
      + (100 - humanCorrectionRate) * 0.1,
      0, 100, 0,
    ), 1)
    : 0;
  return {
    summaryPrecision,
    actionQuality,
    errorRate,
    refusalRate,
    humanCorrectionRate,
    overallScore,
    grade: gradeFor(overallScore),
    sampleSize,
    details: {
      feedbackCount: totalFeedback,
      actionCount: totalActions,
      actionsCompleted,
      actionsFailed,
      positives: actionPositive,
      negatives: actionNegative,
      corrections,
      refusals,
      verdicts: verdictCounts,
    },
  };
}

async function evaluateAIQuality({
  companyId, userId = null, entityType = 'global', entityId = '', periodDays = 30,
  models = {}, now = new Date(), persist = true,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const days = Math.min(Math.max(Math.round(Number(periodDays) || 30), 1), 365);
  const since = new Date(at.getTime() - days * 86400000);
  const rawFeedback = await safeFindLean(M.AIFeedback, { companyId: normalizedCompanyId }, { limit: 1000 });
  const rawActions = await safeFindLean(M.AIAgentAction, { companyId: normalizedCompanyId }, { limit: 1000 });
  const inPeriod = (value) => {
    const time = new Date(value).getTime();
    return !Number.isFinite(time) || time >= since.getTime();
  };
  const feedback = rawFeedback.filter((item) => String(item.companyId) === normalizedCompanyId && inPeriod(item.createdAt));
  const actions = rawActions.filter((item) => String(item.companyId) === normalizedCompanyId && inPeriod(item.createdAt || item.updatedAt));
  const metrics = computeMetrics({ feedback, actions });
  const scoreData = {
    companyId: normalizedCompanyId,
    entityType: FEEDBACK_ENTITY_TYPES.includes(String(entityType)) || String(entityType) === 'global' ? String(entityType) : 'global',
    entityId: truncate(entityId, 120),
    periodDays: days,
    ...metrics,
    evaluatedBy: userId && isValidObjectId(userId) ? String(userId) : null,
    evaluatedAt: at,
  };
  let saved = null;
  if (persist && M.AIQualityScore) {
    try {
      const created = await createRecord(M.AIQualityScore, scoreData);
      saved = toPlain(created) || { ...scoreData, _id: null };
    } catch (_) {
      saved = null;
    }
  }
  return {
    companyId: normalizedCompanyId,
    period: { days, from: since.toISOString(), to: at.toISOString() },
    ...metrics,
    scoreId: saved?._id ? String(saved._id) : null,
    persisted: Boolean(saved),
    evaluatedAt: at.toISOString(),
  };
}

const evaluateQuality = evaluateAIQuality;

async function getQualityScores({ companyId, limit = 30, models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const rows = await safeFindLean(M.AIQualityScore, { companyId: normalizedCompanyId }, { sort: { evaluatedAt: -1 }, limit: Math.min(Math.max(Number(limit) || 30, 1), 100) });
  return rows
    .filter((row) => String(row.companyId) === normalizedCompanyId)
    .map((row) => ({
      ...row,
      _id: row._id ? String(row._id) : null,
      companyId: row.companyId ? String(row.companyId) : normalizedCompanyId,
    }));
}

async function getLatestQualityScore({ companyId, models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const rows = await safeFindLean(M.AIQualityScore, { companyId: normalizedCompanyId, entityType: 'global' }, { sort: { evaluatedAt: -1 }, limit: 1 });
  const row = rows[0];
  return row ? { ...row, _id: row._id ? String(row._id) : null } : null;
}

module.exports = {
  FEEDBACK_ENTITY_TYPES,
  FEEDBACK_VERDICTS,
  computeMetrics,
  evaluateAIQuality,
  evaluateQuality,
  getLatestQualityScore,
  getQualityScores,
  gradeFor,
  listFeedback,
  normalizeEntityType,
  normalizeVerdict,
  recordFeedback,
};
