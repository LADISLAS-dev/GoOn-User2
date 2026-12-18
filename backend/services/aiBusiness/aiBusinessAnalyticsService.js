const {
  asArray, clamp, countRecords, createRecord, hashText, normalizeNow, requireObjectId, resolveModels,
  round, safeFindLean, safeFindOneLean, toPlain, updateRecord,
} = require('./phase5Core');

const ANALYTICS_FEATURES = Object.freeze(['rag', 'copilot', 'memory', 'workflow', 'quality', 'analytics', 'actions', 'search', 'security', 'other']);
const PERIOD_DAYS = Object.freeze({ day: 1, week: 7, month: 30, quarter: 90 });
const DEFAULT_HOURLY_RATE_USD = 35;

function normalizeFeature(value) {
  const feature = String(value || 'other').trim().toLowerCase();
  return ANALYTICS_FEATURES.includes(feature) ? feature : 'other';
}

function periodKeyFor(date = new Date(), granularity = 'day') {
  const at = normalizeNow(date);
  const iso = at.toISOString();
  if (granularity === 'month') return iso.slice(0, 7);
  if (granularity === 'week') {
    const monday = new Date(at.getTime() - ((at.getUTCDay() + 6) % 7) * 86400000);
    return `week:${monday.toISOString().slice(0, 10)}`;
  }
  return iso.slice(0, 10);
}

function normalizePeriod({ periodDays, period, now = new Date() } = {}) {
  const at = normalizeNow(now);
  let days = Number(periodDays);
  if (!Number.isFinite(days) || days <= 0) {
    const key = String(period || 'month').toLowerCase();
    days = PERIOD_DAYS[key] || 30;
  }
  days = Math.min(Math.max(Math.round(days), 1), 365);
  return { days, start: new Date(at.getTime() - days * 86400000), end: at };
}

async function recordUsage({
  companyId, feature = 'other', userId = null, requests = 1, tokensInput = 0, tokensOutput = 0,
  costUsd = 0, timeSavedMinutes = 0, actionsProposed = 0, actionsAccepted = 0, errors = 0,
  metadata = {}, models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const normalizedFeature = normalizeFeature(feature);
  const periodKey = periodKeyFor(at);
  const increments = {
    requests: Math.max(0, Number(requests) || 0),
    tokensInput: Math.max(0, Number(tokensInput) || 0),
    tokensOutput: Math.max(0, Number(tokensOutput) || 0),
    costUsd: Math.max(0, Number(costUsd) || 0),
    timeSavedMinutes: Math.max(0, Number(timeSavedMinutes) || 0),
    actionsProposed: Math.max(0, Number(actionsProposed) || 0),
    actionsAccepted: Math.max(0, Number(actionsAccepted) || 0),
    errors: Math.max(0, Number(errors) || 0),
  };
  const set = {
    companyId: normalizedCompanyId,
    periodKey,
    date: at,
    feature: normalizedFeature,
    updatedAt: at,
  };
  const activeUserId = userId ? String(userId) : '';
  const filter = { companyId: normalizedCompanyId, periodKey, feature: normalizedFeature };
  let record = null;
  if (M.AIUsageAnalytics && typeof M.AIUsageAnalytics.findOneAndUpdate === 'function') {
    const update = { $set: set, $inc: increments };
    if (activeUserId) update.$addToSet = { activeUserIds: activeUserId };
    update.$setOnInsert = { metadata: metadata && typeof metadata === 'object' ? { ...metadata } : {} };
    try {
      const updated = await M.AIUsageAnalytics.findOneAndUpdate(filter, update, { new: true, upsert: true, setDefaultsOnInsert: true });
      record = toPlain(updated);
    } catch (error) {
      if (error?.code === 11000) {
        const duplicate = await safeFindOneLean(M.AIUsageAnalytics, filter);
        if (duplicate && typeof M.AIUsageAnalytics.findOneAndUpdate === 'function') {
          record = toPlain(await M.AIUsageAnalytics.findOneAndUpdate(filter, update, { new: true }));
        }
      } else {
        throw error;
      }
    }
  }
  if (!record) {
    record = {
      ...set,
      ...increments,
      activeUserIds: activeUserId ? [activeUserId] : [],
      metadata: metadata && typeof metadata === 'object' ? { ...metadata } : {},
    };
  }
  return {
    ...record,
    _id: record._id ? String(record._id) : null,
    companyId: normalizedCompanyId,
    feature: normalizedFeature,
    periodKey,
  };
}

async function recordRagUsage({ companyId, userId = null, result = null, models = {}, now = new Date() } = {}) {
  const cost = Number(result?.costUsd ?? result?.cost?.costUsd ?? 0) || 0;
  const tokensInput = Number(result?.tokensInputEstimate ?? result?.cost?.tokensInputEstimate ?? 0) || 0;
  const tokensOutput = Number(result?.tokensOutputEstimate ?? result?.cost?.tokensOutputEstimate ?? 0) || 0;
  return recordUsage({
    companyId,
    feature: 'rag',
    userId,
    requests: 1,
    tokensInput,
    tokensOutput,
    costUsd: cost,
    timeSavedMinutes: 5,
    actionsProposed: 0,
    errors: 0,
    metadata: { mode: result?.mode || 'keyword_fallback', confidence: result?.confidence || 0 },
    models,
    now,
  });
}

function buildInsightCandidates({ companyId, metrics, now }) {
  const candidates = [];
  if (metrics.costs.totalUsd > 0 && metrics.costs.totalUsd > metrics.costs.estimatedValueUsd) {
    candidates.push({
      category: 'risk',
      severity: 'high',
      title: 'Coût IA supérieur à la valeur estimée',
      summary: `Les coûts IA (${metrics.costs.totalUsd} USD) dépassent la valeur estimée du temps gagné (${metrics.costs.estimatedValueUsd} USD) sur la période.`,
      recommendation: 'Réduire les appels coûteux, augmenter le recours au mode local et vérifier les limites de coût.',
      confidence: 0.8,
      evidence: [`costUsd=${metrics.costs.totalUsd}`, `valueUsd=${metrics.costs.estimatedValueUsd}`],
    });
  }
  if (metrics.usage.errors > 0 && metrics.errorRate > 10) {
    candidates.push({
      category: 'risk',
      severity: metrics.errorRate > 25 ? 'critical' : 'medium',
      title: 'Taux d’erreur IA élevé',
      summary: `${metrics.usage.errors} erreur(s) IA détectée(s) sur la période (${metrics.errorRate}%).`,
      recommendation: 'Analyser les actions en échec et renforcer les validations avant exécution.',
      confidence: 0.85,
      evidence: [`errors=${metrics.usage.errors}`, `errorRate=${metrics.errorRate}`],
    });
  }
  if (metrics.timeSavedMinutes >= 30) {
    candidates.push({
      category: 'opportunity',
      severity: 'medium',
      title: 'Temps gagné grâce à l’IA',
      summary: `${metrics.timeSavedHours} heure(s) économisée(s) sur la période pour une valeur estimée de ${metrics.costs.estimatedValueUsd} USD.`,
      recommendation: 'Étendre les cas d’usage les plus rentables aux équipes qui utilisent encore peu l’IA.',
      confidence: 0.75,
      evidence: [`timeSavedMinutes=${metrics.timeSavedMinutes}`, `roi=${metrics.roi.net}`],
    });
  }
  if (metrics.aiActions.total > 0) {
    candidates.push({
      category: 'trend',
      severity: 'low',
      title: 'Activité des actions IA',
      summary: `${metrics.aiActions.total} action(s) IA sur la période, dont ${metrics.aiActions.completed} terminée(s) et ${metrics.aiActions.pending} en attente de validation.`,
      recommendation: 'Maintenir la validation humaine et suivre les actions en attente.',
      confidence: 0.7,
      evidence: [`actions=${metrics.aiActions.total}`, `pending=${metrics.aiActions.pending}`],
    });
  }
  if (metrics.adoption.activeUsers > 0) {
    candidates.push({
      category: 'trend',
      severity: 'low',
      title: 'Adoption de la plateforme IA',
      summary: `${metrics.adoption.activeUsers} utilisateur(s) actif(s) IA, taux d’adoption ${metrics.adoption.adoptionRate}%.`,
      recommendation: 'Partager les bonnes pratiques et former les utilisateurs inactifs.',
      confidence: 0.7,
      evidence: [`activeUsers=${metrics.adoption.activeUsers}`, `adoptionRate=${metrics.adoption.adoptionRate}`],
    });
  }
  return candidates.map((candidate) => ({
    ...candidate,
    companyId,
    generatedBy: 'aiBusinessAnalytics',
    status: 'new',
    fingerprint: hashText(`${companyId}:${candidate.category}:${candidate.title}`).slice(0, 40),
    expiresAt: new Date(normalizeNow(now).getTime() + 30 * 86400000),
  }));
}

async function persistInsights({ companyId, candidates = [], models = {}, now = new Date() } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const persisted = [];
  for (const candidate of candidates) {
    const existing = await safeFindOneLean(M.BusinessInsight, { companyId: normalizedCompanyId, fingerprint: candidate.fingerprint });
    if (existing && String(existing.companyId) === normalizedCompanyId) {
      try {
        const updated = await updateRecord(M.BusinessInsight, existing, {
          set: {
            severity: candidate.severity,
            summary: candidate.summary,
            recommendation: candidate.recommendation,
            confidence: candidate.confidence,
            evidence: candidate.evidence,
            expiresAt: candidate.expiresAt,
            metadata: { ...(existing.metadata || {}), refreshedAt: at.toISOString() },
          },
        });
        persisted.push({ ...toPlain(updated), _id: existing._id ? String(existing._id) : null, reused: true });
      } catch (_) {
        persisted.push({ ...existing, _id: existing._id ? String(existing._id) : null, reused: true });
      }
      continue;
    }
    try {
      const created = await createRecord(M.BusinessInsight, candidate);
      const plain = toPlain(created) || { ...candidate, _id: null };
      persisted.push({ ...plain, _id: plain._id ? String(plain._id) : null, reused: false });
    } catch (_) {
      persisted.push({ ...candidate, _id: null, reused: false });
    }
  }
  return persisted;
}

async function listInsights({ companyId, status = '', category = '', limit = 50, models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const filter = { companyId: normalizedCompanyId };
  if (status) filter.status = String(status);
  if (category) filter.category = String(category);
  const rows = await safeFindLean(M.BusinessInsight, filter, { sort: { createdAt: -1 }, limit: Math.min(Math.max(Number(limit) || 50, 1), 200) });
  return rows
    .filter((row) => String(row.companyId) === normalizedCompanyId)
    .map((row) => ({ ...row, _id: row._id ? String(row._id) : null }));
}

async function buildBusinessAnalytics({
  companyId, periodDays, period, models = {}, now = new Date(),
  hourlyRateUsd = DEFAULT_HOURLY_RATE_USD, persist = true,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const range = normalizePeriod({ periodDays, period, now: at });
  const rawUsage = await safeFindLean(M.AIUsageAnalytics, { companyId: normalizedCompanyId }, { limit: 2000 });
  const usageRows = rawUsage.filter((row) => {
    if (String(row.companyId) !== normalizedCompanyId) return false;
    const time = new Date(row.date || row.updatedAt || row.createdAt).getTime();
    return !Number.isFinite(time) || (time >= range.start.getTime() && time <= range.end.getTime());
  });
  const byFeature = {};
  const activeUserSet = new Set();
  const usageTotals = {
    requests: 0, tokensInput: 0, tokensOutput: 0, costUsd: 0, timeSavedMinutes: 0,
    actionsProposed: 0, actionsAccepted: 0, errors: 0,
  };
  for (const row of usageRows) {
    const feature = normalizeFeature(row.feature);
    if (!byFeature[feature]) {
      byFeature[feature] = { requests: 0, tokensInput: 0, tokensOutput: 0, costUsd: 0, timeSavedMinutes: 0, actionsProposed: 0, actionsAccepted: 0, errors: 0 };
    }
    for (const key of Object.keys(usageTotals)) {
      const value = Number(row[key]) || 0;
      usageTotals[key] += value;
      byFeature[feature][key] += value;
    }
    for (const userId of asArray(row.activeUserIds)) {
      if (userId) activeUserSet.add(String(userId));
    }
  }
  const rawActions = await safeFindLean(M.AIAgentAction, { companyId: normalizedCompanyId }, { limit: 1000 });
  const actions = rawActions.filter((action) => {
    if (String(action.companyId) !== normalizedCompanyId) return false;
    const time = new Date(action.createdAt || action.updatedAt).getTime();
    return !Number.isFinite(time) || (time >= range.start.getTime() && time <= range.end.getTime());
  });
  const actionStatus = { total: actions.length, completed: 0, pending: 0, failed: 0, cancelled: 0, rolledBack: 0 };
  for (const action of actions) {
    const status = String(action.status || '');
    if (status === 'completed') actionStatus.completed += 1;
    else if (status === 'failed') actionStatus.failed += 1;
    else if (status === 'cancelled' || status === 'rejected') actionStatus.cancelled += 1;
    else if (status === 'rolled_back') actionStatus.rolledBack += 1;
    else actionStatus.pending += 1;
  }
  let userCount = 0;
  try {
    if (M.Employee && M.Company) {
      const [employees, company] = await Promise.all([
        safeFindLean(M.Employee, { companyId: normalizedCompanyId, status: 'active' }, { limit: 1000 }),
        safeFindOneLean(M.Company, { _id: normalizedCompanyId }, { select: 'ownerId' }),
      ]);
      const userIds = new Set();
      if (company?.ownerId) userIds.add(String(company.ownerId));
      for (const employee of employees) {
        if (String(employee.companyId) === normalizedCompanyId && employee.userId) userIds.add(String(employee.userId));
      }
      userCount = userIds.size;
    } else {
      userCount = await countRecords(M.User, { companyId: normalizedCompanyId });
    }
  } catch (_) {
    userCount = 0;
  }
  const timeSavedMinutes = round(usageTotals.timeSavedMinutes + actionStatus.completed * 5, 1);
  const timeSavedHours = round(timeSavedMinutes / 60, 2);
  const costUsd = round(usageTotals.costUsd, 4);
  const hourlyRate = Math.max(0, Number(hourlyRateUsd) || DEFAULT_HOURLY_RATE_USD);
  const estimatedValueUsd = round((timeSavedMinutes / 60) * hourlyRate, 2);
  const netRoiUsd = round(estimatedValueUsd - costUsd, 2);
  const roiPercent = costUsd > 0 ? round(((estimatedValueUsd - costUsd) / costUsd) * 100, 1) : null;
  const requests = usageTotals.requests || actions.length;
  const errorRate = requests > 0 ? round(clamp((usageTotals.errors + actionStatus.failed) / requests, 0, 1, 0) * 100, 1) : 0;
  const activeUsers = activeUserSet.size;
  const adoptionRate = userCount > 0 ? round(clamp(activeUsers / userCount, 0, 1, 0) * 100, 1) : (activeUsers > 0 ? 100 : 0);
  const proposed = usageTotals.actionsProposed || actionStatus.total;
  const accepted = usageTotals.actionsAccepted || actionStatus.completed;
  const acceptanceRate = proposed > 0 ? round(clamp(accepted / proposed, 0, 1, 0) * 100, 1) : 0;
  const metrics = {
    usage: {
      requests: usageTotals.requests,
      tokensInput: usageTotals.tokensInput,
      tokensOutput: usageTotals.tokensOutput,
      errors: usageTotals.errors,
      byFeature,
    },
    aiActions: actionStatus,
    costs: {
      totalUsd: costUsd,
      hourlyRateUsd: hourlyRate,
      estimatedValueUsd,
      costPerRequestUsd: requests > 0 ? round(costUsd / requests, 4) : 0,
      currency: 'USD',
    },
    roi: {
      netUsd: netRoiUsd,
      percent: roiPercent,
      estimatedValueUsd,
      costUsd,
      formula: 'valeur estimée du temps gagné (heures × taux horaire) − coûts IA',
    },
    adoption: {
      activeUsers,
      userCount,
      adoptionRate,
      acceptanceRate,
      proposed,
      accepted,
    },
    timeSavedMinutes,
    timeSavedHours,
    errorRate,
    period: {
      days: range.days,
      from: range.start.toISOString(),
      to: range.end.toISOString(),
    },
  };
  let insights = buildInsightCandidates({ companyId: normalizedCompanyId, metrics, now: at });
  if (persist) {
    insights = await persistInsights({ companyId: normalizedCompanyId, candidates: insights, models: M, now: at });
  }
  const recommendations = [];
  if (roiPercent !== null && roiPercent < 0) recommendations.push('Réduire les coûts IA ou cibler les cas d’usage à plus forte valeur.');
  if (timeSavedMinutes > 0) recommendations.push('Documenter les workflows qui économisent le plus de temps et les partager.');
  if (actionStatus.pending > 0) recommendations.push(`${actionStatus.pending} action(s) IA attendent une validation humaine.`);
  if (metrics.adoption.activeUsers === 0) recommendations.push('Encourager au moins un utilisateur à tester le copilot et la recherche RAG.');
  if (!recommendations.length) recommendations.push('Continuer à mesurer l’usage IA pour consolider le retour sur investissement.');
  return {
    companyId: normalizedCompanyId,
    generatedAt: at.toISOString(),
    period: metrics.period,
    timeSavedMinutes,
    timeSavedHours,
    aiActions: actionStatus,
    roi: metrics.roi,
    costs: metrics.costs,
    adoption: metrics.adoption,
    usage: metrics.usage,
    errorRate,
    insights,
    insightCount: insights.length,
    recommendations: recommendations.slice(0, 4),
    notice: 'Les estimations de temps gagné et de ROI sont indicatives et reposent sur l’usage enregistré et un taux horaire configurable.',
  };
}

module.exports = {
  ANALYTICS_FEATURES,
  DEFAULT_HOURLY_RATE_USD,
  PERIOD_DAYS,
  buildBusinessAnalytics,
  buildInsightCandidates,
  listInsights,
  normalizeFeature,
  normalizePeriod,
  periodKeyFor,
  persistInsights,
  recordRagUsage,
  recordUsage,
};
