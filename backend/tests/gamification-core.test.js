const test = require('node:test');
const assert = require('node:assert/strict');
const UserGamification = require('../models/UserGamification');
const {
  createGamificationProfileService,
  computeStreak,
  resolveLevel,
} = require('../services/gamificationProfileService');
const { createGamificationRewardService, MAX_GRANT } = require('../services/gamificationRewardService');
const { createGamificationStatsService, ACTIVITY_LIMIT } = require('../services/gamificationStatsService');
const {
  createGamificationConfigService,
  DEFAULT_LEVELS,
  DEFAULT_BADGES,
  DEFAULT_MISSIONS,
  DEFAULT_CHALLENGES,
  DEFAULT_BONUSES,
} = require('../services/gamificationConfigService');

const USER_ID = '507f1f77bcf86cd799439011';
const COMPANY_ONE = '507f1f77bcf86cd799439021';
const COMPANY_TWO = '507f1f77bcf86cd799439022';
const NOW = new Date('2026-06-15T12:00:00.000Z');

function query(rows) {
  const builder = {
    select() { return builder; },
    sort() { return builder; },
    limit() { return builder; },
    session() { return builder; },
    lean: async () => rows,
  };
  return builder;
}

function rewardGrantFake({ existing = null, failCreate = null } = {}) {
  const state = { created: [], accountUpdates: [], transactionSearches: [] };
  const accounts = {
    async findOneAndUpdate(filter, update, options) {
      state.accountUpdates.push({ filter, update, options });
      return { _id: 'account-1', availablePoints: 125 };
    },
  };
  const transactions = {
    findOne(filter) {
      state.transactionSearches.push(filter);
      return query(existing);
    },
    async create(rows) {
      if (failCreate) throw failCreate;
      state.created.push(...rows);
      return rows;
    },
  };
  return { state, accounts, transactions };
}

/* ---------------- levels ---------------- */

test('resolveLevel places a new user at Explorer', () => {
  const resolved = resolveLevel(DEFAULT_LEVELS, 0);
  assert.equal(resolved.level.key, 'explorer');
  assert.equal(resolved.nextLevel.key, 'bronze');
  assert.equal(resolved.progress.remaining, 500);
  assert.equal(resolved.progress.percent, 0);
});

test('resolveLevel promotes at the exact Gold threshold', () => {
  const resolved = resolveLevel(DEFAULT_LEVELS, 5000);
  assert.equal(resolved.level.key, 'gold');
  assert.equal(resolved.nextLevel.key, 'platinum');
});

test('resolveLevel reaches Diamond with no next level and full progress', () => {
  const resolved = resolveLevel(DEFAULT_LEVELS, 30000);
  assert.equal(resolved.level.key, 'diamond');
  assert.equal(resolved.nextLevel, null);
  assert.equal(resolved.progress.percent, 100);
  assert.equal(resolved.progress.remaining, 0);
});

test('resolveLevel clamps progress and sorts unsorted thresholds', () => {
  const unsorted = [
    { key: 'high', name: 'High', threshold: 1000, rank: 3, active: true },
    { key: 'base', name: 'Base', threshold: 0, rank: 1, active: true },
    { key: 'mid', name: 'Mid', threshold: 500, rank: 2, active: true },
  ];
  const resolved = resolveLevel(unsorted, 600);
  assert.equal(resolved.level.key, 'mid');
  assert.equal(resolved.nextLevel.key, 'high');
  assert.equal(resolved.progress.percent, 20);
  assert.equal(resolved.progress.remaining, 400);
});

/* ---------------- streak ---------------- */

test('computeStreak counts three consecutive active days', () => {
  const result = computeStreak(['2026-06-13', '2026-06-14', '2026-06-15'], NOW);
  assert.equal(result.current, 3);
  assert.equal(result.best, 3);
  assert.equal(result.lastActiveDay, '2026-06-15');
});

test('computeStreak keeps the streak when today is inactive', () => {
  const result = computeStreak(['2026-06-12', '2026-06-13', '2026-06-14'], NOW);
  assert.equal(result.current, 3);
});

test('computeStreak tolerates one missed day', () => {
  const result = computeStreak(['2026-06-12', '2026-06-14', '2026-06-15'], NOW);
  assert.equal(result.current, 3);
});

test('computeStreak resets after two missed days', () => {
  const result = computeStreak(['2026-06-10', '2026-06-11'], NOW);
  assert.equal(result.current, 0);
  assert.equal(result.best, 2);
});

test('computeStreak reports the best historical run', () => {
  const result = computeStreak(
    ['2026-06-10', '2026-06-11', '2026-06-12', '2026-06-14', '2026-06-15'],
    NOW,
  );
  assert.equal(result.best, 3);
  assert.equal(result.current, 5);
});

test('computeStreak returns zero without activity and ignores future days', () => {
  assert.deepEqual(computeStreak([], NOW), { current: 0, best: 0, lastActiveDay: '' });
  const result = computeStreak(['2026-06-15', '2026-06-16', '2026-06-17'], NOW);
  assert.equal(result.current, 1);
  assert.equal(result.lastActiveDay, '2026-06-15');
});

/* ---------------- rewards ---------------- */

test('reward grant writes the ledger and increments the account', async () => {
  const fake = rewardGrantFake();
  const service = createGamificationRewardService({
    accounts: fake.accounts,
    transactions: fake.transactions,
    runTransaction: async (fn) => fn(null),
  });
  const result = await service.grant({
    userId: USER_ID, points: 50, sourceType: 'gamification_mission', sourceId: 'daily_visit:2026-06-15',
  });
  assert.equal(result.granted, 50);
  assert.equal(result.duplicate, false);
  assert.equal(fake.state.accountUpdates.length, 1);
  assert.equal(fake.state.accountUpdates[0].update.$inc.availablePoints, 50);
  assert.equal(fake.state.accountUpdates[0].update.$inc.lifetimeEarnedPoints, 50);
  assert.equal(fake.state.created.length, 1);
  assert.equal(fake.state.created[0].idempotencyKey, `gamification:gamification_mission:${USER_ID}:daily_visit:2026-06-15`);
});

test('reward grant is a no-op on a duplicate idempotency key', async () => {
  const fake = rewardGrantFake({ existing: { _id: 'tx-1' } });
  const service = createGamificationRewardService({
    accounts: fake.accounts,
    transactions: fake.transactions,
    runTransaction: async (fn) => fn(null),
  });
  const result = await service.grant({
    userId: USER_ID, points: 50, sourceType: 'gamification_badge', sourceId: 'first_purchase',
  });
  assert.deepEqual(result, { granted: 0, duplicate: true });
  assert.equal(fake.state.accountUpdates.length, 0);
  assert.equal(fake.state.created.length, 0);
});

test('reward grant ignores unknown source types and non-positive points', async () => {
  const fake = rewardGrantFake();
  const service = createGamificationRewardService({
    accounts: fake.accounts,
    transactions: fake.transactions,
    runTransaction: async (fn) => fn(null),
  });
  assert.deepEqual(await service.grant({ userId: USER_ID, points: 10, sourceType: 'unknown', sourceId: 'x' }), { granted: 0, duplicate: false });
  assert.deepEqual(await service.grant({ userId: USER_ID, points: 0, sourceType: 'gamification_badge', sourceId: 'x' }), { granted: 0, duplicate: false });
  assert.deepEqual(await service.grant({ userId: USER_ID, points: -5, sourceType: 'gamification_badge', sourceId: 'x' }), { granted: 0, duplicate: false });
  assert.equal(fake.state.transactionSearches.length, 0);
});

test('reward grant rejects a bonus above the cap', async () => {
  const fake = rewardGrantFake();
  const service = createGamificationRewardService({
    accounts: fake.accounts,
    transactions: fake.transactions,
    runTransaction: async (fn) => fn(null),
  });
  await assert.rejects(
    () => service.grant({ userId: USER_ID, points: MAX_GRANT + 1, sourceType: 'gamification_badge', sourceId: 'x' }),
    /trop élevé/,
  );
});

test('reward grant reports a duplicate when the unique index wins the race', async () => {
  const fake = rewardGrantFake({ failCreate: Object.assign(new Error('duplicate'), { code: 11000 }) });
  const service = createGamificationRewardService({
    accounts: fake.accounts,
    transactions: fake.transactions,
    runTransaction: async (fn) => fn(null),
  });
  const result = await service.grant({
    userId: USER_ID, points: 25, sourceType: 'gamification_streak', sourceId: 'streak-7',
  });
  assert.deepEqual(result, { granted: 0, duplicate: true });
});

/* ---------------- stats ---------------- */

function statsFake({ activityRows = [] } = {}) {
  const calls = { limits: [], aggregates: [] };
  const tracked = (rows) => {
    const builder = query(rows);
    const originalLimit = builder.limit;
    builder.limit = (value) => { calls.limits.push(value); return originalLimit.call(builder, value); };
    return builder;
  };
  const countMap = {
    orders: 3, reviews: 2, visits: 4, redemptions: 1, followers: 5,
  };
  const orders = {
    async countDocuments() { return countMap.orders; },
    find() { return tracked(activityRows.filter((row) => row.kind === 'order')); },
  };
  const appreciations = {
    async countDocuments() { return countMap.reviews; },
    find() { return tracked(activityRows.filter((row) => row.kind === 'review')); },
  };
  const redemptions = {
    async countDocuments() { return countMap.redemptions; },
    find() { return tracked(activityRows.filter((row) => row.kind === 'reward')); },
  };
  const followers = {
    async countDocuments() { return countMap.followers; },
    find() { return tracked(activityRows.filter((row) => row.kind === 'follow')); },
  };
  const businessEvents = {
    async countDocuments() { return countMap.visits; },
    async aggregate(pipeline) {
      calls.aggregates.push(pipeline);
      return [{ _id: COMPANY_ONE }, { _id: COMPANY_TWO }];
    },
    find() { return tracked(activityRows.filter((row) => row.kind === 'visit')); },
  };
  const companies = {
    find() {
      return query([
        { categoryId: 'restaurant', categoryIds: ['cafe'] },
        { categoryId: 'restaurant', categoryIds: [] },
      ]);
    },
  };
  const users = {
    findById() {
      return query({ _id: USER_ID, name: 'Ada', avatar: 'avatar.jpg', bio: '', createdAt: new Date('2025-01-01') });
    },
  };
  const accounts = {
    findOne() { return query({ lifetimeEarnedPoints: 4200, lifetimeSpentPoints: 300 }); },
  };
  return { calls, orders, appreciations, redemptions, followers, businessEvents, companies, users, accounts };
}

test('stats counts aggregate every activity source and unique categories', async () => {
  const fake = statsFake();
  const service = createGamificationStatsService({
    businessEvents: fake.businessEvents,
    orders: fake.orders,
    appreciations: fake.appreciations,
    redemptions: fake.redemptions,
    followers: fake.followers,
    companies: fake.companies,
    users: fake.users,
    accounts: fake.accounts,
  });
  const counts = await service.collectCounts(USER_ID);
  assert.equal(counts.orders, 3);
  assert.equal(counts.reviews, 2);
  assert.equal(counts.visits, 4);
  assert.equal(counts.rewardsUsed, 1);
  assert.equal(counts.follows, 5);
  assert.equal(counts.categories, 2);
  assert.equal(counts.profileComplete, true);
  assert.equal(counts.points, 4200);
  assert.equal(counts.pointsSpent, 300);
  assert.equal(fake.calls.aggregates[0][2].$limit, ACTIVITY_LIMIT);
});

test('stats activity builds active days, categories and caps every source', async () => {
  const rows = [
    { kind: 'visit', businessId: COMPANY_ONE, occurredAt: '2026-06-15T09:00:00.000Z' },
    { kind: 'order', companyId: COMPANY_ONE, createdAt: '2026-06-14T09:00:00.000Z' },
    { kind: 'review', companyId: COMPANY_TWO, createdAt: '2026-06-13T09:00:00.000Z' },
    { kind: 'reward', companyId: COMPANY_ONE, confirmedAt: '2026-06-12T09:00:00.000Z', createdAt: '2026-06-01T09:00:00.000Z' },
    { kind: 'follow', companyId: COMPANY_TWO, createdAt: '2026-06-11T09:00:00.000Z' },
  ];
  const fake = statsFake({ activityRows: rows });
  const service = createGamificationStatsService({
    businessEvents: fake.businessEvents,
    orders: fake.orders,
    appreciations: fake.appreciations,
    redemptions: fake.redemptions,
    followers: fake.followers,
    companies: fake.companies,
    users: fake.users,
    accounts: fake.accounts,
    now: () => NOW,
  });
  const activity = await service.collectActivity({ userId: USER_ID, from: '2026-06-01T00:00:00.000Z', to: NOW });
  assert.deepEqual(activity.activeDays, ['2026-06-11', '2026-06-12', '2026-06-13', '2026-06-14', '2026-06-15']);
  assert.equal(activity.visits.length, 1);
  assert.equal(activity.orders.length, 1);
  assert.equal(activity.reviews.length, 1);
  assert.equal(activity.rewards.length, 1);
  assert.equal(activity.follows.length, 1);
  assert.equal(activity.rewards[0].at, '2026-06-12T09:00:00.000Z');
  assert.equal(activity.categories.size, 2);
  assert.equal(fake.calls.limits.filter((value) => value === ACTIVITY_LIMIT).length, 5);
});

/* ---------------- config defaults ---------------- */

test('ensureDefaults seeds every catalog with setOnInsert only', async () => {
  const calls = { bulk: [], season: [] };
  const model = () => ({
    async bulkWrite(operations) { calls.bulk.push(operations); return { ok: 1 }; },
  });
  const service = createGamificationConfigService({
    levels: model(),
    badges: model(),
    missions: model(),
    challenges: model(),
    bonuses: model(),
    seasons: {
      async updateOne(filter, update, options) { calls.season.push({ filter, update, options }); },
    },
    now: () => NOW,
  });
  await service.ensureDefaults();
  assert.equal(calls.bulk.length, 5);
  assert.equal(calls.bulk[0].length, DEFAULT_LEVELS.length);
  assert.equal(calls.bulk[1].length, DEFAULT_BADGES.length);
  assert.equal(calls.bulk[2].length, DEFAULT_MISSIONS.length);
  assert.equal(calls.bulk[3].length, DEFAULT_CHALLENGES.length);
  assert.equal(calls.bulk[4].length, DEFAULT_BONUSES.length);
  for (const operations of calls.bulk) {
    for (const operation of operations) {
      assert.equal(operation.updateOne.upsert, true);
      assert.ok(operation.updateOne.update.$setOnInsert);
      assert.equal(operation.updateOne.update.$set, undefined);
    }
  }
  assert.equal(calls.season.length, 1);
  assert.equal(calls.season[0].options.upsert, true);
  assert.equal(calls.season[0].filter.key, 'season-2026-q2');
});

/* ---------------- profile shaping ---------------- */

function profileService(badgeList = []) {
  return createGamificationProfileService({
    levels: { find: () => query(DEFAULT_LEVELS) },
    badges: { find: () => query(badgeList) },
    userGamification: UserGamification,
    accounts: { findOne: () => query({ lifetimeEarnedPoints: 600 }) },
    statsService: {
      collectCounts: async () => ({ orders: 1, reviews: 1, visits: 2, rewardsUsed: 0, follows: 0, categories: 1, referrals: 0, profileComplete: false }),
      collectStreakDays: async () => [],
      collectProfileExtras: async () => ({}),
    },
    rewardService: { grant: async () => ({ granted: 0 }) },
    notify: async () => null,
    now: () => NOW,
  });
}

test('buildProfile marks earned and locked badges and shows progress', () => {
  const definitions = [
    { key: 'first_review', name: 'Premier avis', icon: '⭐', condition: { type: 'reviews', target: 1 } },
    { key: 'visits_10', name: '10 visites', icon: '📍', condition: { type: 'visits', target: 10 } },
  ];
  const service = profileService(definitions);
  const doc = {
    userId: USER_ID,
    lifetimePoints: 600,
    levelKey: 'bronze',
    badges: [{ key: 'first_review', earnedAt: NOW }],
    claimedMissions: [],
    streak: { current: 3, best: 5, lastActiveDay: '2026-06-15', milestones: [] },
    history: [],
    stats: { visits: 2 },
    computedAt: NOW,
  };
  const profile = service.buildProfile(doc, DEFAULT_LEVELS, definitions, { memberSince: NOW });
  assert.equal(profile.level.key, 'bronze');
  assert.equal(profile.nextLevel.key, 'silver');
  assert.equal(profile.level.progress.remaining, 1400);
  assert.equal(profile.badges.find((badge) => badge.key === 'first_review').earned, true);
  assert.equal(profile.badges.find((badge) => badge.key === 'visits_10').earned, false);
  assert.equal(profile.stats.badges, 1);
  assert.equal(profile.streak.nextMilestone, 7);
});

test('buildProfile reports no next level at Diamond', () => {
  const service = profileService([]);
  const profile = service.buildProfile({
    userId: USER_ID,
    lifetimePoints: 30000,
    levelKey: 'diamond',
    badges: [],
    claimedMissions: [],
    streak: { current: 0, best: 0, milestones: [] },
    history: [],
    stats: {},
    computedAt: NOW,
  }, DEFAULT_LEVELS, [], {});
  assert.equal(profile.level.key, 'diamond');
  assert.equal(profile.nextLevel, null);
  assert.equal(profile.level.progress.percent, 100);
});

test('getHistory paginates the newest entries first', async () => {
  const history = Array.from({ length: 5 }, (_, index) => ({ type: 'badge', title: `Badge ${index}`, at: NOW }));
  const service = createGamificationProfileService({
    userGamification: { findOne: () => query({ history }) },
    levels: { find: () => query(DEFAULT_LEVELS) },
    badges: { find: () => query([]) },
    accounts: { findOne: () => query(null) },
    statsService: {},
    rewardService: { grant: async () => ({ granted: 0 }) },
    notify: async () => null,
    now: () => NOW,
  });
  const page = await service.getHistory(USER_ID, { page: 2, limit: 2 });
  assert.equal(page.data.length, 2);
  assert.equal(page.data[0].title, 'Badge 2');
  assert.equal(page.pagination.total, 5);
  assert.equal(page.pagination.pages, 3);
});
