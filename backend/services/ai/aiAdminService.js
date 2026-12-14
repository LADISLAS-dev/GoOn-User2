'use strict';

const AIRecommendation = require('../../models/AIRecommendation');
const AIInsight = require('../../models/AIInsight');
const AIJob = require('../../models/AIJob');
const AIHistory = require('../../models/AIHistory');
const AIEvent = require('../../models/AIEvent');
const aiEngine = require('./aiEngine');
const aiCache = require('./aiCache');
const aiMetrics = require('./aiMetrics');

function summarizeAdminMetrics({ recommendation = {}, jobs = [], historyCount = 0, eventCount = 0, insightCount = 0 } = {}) {
  const total = Number(recommendation.total) || 0;
  const hidden = Number(recommendation.hidden) || 0;
  const clicked = Number(recommendation.clicked) || 0;
  const accepted = Number(recommendation.accepted) || 0;
  const failedJobs = jobs.filter((row) => row._id === 'failed').reduce((sum, row) => sum + Number(row.count || 0), 0);
  const completedJobs = jobs.filter((row) => row._id === 'completed').reduce((sum, row) => sum + Number(row.count || 0), 0);
  const avgDurationMs = jobs.length
    ? Math.round(jobs.reduce((sum, row) => sum + (Number(row.avgDuration) || 0) * (Number(row.count) || 0), 0)
      / Math.max(1, jobs.reduce((sum, row) => sum + (Number(row.count) || 0), 0)))
    : 0;
  return {
    recommendations: total,
    hidden,
    clicked,
    accepted,
    insights: Number(insightCount) || 0,
    usage: total,
    acceptanceRate: total ? Math.round((accepted / total) * 1000) / 10 : 0,
    clickRate: total ? Math.round((clicked / total) * 1000) / 10 : 0,
    estimatedAccuracy: accepted + hidden ? Math.round((accepted / (accepted + hidden)) * 1000) / 10 : 0,
    impact: accepted,
    cost: 0,
    errors: failedJobs,
    completedJobs,
    averageDurationMs: avgDurationMs,
    historyCount: Number(historyCount) || 0,
    eventCount: Number(eventCount) || 0,
  };
}

async function getAdminDashboard() {
  const [modules, recommendationRows, insightCount, jobRows, historyCount, eventCount, recentJobs, recentHistory] = await Promise.all([
    aiEngine.getModuleConfigs(),
    AIRecommendation.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          hidden: { $sum: { $cond: [{ $ne: ['$hiddenAt', null] }, 1, 0] } },
          clicked: { $sum: { $cond: [{ $ne: ['$clickedAt', null] }, 1, 0] } },
          accepted: { $sum: { $cond: [{ $ne: ['$acceptedAt', null] }, 1, 0] } },
        },
      },
    ]),
    AIInsight.countDocuments({}),
    AIJob.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 }, avgDuration: { $avg: '$durationMs' } } },
    ]),
    AIHistory.countDocuments({}),
    AIEvent.countDocuments({}),
    AIJob.find({}).select('jobKey moduleKey status durationMs error createdAt').sort({ createdAt: -1 }).limit(10).lean(),
    AIHistory.find({}).select('moduleKey action actorType outputSummary durationMs createdAt').sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  return {
    generatedAt: new Date(),
    modules,
    metrics: summarizeAdminMetrics({
      recommendation: recommendationRows[0] || {},
      jobs: jobRows,
      historyCount,
      eventCount,
      insightCount,
    }),
    engine: aiMetrics.snapshot(),
    recentJobs,
    recentHistory,
    costNote: 'Le moteur est déterministe et local : aucun appel payant par recommandation.',
  };
}

async function setModuleEnabled(key, enabled, actorId) {
  return aiEngine.setModuleEnabled(key, enabled, actorId);
}

async function recompute({ moduleKey = '', companyId = '' } = {}) {
  const prefix = moduleKey ? `ai:${moduleKey}:` : 'ai:';
  await aiCache.clear(prefix);
  await AIHistory.create({
    moduleKey: moduleKey || 'all',
    action: 'recompute',
    actorType: 'admin',
    companyId: companyId || null,
    inputSummary: `prefix=${prefix}`,
    outputSummary: 'cache cleared',
  }).catch(() => {});
  return { cleared: true, prefix, companyId: companyId || null };
}

module.exports = { getAdminDashboard, setModuleEnabled, recompute, summarizeAdminMetrics };
