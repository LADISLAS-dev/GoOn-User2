const MeetingAIMetrics = require('../models/MeetingAIMetrics');
const { computeAverageLatency, formatDayKey, formatMonthKey } = require('./meetingAnalyticsService');

const METRIC_OPERATIONS = new Set(['transcription', 'summary', 'task_extraction', 'analysis', 'coach', 'memory_update', 'other']);
const PERIOD_TYPES = new Set(['day', 'month']);
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function invalidMetric(message, status = 400, code = 'INVALID_AI_METRIC') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function toNonNegative(value, label) {
  if (value === undefined || value === null || value === '') return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw invalidMetric(`${label} doit être un nombre positif ou nul.`);
  return number;
}

function round(value, digits = 6) {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
}

function normalizeAIMetricInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidMetric('Les métriques IA sont invalides.');
  }
  const companyId = String(input.companyId || '').trim();
  if (!OBJECT_ID_PATTERN.test(companyId)) throw invalidMetric('Identifiant d’entreprise invalide.');

  const operation = String(input.operation || 'other').trim().toLowerCase();
  if (!METRIC_OPERATIONS.has(operation)) throw invalidMetric('L’opération de métrique IA est invalide.');

  const now = input.now instanceof Date && Number.isFinite(input.now.getTime())
    ? input.now
    : (input.now ? new Date(input.now) : new Date());
  if (!Number.isFinite(now.getTime())) throw invalidMetric('La date de métrique IA est invalide.');

  const periodType = String(input.periodType || 'day').trim().toLowerCase();
  if (!PERIOD_TYPES.has(periodType)) throw invalidMetric('Le type de période de métrique est invalide.');
  const periodKey = String(input.periodKey || (periodType === 'day' ? formatDayKey(now) : formatMonthKey(now))).trim();
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(periodKey)) throw invalidMetric('La clé de période de métrique est invalide.');

  return {
    companyId,
    operation,
    periodType,
    periodKey,
    durationMs: toNonNegative(input.durationMs, 'La durée'),
    costUsd: toNonNegative(input.costUsd, 'Le coût'),
    success: input.success === undefined ? true : Boolean(input.success),
    provider: String(input.provider || '').trim().toLowerCase().slice(0, 60),
  };
}

async function recordAIMetric(input = {}) {
  const data = normalizeAIMetricInput(input);
  const increments = {
    requestsTotal: 1,
    latencyMsTotal: data.durationMs,
    latencySamples: 1,
  };
  if (data.success) increments.requestsSucceeded = 1;
  else increments.requestsFailed = 1;
  if (!data.success && data.provider) increments.providerErrors = 1;
  if (data.costUsd > 0) increments.dailyCostUsd = data.costUsd;

  if (data.operation === 'transcription') {
    increments.transcriptionCount = 1;
    increments.transcriptionTotalMs = data.durationMs;
  } else if (data.operation === 'summary') {
    increments.summaryCount = 1;
    increments.summaryTotalMs = data.durationMs;
  } else if (['task_extraction', 'analysis', 'coach', 'memory_update'].includes(data.operation)) {
    increments.analysisCount = 1;
    increments.analysisTotalMs = data.durationMs;
  }

  return MeetingAIMetrics.findOneAndUpdate(
    { companyId: data.companyId, periodType: data.periodType, periodKey: data.periodKey },
    {
      $inc: increments,
      $setOnInsert: { companyId: data.companyId, periodType: data.periodType, periodKey: data.periodKey },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
}

function average(total, count) {
  const samples = Number(count || 0);
  if (!Number.isFinite(samples) || samples <= 0) return 0;
  const sum = Number(total || 0);
  if (!Number.isFinite(sum) || sum <= 0) return 0;
  return Math.round((sum / samples) * 10) / 10;
}

function computeMetricsSnapshot(doc = {}) {
  const source = doc && typeof doc === 'object' ? doc : {};
  const requestsTotal = Number(source.requestsTotal || 0);
  const requestsSucceeded = Number(source.requestsSucceeded || 0);
  const requestsFailed = Number(source.requestsFailed || 0);
  return {
    requestsTotal,
    requestsSucceeded,
    requestsFailed,
    providerErrors: Number(source.providerErrors || 0),
    successRatePct: requestsTotal > 0 ? Math.round((requestsSucceeded / requestsTotal) * 1000) / 10 : 0,
    averageTranscriptionMs: average(source.transcriptionTotalMs, source.transcriptionCount),
    averageSummaryMs: average(source.summaryTotalMs, source.summaryCount),
    averageAnalysisMs: average(source.analysisTotalMs, source.analysisCount),
    averageLatencyMs: computeAverageLatency(source),
    dailyCostUsd: round(source.dailyCostUsd, 6),
  };
}

async function getAIMetricsSnapshot({ companyId, periodType = 'day', periodKey = null, now = new Date() } = {}) {
  const normalizedCompanyId = String(companyId || '').trim();
  if (!OBJECT_ID_PATTERN.test(normalizedCompanyId)) throw invalidMetric('Identifiant d’entreprise invalide.');
  const normalizedPeriodType = String(periodType || 'day').trim().toLowerCase();
  if (!PERIOD_TYPES.has(normalizedPeriodType)) throw invalidMetric('Le type de période de métrique est invalide.');
  const key = String(periodKey || (normalizedPeriodType === 'day' ? formatDayKey(now) : formatMonthKey(now))).trim();
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(key)) throw invalidMetric('La clé de période de métrique est invalide.');
  const doc = await MeetingAIMetrics.findOne({ companyId: normalizedCompanyId, periodType: normalizedPeriodType, periodKey: key }).lean();
  return computeMetricsSnapshot(doc || {});
}

// Accepts either a raw MeetingAIMetrics document or an already computed snapshot.
function normalizeSnapshotForMetrics(snapshot = {}) {
  const source = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const computed = computeMetricsSnapshot(source);
  const pickNumber = (key, fallback) => (source[key] !== undefined && Number.isFinite(Number(source[key])) ? Number(source[key]) : fallback);
  return {
    requestsTotal: pickNumber('requestsTotal', computed.requestsTotal),
    requestsSucceeded: pickNumber('requestsSucceeded', computed.requestsSucceeded),
    requestsFailed: pickNumber('requestsFailed', computed.requestsFailed),
    providerErrors: pickNumber('providerErrors', computed.providerErrors),
    successRatePct: pickNumber('successRatePct', computed.successRatePct),
    averageTranscriptionMs: pickNumber('averageTranscriptionMs', computed.averageTranscriptionMs),
    averageSummaryMs: pickNumber('averageSummaryMs', computed.averageSummaryMs),
    averageLatencyMs: pickNumber('averageLatencyMs', computed.averageLatencyMs),
    dailyCostUsd: pickNumber('dailyCostUsd', computed.dailyCostUsd),
  };
}

// Ready for Grafana/Prometheus/Datadog scraping in a later phase.
function renderPrometheusMetrics(snapshot = {}, { prefix = 'goon_meeting_ai' } = {}) {
  const safePrefix = /^[a-z][a-z0-9_]*$/.test(String(prefix || '')) ? prefix : 'goon_meeting_ai';
  const metrics = normalizeSnapshotForMetrics(snapshot);
  const lines = [
    `# HELP ${safePrefix}_requests_total Total AI requests tracked`,
    `# TYPE ${safePrefix}_requests_total counter`,
    `${safePrefix}_requests_total ${metrics.requestsTotal}`,
    `# HELP ${safePrefix}_requests_succeeded_total Successful AI requests`,
    `# TYPE ${safePrefix}_requests_succeeded_total counter`,
    `${safePrefix}_requests_succeeded_total ${metrics.requestsSucceeded}`,
    `# HELP ${safePrefix}_requests_failed_total Failed AI requests`,
    `# TYPE ${safePrefix}_requests_failed_total counter`,
    `${safePrefix}_requests_failed_total ${metrics.requestsFailed}`,
    `# HELP ${safePrefix}_provider_errors_total Provider errors`,
    `# TYPE ${safePrefix}_provider_errors_total counter`,
    `${safePrefix}_provider_errors_total ${metrics.providerErrors}`,
    `# HELP ${safePrefix}_success_rate_pct AI request success rate in percent`,
    `# TYPE ${safePrefix}_success_rate_pct gauge`,
    `${safePrefix}_success_rate_pct ${metrics.successRatePct}`,
    `# HELP ${safePrefix}_avg_transcription_ms Average transcription duration in ms`,
    `# TYPE ${safePrefix}_avg_transcription_ms gauge`,
    `${safePrefix}_avg_transcription_ms ${metrics.averageTranscriptionMs}`,
    `# HELP ${safePrefix}_avg_summary_ms Average summary duration in ms`,
    `# TYPE ${safePrefix}_avg_summary_ms gauge`,
    `${safePrefix}_avg_summary_ms ${metrics.averageSummaryMs}`,
    `# HELP ${safePrefix}_avg_latency_ms Average AI request latency in ms`,
    `# TYPE ${safePrefix}_avg_latency_ms gauge`,
    `${safePrefix}_avg_latency_ms ${metrics.averageLatencyMs}`,
    `# HELP ${safePrefix}_daily_cost_usd Daily AI cost in USD`,
    `# TYPE ${safePrefix}_daily_cost_usd gauge`,
    `${safePrefix}_daily_cost_usd ${metrics.dailyCostUsd}`,
  ];
  return `${lines.join('\n')}\n`;
}

module.exports = {
  METRIC_OPERATIONS,
  computeMetricsSnapshot,
  getAIMetricsSnapshot,
  normalizeAIMetricInput,
  recordAIMetric,
  renderPrometheusMetrics,
};
