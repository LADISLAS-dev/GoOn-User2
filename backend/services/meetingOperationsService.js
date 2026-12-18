const mongoose = require('mongoose');
const MeetingJob = require('../models/MeetingJob');
const MeetingEventOutbox = require('../models/MeetingEventOutbox');
const MeetingAIRequestLog = require('../models/MeetingAIRequestLog');
const MeetingAnalytics = require('../models/MeetingAnalytics');
const MeetingUsage = require('../models/MeetingUsage');
const meetingMetricsService = require('./meetingMetricsService');
const { formatMonthKey } = require('./meetingAnalyticsService');
const workerManager = require('../workers/workerManager');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function invalidOperations(message, status = 400, code = 'INVALID_MEETING_METRICS_REQUEST') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function groupCounts(groups = [], defaultKeys = []) {
  const counts = {};
  for (const key of defaultKeys) counts[key] = 0;
  for (const group of Array.isArray(groups) ? groups : []) {
    if (!group || !group._id) continue;
    counts[group._id] = Number(group.count) || 0;
  }
  return counts;
}

function round6(value) {
  return Math.round((Number(value) || 0) * 1e6) / 1e6;
}

async function getMeetingOperationsMetrics({
  companyId,
  now = new Date(),
  workers = null,
} = {}) {
  const normalizedCompanyId = String(companyId || '').trim();
  if (!OBJECT_ID_PATTERN.test(normalizedCompanyId)) throw invalidOperations('Identifiant d’entreprise invalide.');
  const at = now instanceof Date && Number.isFinite(now.getTime()) ? now : (now ? new Date(now) : new Date());
  if (!Number.isFinite(at.getTime())) throw invalidOperations('La date des métriques est invalide.');

  const companyObjectId = new mongoose.Types.ObjectId(normalizedCompanyId);
  const periodKey = formatMonthKey(at);

  const [jobGroups, eventGroups, failedRequests, monthlyAnalytics, usage, aiSnapshot] = await Promise.all([
    MeetingJob.aggregate([{ $match: { companyId: companyObjectId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    MeetingEventOutbox.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    MeetingAIRequestLog.countDocuments({ companyId: normalizedCompanyId, status: 'failed' }),
    MeetingAnalytics.findOne({ companyId: normalizedCompanyId, periodType: 'month', periodKey }).lean(),
    MeetingUsage.findOne({ companyId: normalizedCompanyId, periodKey }).lean(),
    meetingMetricsService.getAIMetricsSnapshot({ companyId: normalizedCompanyId, periodType: 'day', now: at }),
  ]);

  const jobCounts = groupCounts(jobGroups, ['queued', 'processing', 'completed', 'failed', 'retrying']);
  const eventCounts = groupCounts(eventGroups, ['pending', 'processing', 'completed', 'failed', 'dead_letter']);
  const jobsActive = jobCounts.queued + jobCounts.processing + jobCounts.retrying;
  const eventsBacklog = eventCounts.pending + eventCounts.processing + eventCounts.failed;
  const analytics = monthlyAnalytics && typeof monthlyAnalytics === 'object' ? monthlyAnalytics : {};
  const usageDoc = usage && typeof usage === 'object' ? usage : {};
  const snapshot = aiSnapshot && typeof aiSnapshot === 'object' ? aiSnapshot : {};
  const workerSnapshot = workers && typeof workers === 'object' ? workers : workerManager.workerHealth();

  return {
    generatedAt: at.toISOString(),
    companyId: normalizedCompanyId,
    periodKey,
    jobs: {
      queued: jobCounts.queued,
      processing: jobCounts.processing,
      completed: jobCounts.completed,
      failed: jobCounts.failed,
      retrying: jobCounts.retrying,
      active: jobsActive,
    },
    events: {
      pending: eventCounts.pending,
      processing: eventCounts.processing,
      completed: eventCounts.completed,
      failed: eventCounts.failed,
      deadLetter: eventCounts.dead_letter,
      backlog: eventsBacklog,
    },
    errors: {
      failedRequests: Number(failedRequests) || 0,
      failedJobs: jobCounts.failed,
      providerErrors: Number(snapshot.providerErrors) || 0,
    },
    costs: {
      aiCostUsd: round6(analytics.aiCostUsd),
      tokensInput: Number(analytics.tokensInput) || 0,
      tokensOutput: Number(analytics.tokensOutput) || 0,
      dailyCostUsd: round6(snapshot.dailyCostUsd),
    },
    usage: {
      minutesUsed: Number(usageDoc.minutesUsed) || 0,
      minutesLimit: usageDoc.minutesLimit === undefined || usageDoc.minutesLimit === null
        ? null
        : Number(usageDoc.minutesLimit),
      sessionsStarted: Number(usageDoc.sessionsStarted) || 0,
      sessionsCompleted: Number(usageDoc.sessionsCompleted) || 0,
    },
    latency: {
      averageLatencyMs: Number(snapshot.averageLatencyMs) || 0,
      averageTranscriptionMs: Number(snapshot.averageTranscriptionMs) || 0,
      averageSummaryMs: Number(snapshot.averageSummaryMs) || 0,
      successRatePct: Number(snapshot.successRatePct) || 0,
    },
    workers: {
      status: workerSnapshot.status || 'stopped',
      activeWorkers: Number(workerSnapshot.activeWorkers) || 0,
      totalWorkers: Number(workerSnapshot.totalWorkers) || 0,
      degradedWorkers: Number(workerSnapshot.degradedWorkers) || 0,
      workers: Array.isArray(workerSnapshot.workers) ? workerSnapshot.workers : [],
    },
  };
}

// Prometheus text exposition of operational meeting metrics, ready for Grafana/Datadog.
function renderOperationsPrometheusMetrics(metrics = {}, { prefix = 'goon_meeting' } = {}) {
  const safePrefix = /^[a-z][a-z0-9_]*$/.test(String(prefix || '')) ? prefix : 'goon_meeting';
  const source = metrics && typeof metrics === 'object' ? metrics : {};
  const jobs = source.jobs || {};
  const events = source.events || {};
  const errors = source.errors || {};
  const costs = source.costs || {};
  const usage = source.usage || {};
  const latency = source.latency || {};
  const workers = source.workers || {};
  const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

  const entries = [
    ['jobs_active', 'Active meeting jobs', 'gauge', num(jobs.active)],
    ['jobs_failed', 'Failed meeting jobs', 'gauge', num(jobs.failed)],
    ['events_pending', 'Pending meeting outbox events', 'gauge', num(events.pending)],
    ['events_failed', 'Failed meeting outbox events', 'gauge', num(events.failed)],
    ['events_dead_letter', 'Dead letter meeting outbox events', 'gauge', num(events.deadLetter)],
    ['errors_failed_requests', 'Failed AI requests', 'gauge', num(errors.failedRequests)],
    ['errors_provider', 'AI provider errors', 'gauge', num(errors.providerErrors)],
    ['ai_cost_usd_month', 'Monthly AI cost in USD', 'gauge', num(costs.aiCostUsd)],
    ['ai_cost_usd_day', 'Daily AI cost in USD', 'gauge', num(costs.dailyCostUsd)],
    ['usage_minutes_used', 'Monthly meeting minutes used', 'gauge', num(usage.minutesUsed)],
    ['usage_minutes_limit', 'Monthly meeting minutes limit', 'gauge', num(usage.minutesLimit)],
    ['ai_avg_latency_ms', 'Average AI latency in ms', 'gauge', num(latency.averageLatencyMs)],
    ['ai_success_rate_pct', 'AI success rate in percent', 'gauge', num(latency.successRatePct)],
    ['workers_active', 'Active meeting workers', 'gauge', num(workers.activeWorkers)],
  ];

  const lines = [];
  for (const [name, help, type, value] of entries) {
    lines.push(`# HELP ${safePrefix}_${name} ${help}`);
    lines.push(`# TYPE ${safePrefix}_${name} ${type}`);
    lines.push(`${safePrefix}_${name} ${value}`);
  }
  return `${lines.join('\n')}\n`;
}

module.exports = {
  getMeetingOperationsMetrics,
  renderOperationsPrometheusMetrics,
};
