const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createMerchantCrmService,
  csvEscape,
  levelForPoints,
} = require('../services/merchantCrmService');
const {
  createMerchantReviewService,
  normalizeDistribution,
} = require('../services/merchantReviewService');

const COMPANY_ID = '507f1f77bcf86cd799439011';
const CUSTOMER_ALICE = '507f1f77bcf86cd799439021';
const CUSTOMER_BOB = '507f1f77bcf86cd799439022';
const USER_ALICE = '507f1f77bcf86cd799439031';
const USER_ACTOR = '507f1f77bcf86cd799439032';
const REVIEW_ID = '507f1f77bcf86cd799439041';

function chain(rows) {
  const query = {
    select() { return query; },
    sort() { return query; },
    skip() { return query; },
    limit() { return query; },
    populate() { return query; },
    lean: async () => rows,
  };
  return query;
}

function stubModel(rows) {
  return {
    find: () => chain(rows),
    findOne: () => chain(Array.isArray(rows) ? rows[0] || null : rows),
    countDocuments: async () => (Array.isArray(rows) ? rows.length : 0),
  };
}

function buildCrm(overrides = {}) {
  const isolated = new Set(overrides.keys || []);
  const customerRows = [
    { _id: CUSTOMER_ALICE, name: 'Alice Martin', email: 'alice@example.com', phone: '0600000001', status: 'active', tags: ['vip'], notes: '', isFavorite: true, createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-02-01') },
    { _id: CUSTOMER_BOB, name: 'Bob Durand', email: 'bob@example.com', phone: '', status: 'lead', tags: [], notes: '', isFavorite: false, createdAt: new Date('2026-01-05'), updatedAt: new Date('2026-01-06') },
  ];
  const customers = overrides.customers || {
    find: () => chain(customerRows),
    findOne: () => chain(customerRows[0]),
    countDocuments: async () => 2,
  };
  const salesOrders = isolated.has('salesOrders') ? overrides.salesOrders : stubModel([
    { customerId: CUSTOMER_ALICE, createdBy: USER_ALICE, paidMinor: 5000, currency: 'USD', createdAt: new Date('2026-02-02') },
    { customerId: null, createdBy: USER_ALICE, paidMinor: 2500, currency: 'USD', createdAt: new Date('2026-02-03') },
  ]);
  return createMerchantCrmService({
    customers,
    salesOrders,
    appointments: overrides.appointments || stubModel([
      { senderId: USER_ALICE, paidMinor: 1000, currency: 'USD', createdAt: new Date('2026-02-04') },
    ]),
    users: overrides.users || stubModel([{ _id: USER_ALICE, name: 'Alice Martin', email: 'alice@example.com', avatar: 'alice.png' }]),
    loyaltyAccounts: overrides.loyaltyAccounts || stubModel([{ userId: USER_ALICE, pointsBalance: 600, currency: 'USD' }]),
    appreciations: overrides.appreciations || stubModel([{ reviewerId: USER_ALICE, rating: 5, createdAt: new Date('2026-02-05') }]),
    redemptions: overrides.redemptions || stubModel([{ userId: USER_ALICE, status: 'redeemed', pointsSpent: 100 }]),
    now: () => new Date('2026-03-01T10:00:00Z'),
  });
}

test('levelForPoints applies the Bronze, Silver, Gold and Platinum thresholds', () => {
  assert.equal(levelForPoints(0).key, 'bronze');
  assert.equal(levelForPoints(499).key, 'bronze');
  assert.equal(levelForPoints(500).key, 'silver');
  assert.equal(levelForPoints(1999).key, 'silver');
  assert.equal(levelForPoints(2000).key, 'gold');
  assert.equal(levelForPoints(4999).key, 'gold');
  assert.equal(levelForPoints(5000).key, 'platinum');
  assert.equal(levelForPoints('bad').key, 'bronze');
});

test('csvEscape quotes commas, quotes and new lines', () => {
  assert.equal(csvEscape('simple'), 'simple');
  assert.equal(csvEscape('Dupont, Jean'), '"Dupont, Jean"');
  assert.equal(csvEscape('a"b'), '"a""b"');
  assert.equal(csvEscape('a\nb'), '"a\nb"');
  assert.equal(csvEscape(null), '');
});

test('listCustomers merges orders, appointments, points, reviews and rewards', async () => {
  const service = buildCrm();
  const result = await service.listCustomers({ companyId: COMPANY_ID, page: 1, limit: 25 });
  assert.equal(result.data.length, 2);
  assert.equal(result.pagination.total, 2);
  const alice = result.data.find((row) => row.email === 'alice@example.com');
  assert.equal(alice.ordersCount, 2);
  assert.equal(alice.appointmentsCount, 1);
  assert.equal(alice.spendMinor, 8500);
  assert.equal(alice.points, 600);
  assert.equal(alice.level, 'silver');
  assert.equal(alice.reviewsCount, 1);
  assert.equal(alice.rewardsUsed, 1);
  assert.equal(alice.photo, 'alice.png');
  assert.equal(alice.lastVisitAt.toISOString(), '2026-02-04T00:00:00.000Z');
  const bob = result.data.find((row) => row.email === 'bob@example.com');
  assert.equal(bob.spendMinor, 0);
  assert.equal(bob.level, 'bronze');
});

test('listCustomers paginates after sorting', async () => {
  const service = buildCrm();
  const first = await service.listCustomers({ companyId: COMPANY_ID, sort: 'spend', page: 1, limit: 1 });
  assert.equal(first.data.length, 1);
  assert.equal(first.data[0].email, 'alice@example.com');
  assert.equal(first.pagination.page, 1);
  assert.equal(first.pagination.pages, 2);
  const second = await service.listCustomers({ companyId: COMPANY_ID, sort: 'spend', page: 2, limit: 1 });
  assert.equal(second.data[0].email, 'bob@example.com');
});

test('listCustomers forwards search, status and favourite filters', async () => {
  let captured = null;
  const customers = {
    find: (filter) => { captured = filter; return chain([]); },
    countDocuments: async () => 0,
  };
  const service = buildCrm({ customers });
  await service.listCustomers({ companyId: COMPANY_ID, q: 'ali.ce', status: 'active', favorite: '1' });
  assert.equal(captured.companyId.toString(), COMPANY_ID);
  assert.equal(captured.status, 'active');
  assert.equal(captured.isFavorite, true);
  assert.equal(captured.$or[0].name.test('ali.ce'), true);
  assert.equal(captured.$or[0].name.test('alice'), false);
});

test('listCustomers rejects an invalid company id', async () => {
  const service = buildCrm();
  await assert.rejects(() => service.listCustomers({ companyId: 'nope' }), (error) => error.status === 400);
});

test('getCustomer returns the profile and the last history rows', async () => {
  const service = buildCrm();
  const profile = await service.getCustomer({ companyId: COMPANY_ID, customerId: CUSTOMER_ALICE });
  assert.equal(profile.name, 'Alice Martin');
  assert.equal(profile.history.orders.length, 2);
  assert.equal(profile.history.appointments.length, 1);
  assert.equal(profile.history.reviews.length, 1);
  assert.equal(profile.history.rewards.length, 1);
});

test('getCustomer returns 404 for an unknown customer', async () => {
  const service = buildCrm({
    customers: { find: () => chain([]), findOne: () => chain(null), countDocuments: async () => 0 },
  });
  await assert.rejects(
    () => service.getCustomer({ companyId: COMPANY_ID, customerId: CUSTOMER_ALICE }),
    (error) => error.status === 404,
  );
});

test('setFavorite updates only a customer of the company', async () => {
  let capturedFilter = null;
  const customers = {
    find: () => chain([]),
    countDocuments: async () => 0,
    findOneAndUpdate: (filter, update) => {
      capturedFilter = filter;
      assert.equal(update.$set.isFavorite, true);
      return chain({ _id: CUSTOMER_ALICE, isFavorite: true });
    },
  };
  const service = buildCrm({ customers });
  const result = await service.setFavorite({ companyId: COMPANY_ID, customerId: CUSTOMER_ALICE, favorite: true });
  assert.equal(result.isFavorite, true);
  assert.equal(capturedFilter.companyId.toString(), COMPANY_ID);
});

test('exportCustomersCsv returns a BOM, a header row and the customer rows', async () => {
  const service = buildCrm();
  const exported = await service.exportCustomersCsv({ companyId: COMPANY_ID });
  assert.equal(exported.contentType, 'text/csv; charset=utf-8');
  assert.equal(exported.body.charCodeAt(0), 0xFEFF);
  assert.match(exported.body, /Nom,Email,Téléphone/);
  assert.match(exported.body, /Alice Martin/);
  assert.match(exported.body, /85\.00/);
});

function buildReviews({ rows = [], distribution = [], trend = [], replied = 3, total = 6 } = {}) {
  return createMerchantReviewService({
    appreciations: {
      find: () => chain(rows),
      countDocuments: async (filter) => (filter.businessResponse ? replied : total),
      aggregate: async (pipeline) => (pipeline[0].$match.hiddenAt === null && JSON.stringify(pipeline).includes('$dateToString') ? trend : distribution),
      updateOne: async () => ({ modifiedCount: 1 }),
    },
    users: stubModel([{ _id: USER_ALICE, name: 'Alice', email: 'alice@example.com', avatar: 'a.png' }]),
    reports: { create: async (doc) => ({ ...doc, _id: '507f1f77bcf86cd799439099' }) },
    now: () => new Date('2026-03-01T10:00:00Z'),
  });
}

test('listReviews maps populated reviewers and hidden state', async () => {
  const service = buildReviews({ rows: [{
    _id: REVIEW_ID,
    appointmentId: '507f1f77bcf86cd799439051',
    reviewerId: { _id: USER_ALICE, name: 'Alice', email: 'alice@example.com', avatar: 'a.png' },
    rating: 4,
    liked: true,
    comment: 'Très bien',
    businessResponse: '',
    hiddenAt: null,
    createdAt: new Date('2026-02-01'),
  }] });
  const result = await service.listReviews({ companyId: COMPANY_ID });
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0].reviewer.name, 'Alice');
  assert.equal(result.data[0].hidden, false);
  assert.equal(result.data[0].rating, 4);
});

test('listReviews forwards rating, reply and hidden filters', async () => {
  let captured = null;
  const service = createMerchantReviewService({
    appreciations: {
      find: (filter) => { captured = filter; return chain([]); },
      countDocuments: async () => 0,
      aggregate: async () => [],
    },
    reports: { create: async () => ({}) },
  });
  await service.listReviews({ companyId: COMPANY_ID, rating: '2', replied: '1', hidden: '0' });
  assert.equal(captured.rating, 2);
  assert.deepEqual(captured.businessResponse, { $nin: ['', null] });
  assert.equal(captured.hiddenAt, null);
});

test('getSummary computes average, distribution and replies', async () => {
  const service = buildReviews({
    distribution: [{ _id: 5, count: 3 }, { _id: 4, count: 2 }, { _id: 1, count: 1 }],
    trend: [{ _id: '2026-02', average: 4.2, count: 6 }],
    replied: 3,
    total: 6,
  });
  const summary = await service.getSummary({ companyId: COMPANY_ID });
  assert.equal(summary.total, 6);
  assert.equal(summary.average, 4);
  assert.equal(summary.distribution[5], 3);
  assert.equal(summary.satisfied, 5);
  assert.equal(summary.unsatisfied, 1);
  assert.equal(summary.repliedRate, 50);
  assert.deepEqual(summary.trend, [{ month: '2026-02', average: 4.2, count: 6 }]);
});

test('normalizeDistribution ignores invalid ratings', () => {
  const result = normalizeDistribution([{ _id: 9, count: 4 }, { _id: 5, count: 2 }]);
  assert.equal(result.total, 2);
  assert.equal(result.average, 5);
  assert.equal(result.distribution[9], undefined);
});

test('reply saves a trimmed response and rejects short text', async () => {
  const review = {
    _id: REVIEW_ID,
    appointmentId: '507f1f77bcf86cd799439051',
    reviewerId: USER_ALICE,
    rating: 5,
    liked: true,
    comment: 'Super',
    businessResponse: '',
    businessResponse: '',
    save: async function save() { this.saved = true; },
  };
  const service = createMerchantReviewService({
    appreciations: { findOne: async () => review, aggregate: async () => [], countDocuments: async () => 0 },
    reports: { create: async () => ({}) },
    now: () => new Date('2026-03-01T10:00:00Z'),
  });
  await assert.rejects(() => service.reply({ companyId: COMPANY_ID, reviewId: REVIEW_ID, responderId: USER_ACTOR, response: 'a' }), /au moins 2/);
  const result = await service.reply({ companyId: COMPANY_ID, reviewId: REVIEW_ID, responderId: USER_ACTOR, response: '  Merci beaucoup  ' });
  assert.equal(review.businessResponse, 'Merci beaucoup');
  assert.equal(review.saved, true);
  assert.equal(result.businessResponse, 'Merci beaucoup');
});

test('reply returns 404 for a review of another company', async () => {
  const service = createMerchantReviewService({
    appreciations: { findOne: async () => null, aggregate: async () => [], countDocuments: async () => 0 },
    reports: { create: async () => ({}) },
  });
  await assert.rejects(
    () => service.reply({ companyId: COMPANY_ID, reviewId: REVIEW_ID, responderId: USER_ACTOR, response: 'Merci' }),
    (error) => error.status === 404,
  );
});

test('report creates a review report and marks the review', async () => {
  let created = null;
  let updated = null;
  const service = createMerchantReviewService({
    appreciations: {
      findOne: () => chain({ _id: REVIEW_ID }),
      updateOne: async (filter, update) => { updated = { filter, update }; },
      aggregate: async () => [],
      countDocuments: async () => 0,
    },
    reports: { create: async (doc) => { created = doc; return { ...doc, _id: '507f1f77bcf86cd799439099' }; } },
    now: () => new Date('2026-03-01T10:00:00Z'),
  });
  const result = await service.report({ companyId: COMPANY_ID, reviewId: REVIEW_ID, reporterId: USER_ACTOR, reason: 'Langage injurieux' });
  assert.equal(created.targetType, 'review');
  assert.equal(created.targetId, REVIEW_ID);
  assert.equal(created.reason, 'Langage injurieux');
  assert.equal(updated.update.$set.reportReason, 'Langage injurieux');
  assert.equal(result.reported, true);
});

test('setVisibility hides and restores a review', async () => {
  let hiddenAt = null;
  const service = createMerchantReviewService({
    appreciations: {
      findOneAndUpdate: (filter, update) => {
        hiddenAt = update.$set.hiddenAt;
        return chain({ _id: REVIEW_ID, reviewerId: USER_ALICE, hiddenAt: update.$set.hiddenAt });
      },
      aggregate: async () => [],
      countDocuments: async () => 0,
    },
    reports: { create: async () => ({}) },
    now: () => new Date('2026-03-01T10:00:00Z'),
  });
  const hidden = await service.setVisibility({ companyId: COMPANY_ID, reviewId: REVIEW_ID, hidden: true, actorId: USER_ACTOR });
  assert.equal(hidden.hidden, true);
  assert.ok(hiddenAt instanceof Date);
  const shown = await service.setVisibility({ companyId: COMPANY_ID, reviewId: REVIEW_ID, hidden: false, actorId: USER_ACTOR });
  assert.equal(shown.hidden, false);
});
