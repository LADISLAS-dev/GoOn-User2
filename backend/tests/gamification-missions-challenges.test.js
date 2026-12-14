const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createGamificationMissionService,
  periodRange,
  periodKey,
} = require('../services/gamificationMissionService');
const {
  createGamificationChallengeService,
} = require('../services/gamificationChallengeService');

const NOW = new Date('2026-06-17T12:00:00.000Z');
const USER_ID = '507f1f77bcf86cd799439001';
const COMPANY_A = '507f1f77bcf86cd799439011';
const COMPANY_B = '507f1f77bcf86cd799439012';
const COMPANY_C = '507f1f77bcf86cd799439013';

function query(rows) {
  const builder = {
    sort() { return builder; },
    select() { return builder; },
    limit() { return builder; },
    lean: async () => rows,
  };
  return builder;
}

function point(companyId, at) {
  return { companyId, at: new Date(at).toISOString() };
}

function emptyActivity(overrides = {}) {
  return {
    visits: [], orders: [], reviews: [], rewards: [], follows: [],
    activeDays: [], categories: new Set(), ...overrides,
  };
}

function makeDoc(overrides = {}) {
  const doc = {
    userId: USER_ID,
    claimedMissions: [],
    challenges: [],
    badges: [],
    history: [],
    stats: {},
    ...overrides,
  };
  doc.save = async () => doc;
  return doc;
}

function missionService({
  missionRows = [],
  mission = null,
  doc = makeDoc(),
  activity = emptyActivity(),
  counts = {},
  categories = new Set(),
  granted = { granted: 10 },
} = {}) {
  const calls = { grants: [], notified: [], invalidated: 0, saved: 0 };
  const originalSave = doc.save;
  doc.save = async () => { calls.saved += 1; return originalSave(); };
  const service = createGamificationMissionService({
    missions: {
      find: () => query(missionRows),
      findOne: async () => mission,
    },
    userGamification: { findOne: async () => doc },
    configService: { getCurrentSeason: async () => ({ key: '2026-Q2', startsAt: new Date('2026-04-01T00:00:00Z'), endsAt: new Date('2026-06-30T23:59:59Z') }) },
    statsService: {
      collectActivity: async () => activity,
      collectCounts: async () => counts,
      resolveCategories: async () => categories,
    },
    rewardService: { grant: async (input) => { calls.grants.push(input); return granted; } },
    notify: async (input) => { calls.notified.push(input); return input; },
    profileService: { invalidate: async () => { calls.invalidated += 1; } },
    now: () => NOW,
  });
  return { service, calls, doc };
}

function challengeService({
  challengeRows = [],
  challenge = null,
  doc = makeDoc(),
  activity = emptyActivity(),
  companies = [],
  granted = { granted: 20 },
  companiesFind,
} = {}) {
  const calls = { grants: [], notified: [], invalidated: 0, saved: 0 };
  const originalSave = doc.save;
  doc.save = async () => { calls.saved += 1; return originalSave(); };
  const service = createGamificationChallengeService({
    challenges: {
      find: () => query(challengeRows),
      findOne: async () => challenge,
    },
    userGamification: { findOne: async () => doc },
    companies: {
      find: companiesFind || (() => query(companies)),
    },
    statsService: { collectActivity: async () => activity },
    rewardService: { grant: async (input) => { calls.grants.push(input); return granted; } },
    notify: async (input) => { calls.notified.push(input); return input; },
    profileService: { invalidate: async () => { calls.invalidated += 1; } },
    now: () => NOW,
  });
  return { service, calls, doc };
}

function visit(companyId, day = '2026-06-17T09:00:00Z') {
  return point(companyId, day);
}

test('periodRange returns UTC day, Monday week, month and season windows', () => {
  const daily = periodRange('daily', NOW);
  assert.equal(daily.start.toISOString(), '2026-06-17T00:00:00.000Z');
  assert.equal(daily.end.toISOString(), '2026-06-17T23:59:59.999Z');

  const weekly = periodRange('weekly', NOW);
  assert.equal(weekly.start.toISOString(), '2026-06-15T00:00:00.000Z');
  assert.equal(weekly.end.toISOString(), '2026-06-21T23:59:59.999Z');

  const monthly = periodRange('monthly', NOW);
  assert.equal(monthly.start.toISOString(), '2026-06-01T00:00:00.000Z');
  assert.equal(monthly.end.toISOString(), '2026-06-30T23:59:59.999Z');

  const seasonal = periodRange('seasonal', NOW, {
    startsAt: new Date('2026-04-01T00:00:00Z'), endsAt: new Date('2026-06-30T23:59:59Z'),
  });
  assert.equal(seasonal.start.toISOString(), '2026-04-01T00:00:00.000Z');
});

test('periodKey uses UTC keys for every period', () => {
  assert.equal(periodKey('daily', NOW), '2026-06-17');
  assert.equal(periodKey('weekly', NOW), '2026-W25');
  assert.equal(periodKey('monthly', NOW), '2026-06');
  assert.equal(periodKey('seasonal', NOW, { key: '2026-Q2' }), '2026-Q2');
});

test('mission list computes daily progress and summary', async () => {
  const mission = {
    key: 'daily_visit', name: 'Découvrir', period: 'daily', objective: { type: 'visits', target: 2 },
    rewardPoints: 10, active: true,
  };
  const { service } = missionService({
    missionRows: [mission],
    activity: emptyActivity({ visits: [visit(COMPANY_A), visit(COMPANY_B)] }),
  });
  const result = await service.listMissions(USER_ID);
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0].progress, 2);
  assert.equal(result.data[0].completed, true);
  assert.equal(result.data[0].claimed, false);
  assert.equal(result.data[0].periodKey, '2026-06-17');
  assert.equal(result.summary.completed, 1);
  assert.equal(result.summary.available, 1);
});

test('mission list counts only activity inside the period', async () => {
  const mission = {
    key: 'daily_visit', name: 'Découvrir', period: 'daily', objective: { type: 'visits', target: 1 },
    rewardPoints: 10, active: true,
  };
  const { service } = missionService({
    missionRows: [mission],
    activity: emptyActivity({
      visits: [visit(COMPANY_A, '2026-06-16T09:00:00Z'), visit(COMPANY_B, '2026-06-17T09:00:00Z')],
    }),
  });
  const result = await service.listMissions(USER_ID);
  assert.equal(result.data[0].rawProgress, 1);
});

test('categories mission counts distinct categories in the period', async () => {
  const mission = {
    key: 'monthly_categories', name: 'Catégories', period: 'monthly',
    objective: { type: 'categories', target: 5 }, rewardPoints: 100, active: true,
  };
  const { service } = missionService({
    missionRows: [mission],
    activity: emptyActivity({ visits: [visit(COMPANY_A), visit(COMPANY_B)] }),
    categories: new Set(['restaurant', 'beauty', 'retail']),
  });
  const result = await service.listMissions(USER_ID);
  assert.equal(result.data[0].rawProgress, 3);
  assert.equal(result.data[0].percent, 60);
});

test('profile_complete mission reads canonical counts', async () => {
  const mission = {
    key: 'profile_complete', name: 'Profil', period: 'monthly',
    objective: { type: 'profile_complete', target: 1 }, rewardPoints: 30, active: true,
  };
  const { service } = missionService({ missionRows: [mission], counts: { profileComplete: true } });
  const result = await service.listMissions(USER_ID);
  assert.equal(result.data[0].completed, true);
});

test('claimMission grants points once and records history', async () => {
  const mission = {
    key: 'daily_visit', name: 'Découvrir', period: 'daily',
    objective: { type: 'visits', target: 1 }, rewardPoints: 10, active: true,
  };
  const doc = makeDoc();
  const { service, calls } = missionService({
    mission, doc, activity: emptyActivity({ visits: [visit(COMPANY_A)] }),
  });
  const result = await service.claimMission(USER_ID, 'daily_visit');
  assert.equal(result.granted, 10);
  assert.equal(calls.grants.length, 1);
  assert.equal(calls.grants[0].sourceType, 'gamification_mission');
  assert.equal(calls.grants[0].sourceId, 'daily_visit:2026-06-17');
  assert.equal(doc.claimedMissions.length, 1);
  assert.equal(doc.history[0].type, 'mission');
  assert.equal(calls.notified.length, 1);
  assert.equal(calls.invalidated, 1);
  assert.equal(result.mission.claimed, true);
});

test('claimMission rejects an incomplete mission', async () => {
  const mission = {
    key: 'daily_visit', name: 'Découvrir', period: 'daily',
    objective: { type: 'visits', target: 3 }, rewardPoints: 10, active: true,
  };
  const { service, calls } = missionService({ mission, activity: emptyActivity() });
  await assert.rejects(() => service.claimMission(USER_ID, 'daily_visit'), (error) => error.status === 409);
  assert.equal(calls.grants.length, 0);
});

test('claimMission rejects a second claim for the same period', async () => {
  const mission = {
    key: 'daily_visit', name: 'Découvrir', period: 'daily',
    objective: { type: 'visits', target: 1 }, rewardPoints: 10, active: true,
  };
  const doc = makeDoc({
    claimedMissions: [{ key: 'daily_visit', periodKey: '2026-06-17', claimedAt: NOW, points: 10 }],
  });
  const { service, calls } = missionService({
    mission, doc, activity: emptyActivity({ visits: [visit(COMPANY_A)] }),
  });
  await assert.rejects(() => service.claimMission(USER_ID, 'daily_visit'), (error) => error.status === 409);
  assert.equal(calls.grants.length, 0);
});

test('claimMission returns 404 for an unknown mission', async () => {
  const { service } = missionService({ mission: null });
  await assert.rejects(() => service.claimMission(USER_ID, 'unknown'), (error) => error.status === 404);
});

test('listMissions skips missions outside their date window', async () => {
  const mission = {
    key: 'expired', name: 'Expirée', period: 'daily', objective: { type: 'visits', target: 1 },
    rewardPoints: 10, active: true, expiresAt: new Date('2026-06-10T00:00:00Z'),
  };
  const { service } = missionService({ missionRows: [mission] });
  const result = await service.listMissions(USER_ID);
  assert.equal(result.data.length, 0);
});

test('challenge progress counts distinct businesses', async () => {
  const challenge = {
    key: 'discover_5', name: 'Découvrir', scope: 'personal', objectiveType: 'new_businesses',
    target: 2, rewardPoints: 150, active: true,
  };
  const { service } = challengeService({
    challengeRows: [challenge],
    activity: emptyActivity({ visits: [visit(COMPANY_A), visit(COMPANY_A), visit(COMPANY_B)] }),
  });
  const result = await service.listChallenges(USER_ID);
  assert.equal(result.data[0].rawProgress, 2);
  assert.equal(result.data[0].completed, true);
});

test('merchant challenge only counts visits to its company', async () => {
  const challenge = {
    key: 'merchant_visits', name: 'Chez nous', scope: 'merchant', companyId: COMPANY_A,
    objectiveType: 'visits', target: 2, rewardPoints: 50, active: true,
  };
  const { service } = challengeService({
    challengeRows: [challenge],
    activity: emptyActivity({ visits: [visit(COMPANY_A), visit(COMPANY_B)] }),
  });
  const result = await service.listChallenges(USER_ID);
  assert.equal(result.data[0].rawProgress, 1);
  assert.equal(result.data[0].completed, false);
});

test('city challenge filters visits through company location', async () => {
  const challenge = {
    key: 'city_visits', name: 'Ville', scope: 'city', city: 'Douala',
    objectiveType: 'visits', target: 3, rewardPoints: 90, active: true,
  };
  const { service } = challengeService({
    challengeRows: [challenge],
    companies: [
      { _id: COMPANY_A, city: 'Douala' },
      { _id: COMPANY_B, address: { city: 'Yaoundé' } },
      { _id: COMPANY_C, city: 'Douala' },
    ],
    activity: emptyActivity({ visits: [visit(COMPANY_A), visit(COMPANY_B), visit(COMPANY_C)] }),
  });
  const result = await service.listChallenges(USER_ID);
  assert.equal(result.data[0].rawProgress, 2);
});

test('joinChallenge is idempotent and persists one entry', async () => {
  const challenge = {
    key: 'discover_5', name: 'Découvrir', scope: 'personal', objectiveType: 'new_businesses',
    target: 1, rewardPoints: 150, active: true,
  };
  const doc = makeDoc();
  const { service, calls } = challengeService({ challenge, challengeRows: [challenge], doc });
  const first = await service.joinChallenge(USER_ID, 'discover_5');
  const second = await service.joinChallenge(USER_ID, 'discover_5');
  assert.equal(first.alreadyJoined, false);
  assert.equal(second.alreadyJoined, true);
  assert.equal(doc.challenges.length, 1);
  assert.equal(calls.saved, 1);
});

test('claimChallenge requires a join first', async () => {
  const challenge = {
    key: 'discover_5', name: 'Découvrir', scope: 'personal', objectiveType: 'new_businesses',
    target: 1, rewardPoints: 150, active: true,
  };
  const { service, calls } = challengeService({
    challengeRows: [challenge],
    activity: emptyActivity({ visits: [visit(COMPANY_A)] }),
  });
  await assert.rejects(() => service.claimChallenge(USER_ID, 'discover_5'), (error) => error.status === 409);
  assert.equal(calls.grants.length, 0);
});

test('claimChallenge grants points after a completed joined challenge', async () => {
  const challenge = {
    key: 'discover_5', name: 'Découvrir', scope: 'personal', objectiveType: 'new_businesses',
    target: 1, rewardPoints: 150, active: true,
  };
  const doc = makeDoc({
    challenges: [{ key: 'discover_5', joinedAt: NOW, completedAt: null, claimedAt: null }],
  });
  const { service, calls } = challengeService({
    challenge, challengeRows: [challenge], doc,
    activity: emptyActivity({ visits: [visit(COMPANY_A)] }),
  });
  const result = await service.claimChallenge(USER_ID, 'discover_5');
  assert.equal(result.granted, 20);
  assert.equal(calls.grants[0].sourceType, 'gamification_challenge');
  assert.equal(calls.notified.length, 1);
  assert.equal(calls.invalidated, 1);
  assert.equal(doc.challenges[0].claimedAt.getTime(), NOW.getTime());
});

test('expired challenges are excluded from the list', async () => {
  const challenge = {
    key: 'old', name: 'Ancien', scope: 'personal', objectiveType: 'visits',
    target: 1, rewardPoints: 10, active: true, expiresAt: new Date('2026-06-01T00:00:00Z'),
  };
  const { service } = challengeService({ challengeRows: [challenge] });
  const result = await service.listChallenges(USER_ID);
  assert.equal(result.data.length, 0);
});
