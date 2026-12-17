const test = require('node:test');
const assert = require('node:assert/strict');
const { createBusinessDiscoveryFeedService } = require('../services/businessDiscoveryFeedService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.sort = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('personalized feed ranks followed activity before shared-category and recent discovery', async () => {
  const userId = 'user-1';
  const businesses = [
    { _id: 'followed-business', name: 'Followed', categoryId: '15', createdAt: new Date('2026-01-01') },
    { _id: 'source-business', name: 'Source', categoryId: '15', createdAt: new Date('2026-01-02') },
    { _id: 'category-business', name: 'Category match', categoryIds: ['15'], createdAt: new Date('2026-01-03') },
    { _id: 'new-business', name: 'New discovery', categoryId: '7', createdAt: new Date('2026-01-04') },
  ];
  const entries = businesses.filter((business) => business._id !== 'source-business').map((business, index) => ({
    _id: `entry-${index}`,
    companyId: business._id,
    eventType: index === 2 ? 'BUSINESS_CREATED' : 'PRODUCT_CREATED',
    eventAt: new Date(`2026-01-0${index + 1}T00:00:00Z`),
    visibleFrom: new Date('2025-12-01T00:00:00Z'),
    active: true,
  }));
  const service = createBusinessDiscoveryFeedService({
    users: { findOne: () => query({ _id: userId }) },
    followers: { find: () => query([{ companyId: 'followed-business' }]) },
    hiddenBusinesses: { find: () => query([]) },
    signals: { find: () => query([{ businessId: 'source-business', signalType: 'product_favorite', delta: 8, occurredAt: new Date('2026-01-01T00:00:00Z') }]) },
    employees: { find: () => query([]) },
    companies: {
      find(filter) {
        if (filter.ownerId) return query([]);
        if (filter._id?.$in) return query(businesses.filter((business) => filter._id.$in.includes(business._id)));
        return query(businesses);
      },
    },
    entries: { find: () => query(entries) },
    promotions: { find: () => query([]) },
    now: () => new Date('2026-01-05T00:00:00Z'),
  });

  const result = await service.getPersonalizedFeed('firebase-1', { limit: 3 });
  assert.deepEqual(result.map((entry) => entry.company._id), ['followed-business', 'category-business', 'new-business']);
  assert.equal(result[0].relevance.reasonType, 'followed_business');
  assert.equal(result[1].relevance.reasonType, 'shared_category');
});

test('personalized feed boosts nearby and popular activity when location is available', async () => {
  const businesses = [
    { _id: 'nearby-business', name: 'Nearby', latitude: 0.001, longitude: 0, setupStatus: 'ready' },
    { _id: 'popular-business', name: 'Popular', latitude: 0.4, longitude: 0, setupStatus: 'ready' },
    { _id: 'unlocated-business', name: 'Unlocated', latitude: null, longitude: null, setupStatus: 'ready' },
    { _id: 'invalid-business', name: 'Invalid', latitude: 91, longitude: 0, setupStatus: 'ready' },
  ];
  const service = createBusinessDiscoveryFeedService({
    users: { findOne: () => query({ _id: 'user-1' }) },
    signals: { find: () => query([]) },
    followers: {
      find: () => query([]),
      aggregate: async () => [{ _id: 'popular-business', count: 100 }],
    },
    hiddenBusinesses: { find: () => query([]) },
    employees: { find: () => query([]) },
    companies: {
      find(filter) {
        if (filter.ownerId) return query([]);
        return query(businesses);
      },
    },
    entries: {
      find: () => query(businesses.map((business, index) => ({
        _id: `entry-${index}`,
        companyId: business._id,
        eventType: 'BUSINESS_CREATED',
        eventAt: new Date('2026-01-01T00:00:00Z'),
        active: true,
      }))),
    },
    promotions: { find: () => query([]) },
    now: () => new Date('2026-01-02T00:00:00Z'),
  });

  const result = await service.getPersonalizedFeed('firebase-1', {
    limit: 4,
    latitude: 0,
    longitude: 0,
  });
  assert.equal(result[0].company._id, 'nearby-business');
  assert.equal(result[0].relevance.reasonType, 'nearby_business');
  assert.ok(result[0].relevance.distanceKm < 1);
  assert.equal(result[1].relevance.reasonType, 'popular_business');
  for (const id of ['unlocated-business', 'invalid-business']) {
    const entry = result.find((item) => item.company._id === id);
    assert.equal(entry.relevance.reasonType, 'recent_activity');
    assert.equal(entry.relevance.distanceKm, undefined);
  }
});

test('personalized feed includes active coupons missing an activity entry without exposing their code', async () => {
  const company = {
    _id: 'service-business',
    name: 'Cleaning service',
    categoryId: '34',
    categoryIds: ['34'],
    businessTypeId: '34',
    enabledModules: [{ key: 'promotions', enabled: true }],
    setupStatus: 'ready',
  };
  const service = createBusinessDiscoveryFeedService({
    users: { findOne: () => query({ _id: 'user-1' }) },
    signals: { find: () => query([]) },
    followers: { find: () => query([{ companyId: company._id }]), aggregate: async () => [] },
    hiddenBusinesses: { find: () => query([]) },
    employees: { find: () => query([]) },
    companies: {
      find(filter) {
        if (filter.ownerId) return query([]);
        return query([company]);
      },
    },
    entries: { find: () => query([]) },
    promotions: {
      find: (filter) => {
        assert.equal(filter.status, 'active');
        return query([{
          _id: 'coupon-1',
          companyId: company._id,
          title: 'Spring cleaning',
          code: 'PRIVATE-CODE',
          discountPercent: 20,
          currency: 'XOF',
          status: 'active',
          createdAt: new Date('2026-01-02T00:00:00Z'),
          expiresAt: new Date('2026-02-02T00:00:00Z'),
        }]);
      },
    },
    now: () => new Date('2026-01-05T00:00:00Z'),
  });

  const result = await service.getPersonalizedFeed('firebase-1', { limit: 3 });

  assert.equal(result.length, 1);
  assert.equal(result[0].eventType, 'PROMOTION_CREATED');
  assert.equal(result[0].entityId, 'coupon-1');
  assert.deepEqual(result[0].snapshot, { title: 'Spring cleaning', discountPercent: 20, currency: 'XOF' });
  assert.equal(result[0].snapshot.code, undefined);
});

for (const respectServiceArea of [true, false]) {
  test(`personalized feed coverage filtering is opt-in (${respectServiceArea})`, async () => {
    let candidateFilter;
    const service = createBusinessDiscoveryFeedService({
      users: { findOne: () => query({ _id: 'user-1' }) },
      signals: { find: () => query([]) },
      hiddenBusinesses: { find: () => query([]) },
      followers: { find: () => query([]) },
      employees: { find: () => query([]) },
      companies: { find: (filter) => {
        if (!filter.ownerId) candidateFilter = filter;
        return query([]);
      } },
    });
    await service.getPersonalizedFeed('firebase-1', {
      latitude: 32.7, longitude: -97.1, city: 'Arlington', country: 'United States', respectServiceArea,
    });
    const coverage = candidateFilter.$and?.find((clause) => clause.$or?.some((part) => part['serviceArea.visibilityType'] === 'global'));
    assert.equal(Boolean(coverage), respectServiceArea);
  });
}