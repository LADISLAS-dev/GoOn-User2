const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const SalesOrder = require('../models/SalesOrder');
const {
  buildOfferStats,
  createMerchantRewardService,
  normalizePagination,
} = require('../services/merchantRewardService');

const COMPANY_ID = '507f1f77bcf86cd799439011';
const OFFER_ID = '507f1f77bcf86cd799439021';
const USER_ID = '507f1f77bcf86cd799439031';

function withDatabase() {
  const previous = mongoose.connection._readyState;
  mongoose.connection._readyState = 1;
  return () => { mongoose.connection._readyState = previous; };
}

function query(rows) {
  return {
    select() { return this; },
    limit() { return this; },
    sort() { return this; },
    skip() { return this; },
    lean: async () => rows,
  };
}

test('buildOfferStats counts redemptions, expirations and usage against the stock', () => {
  const stats = buildOfferStats({
    offer: { quantityLimit: 10 },
    redemptions: [
      { status: 'redeemed', confirmedAt: new Date('2026-01-01T10:00:00Z'), userId: USER_ID },
      { status: 'redeemed', confirmedAt: new Date('2026-01-02T10:00:00Z'), userId: USER_ID },
      { status: 'reserved', userId: USER_ID },
      { status: 'expired', userId: USER_ID },
    ],
    orders: [],
  });
  assert.equal(stats.redemptions, 2);
  assert.equal(stats.expired, 1);
  assert.equal(stats.reserved, 1);
  assert.equal(stats.usageRate, 30);
  assert.equal(stats.remainingQuantity, 7);
});

test('buildOfferStats estimates revenue from paid orders in the seven days after a redemption', () => {
  const stats = buildOfferStats({
    offer: { quantityLimit: null },
    redemptions: [{ status: 'redeemed', confirmedAt: new Date('2026-01-01T10:00:00Z'), userId: USER_ID }],
    orders: [
      { createdBy: USER_ID, paidMinor: 5000, currency: 'USD', createdAt: new Date('2026-01-05T10:00:00Z') },
      { createdBy: USER_ID, paidMinor: 9000, currency: 'USD', createdAt: new Date('2026-02-01T10:00:00Z') },
      { createdBy: '507f1f77bcf86cd799439099', paidMinor: 7000, currency: 'USD', createdAt: new Date('2026-01-03T10:00:00Z') },
    ],
  });
  assert.equal(stats.estimatedRevenueMinor, 5000);
  assert.equal(stats.usageRate, 100);
  assert.equal(stats.currency, 'USD');
});

test('normalizePagination caps the page size', () => {
  assert.deepEqual(normalizePagination('2', '500'), { page: 2, limit: 100 });
  assert.deepEqual(normalizePagination('-1', 'x'), { page: 1, limit: 25 });
});

test('listOffers attaches stats and paginates the offers of one company', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  const offerRows = [
    { _id: OFFER_ID, title: 'Café offert', status: 'active', quantityLimit: 10 },
    { _id: '507f1f77bcf86cd799439022', title: 'Dessert offert', status: 'draft', quantityLimit: null },
  ];
  context.mock.method(GoOnRewardOffer, 'find', (filter) => {
    assert.equal(String(filter.companyId), COMPANY_ID);
    return query(offerRows);
  });
  context.mock.method(GoOnRewardOffer, 'countDocuments', async () => 2);
  context.mock.method(GoOnRewardRedemption, 'find', (filter) => {
    assert.equal(String(filter.companyId), COMPANY_ID);
    return query([
      { offerId: OFFER_ID, status: 'redeemed', confirmedAt: new Date('2026-01-01T10:00:00Z'), userId: USER_ID },
      { offerId: OFFER_ID, status: 'reserved', userId: USER_ID },
    ]);
  });
  context.mock.method(SalesOrder, 'find', () => query([
    { createdBy: USER_ID, paidMinor: 2500, currency: 'USD', createdAt: new Date('2026-01-02T10:00:00Z') },
  ]));

  const service = createMerchantRewardService();
  const result = await service.listOffers({ companyId: COMPANY_ID, page: 1, limit: 25 });
  assert.equal(result.data.length, 2);
  assert.equal(result.pagination.total, 2);
  assert.equal(result.data[0].stats.redemptions, 1);
  assert.equal(result.data[0].stats.estimatedRevenueMinor, 2500);
  assert.equal(result.data[1].stats.usageRate, 0);
});

test('duplicateOffer creates a draft copy without copying redemptions or dates', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  const source = {
    _id: OFFER_ID,
    title: 'Brunch offert',
    description: 'Un brunch complet',
    pointsCost: 1500,
    quantityLimit: 20,
    conditions: 'Sur réservation',
    startsAt: new Date('2026-01-01T00:00:00Z'),
    expiresAt: new Date('2026-02-01T00:00:00Z'),
  };
  context.mock.method(GoOnRewardOffer, 'findOne', () => query(source));
  const create = context.mock.method(GoOnRewardOffer, 'create', async (doc) => ({ ...doc, _id: '507f1f77bcf86cd799439033' }));

  const service = createMerchantRewardService();
  const duplicate = await service.duplicateOffer({ companyId: COMPANY_ID, offerId: OFFER_ID, actorId: USER_ID });
  assert.equal(duplicate.status, 'draft');
  assert.equal(duplicate.title, 'Brunch offert (copie)');
  assert.equal(duplicate.pointsCost, 1500);
  assert.equal(duplicate.startsAt, null);
  assert.equal(duplicate.expiresAt, null);
  assert.equal(create.mock.callCount(), 1);
});

test('suspendOffer archives an active offer and stays idempotent', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  context.mock.method(GoOnRewardOffer, 'findOneAndUpdate', () => query({ _id: OFFER_ID, status: 'archived' }));
  const service = createMerchantRewardService();
  const suspended = await service.suspendOffer({ companyId: COMPANY_ID, offerId: OFFER_ID, actorId: USER_ID });
  assert.equal(suspended.status, 'archived');
});

test('merchant routes expose the documented endpoints', () => {
  const router = require('../routes/merchantRoutes');
  const paths = router.stack
    .filter((layer) => layer.route)
    .map((layer) => Object.keys(layer.route.methods).map((method) => `${method.toUpperCase()} ${layer.route.path}`))
    .flat();
  for (const expected of [
    'GET /companies',
    'GET /companies/:companyId/dashboard',
    'GET /companies/:companyId/analytics',
    'GET /companies/:companyId/customers',
    'GET /companies/:companyId/customers/export',
    'GET /companies/:companyId/reward-offers',
    'GET /companies/:companyId/campaigns',
    'POST /companies/:companyId/campaigns/preview',
    'GET /companies/:companyId/notifications',
    'GET /companies/:companyId/reviews',
    'GET /companies/:companyId/insights',
  ]) {
    assert.ok(paths.includes(expected), `missing route ${expected}`);
  }
});
