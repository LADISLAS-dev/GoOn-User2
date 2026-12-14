'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { rankRecommendationItems } = require('../services/ai/aiUserRecommendationService');
const { forecastCounts } = require('../services/ai/aiAnalyticsService');
const { buildSuggestionTemplates } = require('../services/ai/aiGamificationSuggestionService');

test('recommendation ranking stays bounded with 5000 candidates', () => {
  const items = Array.from({ length: 5000 }, (_, index) => ({
    kind: index % 2 ? 'product' : 'reward',
    targetType: index % 2 ? 'product' : 'reward',
    targetId: `target-${index}`,
    title: `Item ${index}`,
    score: index % 100,
    confidence: 0.5,
  }));
  const started = Date.now();
  const ranked = rankRecommendationItems(items);
  const duration = Date.now() - started;
  assert.equal(ranked.length, 20);
  assert.ok(duration < 500, `ranking took ${duration}ms`);
});

test('forecasts are deterministic for the same history', () => {
  const history = Array.from({ length: 90 }, (_, index) => ({
    day: new Date(Date.UTC(2026, 8, 1 + index)).toISOString().slice(0, 10),
    revenueMinor: 1000 + (index % 7) * 20,
  }));
  const first = forecastCounts(history, 30);
  const second = forecastCounts(history, 30);
  assert.deepEqual(first, second);
  assert.equal(first.points.length, 30);
});

test('gamification suggestion generation is bounded and capped', () => {
  const suggestions = buildSuggestionTemplates({
    linkedCustomers: 100,
    engagementRate: 80,
    missionsClaimed: 50,
    rewardsUsed: 20,
    returnRate: 60,
    badgesAwarded: 15,
    levels: [{ key: 'gold', name: 'Gold', count: 3 }],
  });
  assert.ok(suggestions.length <= 4);
  assert.ok(suggestions.every((row) => row.title && row.body && row.reason));
});
