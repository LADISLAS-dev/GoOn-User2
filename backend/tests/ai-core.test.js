'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const aiCache = require('../services/ai/aiCache');
const aiMetrics = require('../services/ai/aiMetrics');
const aiEngine = require('../services/ai/aiEngine');
const { rankRecommendationItems } = require('../services/ai/aiUserRecommendationService');
const { buildCampaignDraft } = require('../services/ai/aiCampaignGeneratorService');
const { dailyCounts, forecastCounts, percentChange } = require('../services/ai/aiAnalyticsService');
const { buildSuggestionTemplates } = require('../services/ai/aiGamificationSuggestionService');
const { summarizeAdminMetrics } = require('../services/ai/aiAdminService');
const { buildAssistantInsights } = require('../services/ai/aiMerchantAssistantService');

test('AI cache stores and returns a value from memory', async () => {
  const key = `test:cache:${Date.now()}`;
  await aiCache.set(key, { ok: true }, 60000);
  assert.deepEqual(await aiCache.get(key), { ok: true });
  await aiCache.clear('test:cache:');
  assert.equal(await aiCache.get(key), null);
});

test('AI metrics count runs, errors and cache hits per module', () => {
  aiMetrics.reset();
  aiMetrics.recordRun({ moduleKey: 'test', durationMs: 10 });
  aiMetrics.recordRun({ moduleKey: 'test', durationMs: 30, cacheHit: true });
  aiMetrics.recordRun({ moduleKey: 'test', durationMs: 5, error: true });
  const snapshot = aiMetrics.snapshot();
  assert.equal(snapshot.runs, 3);
  assert.equal(snapshot.errors, 1);
  assert.equal(snapshot.cacheHits, 1);
  assert.equal(snapshot.byModule.test.runs, 3);
  assert.equal(snapshot.averageDurationMs, 15);
});

test('AI engine exposes stable module keys and context keys', async () => {
  assert.equal(Object.keys(aiEngine.MODULE_DEFINITIONS).length, 5);
  await assert.rejects(() => aiEngine.runModule('unknown_module'), /inconnu|unknown/i);
  assert.ok(aiEngine.MODULE_DEFINITIONS.user_recommendations);
  assert.ok(aiEngine.MODULE_DEFINITIONS.merchant_assistant);
  assert.equal(aiEngine.stableContext({ userId: 'u1', companyId: 'c1', ignored: 'x' }), '{"userId":"u1","companyId":"c1"}');
});

test('recommendation ranking deduplicates and sorts by score', () => {
  const items = rankRecommendationItems([
    { kind: 'product', targetType: 'product', targetId: 'a', title: 'A', score: 40, confidence: 0.5 },
    { kind: 'product', targetType: 'product', targetId: 'a', title: 'A duplicate', score: 90, confidence: 0.9 },
    { kind: 'reward', targetType: 'reward', targetId: 'b', title: 'B', score: 70, confidence: 0.6 },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].kind, 'reward');
});

test('campaign draft always requires approval and never auto-sends', () => {
  const draft = buildCampaignDraft({
    type: 'lunch',
    now: new Date('2026-12-11T10:00:00Z'),
    companyName: 'Chez Awa',
  });
  assert.equal(draft.requiresApproval, true);
  assert.equal(draft.type, 'lunch');
  assert.ok(draft.messageTitle.length > 0);
  assert.ok(draft.scheduledAt === null || new Date(draft.scheduledAt) > new Date('2026-12-11T10:00:00Z'));
  assert.match(draft.note, /Aucun message/);
});

test('birthday campaign does not invent a birthday date', () => {
  const draft = buildCampaignDraft({ type: 'birthday', now: new Date('2026-12-11T10:00:00Z') });
  assert.equal(draft.scheduledAt, null);
  assert.equal(draft.audience, 'loyal');
  assert.match(draft.reason, /Aucune date d’anniversaire/);
});

test('analytics daily counts and forecast keep a confidence bound', () => {
  const rows = [
    { createdAt: '2026-12-01T10:00:00Z' },
    { createdAt: '2026-12-01T12:00:00Z' },
    { createdAt: '2026-12-02T09:00:00Z' },
  ];
  const history = dailyCounts(rows, 'createdAt', new Date('2026-12-01T00:00:00Z'), new Date('2026-12-03T00:00:00Z'));
  assert.equal(history.length, 3);
  assert.equal(history[0].revenueMinor, 2);
  const forecast = forecastCounts(history, 3);
  assert.equal(forecast.points.length, 3);
  assert.ok(forecast.confidence >= 0 && forecast.confidence <= 1);
  assert.equal(percentChange(120, 100), 20);
  assert.equal(percentChange(100, 0), null);
});

test('gamification suggestions respect the available activity summary', () => {
  const suggestions = buildSuggestionTemplates({
    linkedCustomers: 0,
    engagementRate: 0,
    missionsClaimed: 0,
    rewardsUsed: 0,
    returnRate: 0,
    badgesAwarded: 0,
    levels: [{ key: 'gold', name: 'Gold', count: 0 }],
  });
  assert.ok(suggestions.length >= 3);
  assert.ok(suggestions.some((row) => row.kind === 'mission'));
  assert.ok(suggestions.every((row) => row.confidence > 0 && row.confidence <= 1));
});

test('admin summary calculates rates and errors', () => {
  const metrics = summarizeAdminMetrics({
    recommendation: { total: 10, hidden: 2, clicked: 5, accepted: 3 },
    jobs: [
      { _id: 'completed', count: 4, avgDuration: 100 },
      { _id: 'failed', count: 1, avgDuration: 200 },
    ],
    historyCount: 12,
    eventCount: 9,
    insightCount: 7,
  });
  assert.equal(metrics.acceptanceRate, 30);
  assert.equal(metrics.clickRate, 50);
  assert.equal(metrics.estimatedAccuracy, 60);
  assert.equal(metrics.errors, 1);
  assert.equal(metrics.cost, 0);
  assert.equal(metrics.insights, 7);
});

test('merchant insights explain a revenue change with its source', () => {
  const insights = buildAssistantInsights({
    metrics: {
      revenueMinor: 1200,
      previousRevenueMinor: 2000,
      revenueChangePercent: -40,
      paidOrders: 4,
      lostCustomers: 2,
      loyalCustomers: 1,
    },
    bestHours: [{ hour: 12, orders: 3, revenueMinor: 900 }],
    popularProducts: [],
    effectiveRewards: [],
    campaignTiming: null,
    confidence: 0.7,
  });
  assert.ok(insights.some((row) => row.key === 'sales-down'));
  assert.ok(insights.some((row) => row.key === 'lost-customers'));
  assert.ok(insights.every((row) => Array.isArray(row.dataSources)));
  assert.ok(insights.every((row) => row.explanation));
});
