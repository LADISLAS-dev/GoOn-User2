'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createGamificationAdminService } = require('../services/gamificationAdminService');
const { createMerchantGamificationService } = require('../services/merchantGamificationService');

function chain(rows) {
  const query = {
    select: () => query,
    limit: () => query,
    sort: () => query,
    lean: async () => rows,
  };
  return query;
}

function adminModels(overrides = {}) {
  const base = {
    find: () => chain([]),
    findOne: () => ({ lean: async () => null }),
    findById: async () => null,
    create: async (data) => ({ ...data, _id: 'created-id' }),
    countDocuments: async () => 2,
    deleteOne: async () => ({ deletedCount: 1 }),
  };
  return {
    level: { ...base, ...(overrides.level || {}) },
    badge: { ...base, ...(overrides.badge || {}) },
    mission: { ...base, ...(overrides.mission || {}) },
    challenge: { ...base, ...(overrides.challenge || {}) },
    season: { ...base, ...(overrides.season || {}) },
  };
}

test('ensureDefaults delegates to the config service', async () => {
  let called = 0;
  const service = createGamificationAdminService({
    models: adminModels(),
    configService: { ensureDefaults: async () => { called += 1; } },
  });
  await service.ensureDefaults();
  assert.equal(called, 1);
});

test('creates a normalized level', async () => {
  let saved = null;
  const models = adminModels({
    level: { create: async (data) => { saved = data; return { ...data, _id: 'level-1' }; } },
  });
  const service = createGamificationAdminService({ models, configService: { ensureDefaults: async () => {} } });
  const created = await service.create('level', {
    key: 'Voyager', name: 'Voyager', threshold: '1234', rank: 7,
    benefits: ['Priorité', ''], active: true,
  });
  assert.equal(created._id, 'level-1');
  assert.equal(saved.key, 'voyager');
  assert.equal(saved.threshold, 1234);
  assert.deepEqual(saved.benefits, ['Priorité']);
});

test('rejects a duplicate key with status 409', async () => {
  const models = adminModels({ level: { findOne: () => ({ lean: async () => ({ _id: 'existing', key: 'bronze' }) }) } });
  const service = createGamificationAdminService({ models, configService: { ensureDefaults: async () => {} } });
  await assert.rejects(
    () => service.create('level', { key: 'bronze', name: 'Bronze bis', threshold: 600, rank: 9 }),
    (error) => error.status === 409,
  );
});

test('rejects an invalid badge condition', async () => {
  const models = adminModels();
  const service = createGamificationAdminService({ models, configService: { ensureDefaults: async () => {} } });
  await assert.rejects(
    () => service.create('badge', {
      key: 'bad', name: 'Bad', condition: { type: 'not_a_type', target: 1 }, pointsReward: 10,
    }),
    (error) => error.status === 400,
  );
});

test('rejects a season that ends before it starts', async () => {
  const models = adminModels();
  const service = createGamificationAdminService({ models, configService: { ensureDefaults: async () => {} } });
  await assert.rejects(
    () => service.create('season', {
      key: 'winter', name: 'Hiver', startsAt: '2026-12-31', endsAt: '2026-01-01',
    }),
    (error) => error.status === 400,
  );
});

test('a merchant challenge requires a company', async () => {
  const models = adminModels();
  const service = createGamificationAdminService({ models, configService: { ensureDefaults: async () => {} } });
  await assert.rejects(
    () => service.create('challenge', {
      key: 'merchant-one', name: 'Défi commerçant', scope: 'merchant',
      objectiveType: 'visits', target: 2, rewardPoints: 50,
    }),
    (error) => error.status === 400,
  );
});

test('updates a mission objective', async () => {
  const existing = {
    _id: 'mission-1', key: 'weekly_visits', name: 'Visiter', period: 'weekly',
    objective: { type: 'visits', target: 3 }, rewardPoints: 50,
    save: async () => existing,
    toObject() { return { ...this, save: undefined }; },
  };
  const models = adminModels({ mission: { findById: async () => existing } });
  const service = createGamificationAdminService({ models, configService: { ensureDefaults: async () => {} } });
  const updated = await service.update('mission', 'mission-1', { objective: { type: 'visits', target: 5 } });
  assert.equal(updated.objective.target, 5);
  assert.equal(existing.save instanceof Function, true);
});

test('refuses to delete the last active level', async () => {
  const existing = { _id: 'level-1', key: 'explorer', active: true };
  const models = adminModels({
    level: { findById: async () => existing, countDocuments: async () => 1 },
  });
  const service = createGamificationAdminService({ models, configService: { ensureDefaults: async () => {} } });
  await assert.rejects(
    () => service.remove('level', 'level-1'),
    (error) => error.status === 400,
  );
});

test('merchant summary handles an empty dataset', async () => {
  const service = createMerchantGamificationService({
    companies: { findById: () => chain([{ _id: 'company-1', name: 'Café' }]) },
    customers: { find: () => chain([]) },
    users: { find: () => chain([]) },
    accounts: { find: () => chain([]) },
    userGamification: { find: () => chain([]) },
    levels: { find: () => chain([]) },
    badges: { find: () => chain([]) },
    redemptions: { countDocuments: async () => 0, find: () => chain([]) },
    orders: { find: () => chain([]) },
    businessEvents: { find: () => chain([]) },
  });
  const summary = await service.getSummary('company-1', { days: 30 });
  assert.equal(summary.customers, 0);
  assert.equal(summary.linkedCustomers, 0);
  assert.equal(summary.gold, 0);
  assert.equal(summary.engagementRate, 0);
  assert.deepEqual(summary.levels, []);
});

test('merchant summary counts levels and engagement without private fields', async () => {
  const now = new Date('2026-12-11T12:00:00.000Z');
  const service = createMerchantGamificationService({
    now: () => now,
    companies: { findById: () => chain([{ _id: 'company-1', name: 'Café' }]) },
    customers: { find: () => chain([
      { name: 'Amina', email: 'AMINA@example.com' },
      { name: 'Paul', email: 'paul@example.com' },
      { name: 'Sans compte', email: '' },
    ]) },
    users: { find: () => chain([
      { _id: 'u1', name: 'Amina', email: 'amina@example.com' },
      { _id: 'u2', name: 'Paul', email: 'paul@example.com' },
    ]) },
    accounts: { find: () => chain([{ userId: 'u1', lifetimeEarnedPoints: 12000 }]) },
    userGamification: { find: () => chain([
      {
        userId: 'u1', levelKey: 'gold', lifetimePoints: 12000,
        badges: [{ key: 'first_review' }], claimedMissions: [{ key: 'daily_review', claimedAt: now }],
        streak: { current: 8 },
      },
      { userId: 'u2', levelKey: 'explorer', badges: [], claimedMissions: [], streak: { current: 0 } },
    ]) },
    levels: { find: () => chain([
      { key: 'explorer', name: 'Explorer', icon: '🌱', color: '#16a34a' },
      { key: 'gold', name: 'Gold', icon: '🥇', color: '#d97706' },
    ]) },
    badges: { find: () => chain([{ key: 'first_review', name: 'Premier avis', icon: '⭐' }]) },
    redemptions: {
      countDocuments: async () => 3,
      find: () => chain([{ userId: 'u1', confirmedAt: new Date('2026-12-10T10:00:00.000Z') }]),
    },
    orders: { find: () => chain([{ createdBy: 'u1', createdAt: new Date('2026-12-09T10:00:00.000Z') }]) },
    businessEvents: { find: () => chain([]) },
  });
  const summary = await service.getSummary('company-1', { days: 30 });
  assert.equal(summary.customers, 3);
  assert.equal(summary.linkedCustomers, 2);
  assert.equal(summary.gold, 1);
  assert.equal(summary.engagementRate, 50);
  assert.equal(summary.missionsClaimed, 1);
  assert.equal(summary.rewardsUsed, 3);
  assert.equal(summary.badges[0].name, 'Premier avis');
  assert.equal(summary.topCustomers[0].name, 'Amina');
  assert.equal(Object.hasOwn(summary.topCustomers[0], 'lifetimePoints'), false);
  assert.equal(JSON.stringify(summary).includes('@example.com'), false);
});
