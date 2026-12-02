const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const {
  buildCategoryAffinity,
  createRecommendationService,
  rankRecommendedBusinesses,
} = require('../services/recommendationService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.sort = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('recommendations rank public businesses by positive category interest and exclude already seen businesses', () => {
  const now = new Date('2026-01-02T00:00:00.000Z');
  const signals = [
    { businessId: 'source-1', signalType: 'follow', delta: 10, occurredAt: now },
    { businessId: 'source-1', signalType: 'product_favorite', delta: 8, occurredAt: now },
    { businessId: 'source-2', signalType: 'order', delta: 20, occurredAt: now },
  ];
  const affinity = buildCategoryAffinity(signals, new Map([
    ['source-1', { categoryId: '15', categoryIds: ['15'] }],
    ['source-2', { categoryId: '3', categoryIds: ['3'] }],
  ]), now);
  const results = rankRecommendedBusinesses([
    { _id: 'source-1', categoryId: '15', createdAt: now },
    { _id: 'candidate-1', categoryId: '15', createdAt: now },
    { _id: 'candidate-2', categoryId: '3', createdAt: now },
    { _id: 'candidate-3', categoryId: '7', createdAt: now },
  ], affinity, ['source-1', 'source-2'], 10);
  assert.deepEqual(results.map((result) => result.company._id), ['candidate-2', 'candidate-1', 'candidate-3']);
  assert.equal(results[0].reasonType, 'shared_category');
  assert.equal(results[0].reasonCategoryId, '3');
  assert.equal(results[2].reasonType, 'recent_business');
});

test('recommendation service excludes followed and interacted businesses from candidates', async () => {
  const userId = new mongoose.Types.ObjectId();
  const publicCompanies = [
    { _id: 'seen-company', categoryId: '15', createdAt: new Date('2026-01-02T00:00:00Z') },
    { _id: 'followed-company', categoryId: '15', createdAt: new Date('2026-01-01T00:00:00Z') },
    { _id: 'owned-company', categoryId: '15', createdAt: new Date('2025-12-31T00:00:00Z') },
    { _id: 'managed-company', categoryId: '15', createdAt: new Date('2025-12-31T00:00:00Z') },
    { _id: 'hidden-company', categoryId: '15', createdAt: new Date('2025-12-31T00:00:00Z') },
    { _id: 'new-company', categoryId: '15', name: 'New shop', createdAt: new Date('2025-12-30T00:00:00Z') },
  ];
  let candidateFilter;
  const service = createRecommendationService({
    users: { findOne: () => query({ _id: userId }) },
    signals: { find: () => query([{ businessId: 'seen-company', signalType: 'follow', delta: 10, occurredAt: new Date('2026-01-02T00:00:00Z') }]) },
    categorySignals: { find: () => query([]) },
    hiddenBusinesses: { find: () => query([{ companyId: 'hidden-company' }]) },
    followers: { find: () => query([{ companyId: 'followed-company' }]) },
    employees: { find: () => query([{ companyId: 'managed-company' }]) },
    companies: {
      find(filter) {
        if (filter.ownerId) return query([{ _id: 'owned-company' }]);
        candidateFilter = filter;
        return {
          select() { return this; }, sort() { return this; }, limit() { return this; },
          lean: async () => filter._id.$in
            ? [{ _id: 'seen-company', categoryId: '15' }]
            : publicCompanies.filter((company) => !filter._id.$nin.includes(String(company._id))),
        };
      },
    },
    now: () => new Date('2026-01-02T00:00:00Z'),
  });
  const results = await service.getBusinessRecommendations(String(userId));
  assert.deepEqual(results.map((company) => company._id), ['new-company']);
  assert.ok(candidateFilter._id.$nin.includes('seen-company'));
  assert.ok(candidateFilter._id.$nin.includes('followed-company'));
  assert.ok(candidateFilter._id.$nin.includes('owned-company'));
  assert.ok(candidateFilter._id.$nin.includes('managed-company'));
  assert.ok(candidateFilter._id.$nin.includes('hidden-company'));
  assert.equal(results[0].recommendation.reasonType, 'shared_category');
});

test('muting a business lowers affinity for its shared category', () => {
  const now = new Date('2026-01-02T00:00:00.000Z');
  const affinity = buildCategoryAffinity([
    { businessId: 'liked-business', signalType: 'follow', delta: 10, occurredAt: now },
    { businessId: 'muted-business', signalType: 'business_mute', delta: -20, occurredAt: now },
  ], new Map([
    ['liked-business', { categoryId: '15' }],
    ['muted-business', { categoryId: '15' }],
  ]), now);

  assert.equal(affinity.get('15'), 0);
});

test('event views and attendance improve future category recommendations while cancellation lowers them', () => {
  const now = new Date('2026-01-02T00:00:00.000Z');
  const sourceBusinesses = new Map([
    ['event-business', { categoryId: '30' }],
    ['cancelled-event-business', { categoryId: '30' }],
  ]);
  const affinity = buildCategoryAffinity([
    { businessId: 'event-business', signalType: 'business_event_view', delta: 3, occurredAt: now },
    { businessId: 'event-business', signalType: 'business_event_attendance', delta: 10, occurredAt: now },
    { businessId: 'cancelled-event-business', signalType: 'business_event_view', delta: 3, occurredAt: now },
    { businessId: 'cancelled-event-business', signalType: 'business_event_attendance_cancel', delta: -10, occurredAt: now },
  ], sourceBusinesses, now);

  assert.ok(affinity.get('30') > 0);
  const ranked = rankRecommendedBusinesses([
    { _id: 'category-match', categoryId: '30', createdAt: now },
    { _id: 'recent-other', categoryId: '7', createdAt: now },
  ], affinity, [], 2);
  assert.equal(ranked[0].company._id, 'category-match');
  assert.equal(ranked[0].reasonType, 'shared_category');
});

test('recommendation ranking can boost nearby and popular businesses when signals are available', () => {
  const nearby = rankRecommendedBusinesses([
    { _id: 'nearby', categoryId: '7', latitude: 0.001, longitude: 0, createdAt: new Date('2026-01-01') },
    { _id: 'far', categoryId: '3', latitude: 10, longitude: 10, createdAt: new Date('2026-01-02') },
  ], new Map(), [], 10, { coordinates: { latitude: 0, longitude: 0 } });
  assert.equal(nearby[0].company._id, 'nearby');
  assert.equal(nearby[0].reasonType, 'nearby_business');
  assert.ok(nearby[0].distanceKm < 1);

  const popular = rankRecommendedBusinesses([
    { _id: 'popular', categoryId: '3', createdAt: new Date('2026-01-01') },
    { _id: 'recent', categoryId: '7', createdAt: new Date('2026-01-02') },
  ], new Map(), [], 10, { followerCounts: new Map([['popular', 100]]) });
  assert.equal(popular[0].company._id, 'popular');
  assert.equal(popular[0].reasonType, 'popular_business');
});

test('category search interest influences recommendation ranking without a business source', async () => {
  const userId = new mongoose.Types.ObjectId();
  const companies = [
    { _id: 'category-match', categoryId: '15', createdAt: new Date('2026-01-01T00:00:00Z') },
    { _id: 'recent-other', categoryId: '7', createdAt: new Date('2026-01-02T00:00:00Z') },
  ];
  const service = createRecommendationService({
    users: { findOne: () => query({ _id: userId, language: 'en' }) },
    signals: { find: () => query([]) },
    categorySignals: { find: () => query([{ categoryId: '15', delta: 5, occurredAt: new Date('2026-01-01T00:00:00Z') }]) },
    hiddenBusinesses: { find: () => query([]) },
    followers: { find: () => query([]) },
    employees: { find: () => query([]) },
    companies: {
      find(filter) {
        if (filter.ownerId) return query([]);
        if (filter._id.$in) return query([]);
        return {
          select() { return this; }, sort() { return this; }, limit() { return this; },
          lean: async () => companies,
        };
      },
    },
    explanations: { explain: async (items) => items.map((item) => ({ id: item.id, reason: 'Category interest' })) },
    now: () => new Date('2026-01-02T00:00:00Z'),
  });

  const results = await service.getBusinessRecommendations(String(userId));
  assert.equal(results[0]._id, 'category-match');
  assert.equal(results[0].recommendation.categoryId, '15');
  assert.equal(results[0].recommendation.reason, 'Category interest');
});

test('validated AI order reorders only the already filtered recommendation candidates', async () => {
  const userId = new mongoose.Types.ObjectId();
  const candidates = [
    { _id: 'candidate-1', name: 'First', categoryId: '15', createdAt: new Date('2026-01-02T00:00:00Z') },
    { _id: 'candidate-2', name: 'Second', categoryId: '15', createdAt: new Date('2026-01-01T00:00:00Z') },
  ];
  const service = createRecommendationService({
    users: { findOne: () => query({ _id: userId, language: 'en' }) },
    signals: { find: () => query([{ businessId: 'source', signalType: 'follow', delta: 10, occurredAt: new Date('2026-01-02T00:00:00Z') }]) },
    categorySignals: { find: () => query([]) },
    followers: { find: () => query([]) },
    hiddenBusinesses: { find: () => query([]) },
    employees: { find: () => query([]) },
    companies: {
      find(filter) {
        if (filter.ownerId) return query([]);
        if (filter._id.$in) return query([{ _id: 'source', name: 'Favorite source', categoryId: '15' }]);
        const chain = { select() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => candidates };
        return chain;
      },
    },
    explanations: {
      explain: async (items) => [...items].reverse().map((item, rank) => ({ id: item.id, reason: `AI reason ${rank}`, rank })),
    },
    now: () => new Date('2026-01-02T00:00:00Z'),
  });

  const results = await service.getBusinessRecommendations(String(userId));
  assert.deepEqual(results.map((item) => item._id), ['candidate-2', 'candidate-1']);
  assert.equal(results[0].recommendation.reason, 'AI reason 0');
});

for (const respectServiceArea of [true, false]) {
  test(`recommendation coverage filtering is opt-in (${respectServiceArea})`, async () => {
    let candidateFilter;
    const service = createRecommendationService({
      users: { findOne: () => query({ _id: 'user-1' }) },
      signals: { find: () => query([]) },
      categorySignals: { find: () => query([]) },
      hiddenBusinesses: { find: () => query([]) },
      followers: { find: () => query([]) },
      employees: { find: () => query([]) },
      companies: { find: (filter) => {
        if (!filter.ownerId) candidateFilter = filter;
        return query([]);
      } },
      explanations: { explain: async () => [] },
    });
    await service.getBusinessRecommendations('firebase-1', {
      latitude: 32.7, longitude: -97.1, city: 'Arlington', country: 'United States', respectServiceArea,
    });
    const coverage = candidateFilter.$and.find((clause) => clause.$or?.some((part) => part['serviceArea.visibilityType'] === 'global'));
    assert.equal(Boolean(coverage), respectServiceArea);
    assert.equal(candidateFilter.$and.some((clause) => clause['archive.archivedAt'] === null), respectServiceArea);
  });
}
