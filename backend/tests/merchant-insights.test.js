const test = require('node:test');
const assert = require('node:assert/strict');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const Customer = require('../models/Customer');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const {
  createMerchantInsightsService,
  computeHealthScore,
} = require('../services/merchantInsightsService');
const {
  buildDailyRevenue,
  createSalesPredictionService,
  forecastRevenue,
} = require('../services/salesPredictionService');
const {
  buildCustomerProfiles,
  createCustomerSegmentationService,
  summarizeSegments,
} = require('../services/customerSegmentationService');
const {
  buildSuggestions,
  createCampaignSuggestionService,
  openRate,
} = require('../services/campaignSuggestionService');

const COMPANY_ID = '507f1f77bcf86cd799439011';
const CUSTOMER_ONE = '507f1f77bcf86cd799439021';
const CUSTOMER_TWO = '507f1f77bcf86cd799439022';
const NOW = new Date('2026-06-15T12:00:00.000Z');

function query(rows) {
  const builder = {
    select() { return builder; },
    limit() { return builder; },
    lean: async () => rows,
  };
  return builder;
}

function mockRows(context, model, rows) {
  return context.mock.method(model, 'find', () => query(rows));
}

function order(overrides = {}) {
  return {
    _id: 'order-1',
    status: 'fulfilled',
    paymentStatus: 'paid',
    paidMinor: 5000,
    totalMinor: 5000,
    customerId: CUSTOMER_ONE,
    createdAt: new Date('2026-06-10T10:00:00.000Z'),
    ...overrides,
  };
}

function appointment(overrides = {}) {
  return {
    _id: 'appointment-1',
    status: 'accepted',
    paymentStatus: 'paid',
    paidMinor: 3000,
    totalMinor: 3000,
    senderId: CUSTOMER_TWO,
    createdAt: new Date('2026-06-11T10:00:00.000Z'),
    ...overrides,
  };
}

function stubEmpty(context) {
  mockRows(context, SalesOrder, []);
  mockRows(context, Appointment, []);
  mockRows(context, Customer, []);
  mockRows(context, LoyaltyAccount, []);
  mockRows(context, GoOnRewardOffer, []);
  mockRows(context, AppointmentAppreciation, []);
}

function insightsService(now = NOW) {
  return createMerchantInsightsService({ now: () => now });
}

test('merchant insights returns a simulated, dated payload', async (context) => {
  stubEmpty(context);
  const result = await insightsService().getInsights({ companyId: COMPANY_ID });
  assert.equal(result.simulated, true);
  assert.equal(result.source, 'merchant_insights_rules_v1');
  assert.equal(result.generatedAt.getTime(), NOW.getTime());
  assert.deepEqual(result.period, {
    days: 90,
    start: new Date(NOW.getTime() - 90 * 86400000),
    end: NOW,
  });
});

test('empty activity yields a bounded zero health score and useful insights', async (context) => {
  stubEmpty(context);
  const result = await insightsService().getInsights({ companyId: COMPANY_ID });
  assert.equal(result.healthScore, 0);
  assert.ok(result.healthScore >= 0 && result.healthScore <= 100);
  assert.ok(result.insights.length >= 1 && result.insights.length <= 5);
  assert.ok(result.insights.some((insight) => insight.action === 'open_rewards'));
});

test('health score is bounded even with extreme metrics', () => {
  const score = computeHealthScore({
    orders: 100000,
    appointments: 100000,
    conversionRate: 500,
    returnRate: 900,
    averageRating: 9,
    activeOffers: 50,
    rewardsUsed: 1000,
  });
  assert.equal(score, 100);
  assert.equal(computeHealthScore({}), 0);
});

test('busy merchant gets a high score, paid revenue and positive insights', async (context) => {
  mockRows(context, SalesOrder, [
    order(), order({ _id: 'order-2', customerId: CUSTOMER_ONE }),
    order({ _id: 'order-3', customerId: CUSTOMER_TWO }),
    order({ _id: 'order-4', customerId: CUSTOMER_TWO }),
    order({ _id: 'order-5', customerId: CUSTOMER_ONE }),
  ]);
  mockRows(context, Appointment, [appointment(), appointment({ _id: 'appointment-2' })]);
  mockRows(context, Customer, [
    { _id: CUSTOMER_ONE, createdAt: new Date('2026-01-01T00:00:00Z') },
    { _id: CUSTOMER_TWO, createdAt: new Date('2026-01-02T00:00:00Z') },
  ]);
  mockRows(context, LoyaltyAccount, [{ userId: CUSTOMER_ONE, pointsBalance: 200 }]);
  mockRows(context, GoOnRewardOffer, [{ status: 'active', redeemedQuantity: 2, quantityLimit: 50, expiresAt: null }]);
  mockRows(context, AppointmentAppreciation, [
    { rating: 5 }, { rating: 4 }, { rating: 5 },
  ]);

  const result = await insightsService().getInsights({ companyId: COMPANY_ID });
  assert.equal(result.metrics.revenueMinor, 5 * 5000 + 2 * 3000);
  assert.equal(result.metrics.orders, 5);
  assert.equal(result.metrics.appointments, 2);
  assert.equal(result.metrics.averageRating, 4.7);
  assert.equal(result.metrics.repeatCustomers, 2);
  assert.ok(result.healthScore >= 70);
  assert.ok(result.insights.some((insight) => insight.key === 'strong-rating'));
});

test('pending appointments raise a warning insight first', async (context) => {
  mockRows(context, SalesOrder, []);
  mockRows(context, Appointment, [
    appointment({ status: 'pending', paymentStatus: 'unpaid', paidMinor: 0 }),
    appointment({ _id: 'appointment-2', status: 'pending', paymentStatus: 'unpaid', paidMinor: 0 }),
  ]);
  mockRows(context, Customer, []);
  mockRows(context, LoyaltyAccount, []);
  mockRows(context, GoOnRewardOffer, [{ status: 'active', redeemedQuantity: 0, expiresAt: null }]);
  mockRows(context, AppointmentAppreciation, []);

  const result = await insightsService().getInsights({ companyId: COMPANY_ID });
  assert.equal(result.insights[0].key, 'pending-appointments');
  assert.equal(result.insights[0].severity, 'warning');
  assert.equal(result.insights[0].metric, 2);
});

test('merchant insights is deterministic for the same clock', async (context) => {
  stubEmpty(context);
  const service = insightsService();
  const first = await service.getInsights({ companyId: COMPANY_ID });
  const second = await service.getInsights({ companyId: COMPANY_ID });
  assert.deepEqual(first, second);
});

test('merchant insights rejects an invalid company id', async () => {
  await assert.rejects(
    () => insightsService().getInsights({ companyId: 'not-an-id' }),
    (error) => error.status === 400,
  );
});

test('daily revenue fills every day of the window', () => {
  const rows = [
    { paidMinor: 1200, createdAt: new Date('2026-06-01T09:00:00Z') },
    { paidMinor: 800, createdAt: new Date('2026-06-01T18:00:00Z') },
    { paidMinor: 500, createdAt: new Date('2026-06-03T18:00:00Z') },
  ];
  const history = buildDailyRevenue(rows, {
    start: new Date('2026-06-01T00:00:00Z'),
    end: new Date('2026-06-03T00:00:00Z'),
  });
  assert.equal(history.length, 3);
  assert.equal(history[0].revenueMinor, 2000);
  assert.equal(history[1].revenueMinor, 0);
  assert.equal(history[2].revenueMinor, 500);
});

test('forecast has ordered bands, capped length and low confidence on empty data', () => {
  const empty = forecastRevenue({
    history: [],
    days: 500,
    startDate: new Date('2026-06-16T00:00:00Z'),
  });
  assert.equal(empty.forecast.length, 90);
  assert.equal(empty.confidence, 0.3);
  assert.ok(empty.forecast.every((day) => day.predictedRevenueMinor === 0 && day.lowMinor === 0 && day.highMinor === 0));

  const history = Array.from({ length: 28 }, (_, index) => ({
    day: new Date(Date.UTC(2026, 4, index + 1)).toISOString().slice(0, 10),
    revenueMinor: 1000 + index * 10,
  }));
  const result = forecastRevenue({
    history,
    days: 7,
    startDate: new Date('2026-06-16T00:00:00Z'),
  });
  assert.equal(result.forecast.length, 7);
  assert.ok(result.confidence > 0.3);
  assert.ok(result.forecast.every((day) => day.lowMinor <= day.predictedRevenueMinor && day.predictedRevenueMinor <= day.highMinor));
  assert.ok(result.forecast.every((day) => day.predictedRevenueMinor > 0));
});

test('sales forecast service reports its method and history', async (context) => {
  mockRows(context, SalesOrder, [
    order({ createdAt: new Date('2026-06-01T10:00:00Z'), paidMinor: 4000 }),
    order({ _id: 'order-2', createdAt: new Date('2026-06-08T10:00:00Z'), paidMinor: 6000 }),
  ]);
  mockRows(context, Appointment, [
    appointment({ createdAt: new Date('2026-06-08T11:00:00Z'), paidMinor: 2000 }),
  ]);
  const service = createSalesPredictionService({ now: () => NOW });
  const result = await service.getForecast({ companyId: COMPANY_ID, days: 14 });
  assert.equal(result.simulated, true);
  assert.equal(result.method, 'moving_average_weekday');
  assert.equal(result.forecast.length, 14);
  assert.equal(result.historyRevenueMinor, 12000);
  assert.ok(result.confidence >= 0.3 && result.confidence <= 0.92);
});

test('customer profiles classify champions, at-risk and dormant customers', () => {
  const customers = [
    { _id: CUSTOMER_ONE, name: 'Amina', createdAt: new Date('2025-01-01T00:00:00Z'), updatedAt: NOW },
    { _id: CUSTOMER_TWO, name: 'Bilal', createdAt: new Date('2025-01-01T00:00:00Z'), updatedAt: NOW },
    { _id: '507f1f77bcf86cd799439023', name: 'Chloé', createdAt: new Date('2025-01-01T00:00:00Z'), updatedAt: NOW },
  ];
  const orders = [
    // Amina: 4 recent paid orders -> champions.
    ...Array.from({ length: 4 }, (_, index) => order({
      _id: `a-${index}`,
      customerId: CUSTOMER_ONE,
      paidMinor: 4000,
      createdAt: new Date(NOW.getTime() - index * 2 * 86400000),
    })),
    // Bilal: 5 orders 200 days ago -> at risk.
    ...Array.from({ length: 5 }, (_, index) => order({
      _id: `b-${index}`,
      customerId: CUSTOMER_TWO,
      paidMinor: 1000,
      createdAt: new Date(NOW.getTime() - (200 + index) * 86400000),
    })),
  ];
  const profiles = buildCustomerProfiles({ customers, orders, now: NOW });
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  assert.equal(byId.get(CUSTOMER_ONE).segment, 'champions');
  assert.equal(byId.get(CUSTOMER_TWO).segment, 'a_risque');
  assert.equal(byId.get('507f1f77bcf86cd799439023').segment, 'dormant');
});

test('segment summary keeps all five segments and adds up to the total', () => {
  const profiles = [
    ...Array.from({ length: 3 }, () => ({ segment: 'champions', spendMinor: 1000 })),
    ...Array.from({ length: 2 }, () => ({ segment: 'loyal', spendMinor: 500 })),
    { segment: 'regulier', spendMinor: 100 },
    { segment: 'a_risque', spendMinor: 100 },
    { segment: 'dormant', spendMinor: 0 },
  ];
  const summary = summarizeSegments(profiles);
  assert.equal(summary.total, 8);
  assert.equal(summary.segments.length, 5);
  assert.equal(summary.segments.reduce((total, segment) => total + segment.count, 0), 8);
  const share = summary.segments.reduce((total, segment) => total + segment.share, 0);
  assert.ok(Math.abs(share - 100) < 0.6);
});

test('segmentation service tolerates an empty company', async (context) => {
  mockRows(context, Customer, []);
  mockRows(context, SalesOrder, []);
  mockRows(context, Appointment, []);
  const service = createCustomerSegmentationService({ now: () => NOW });
  const result = await service.getSegments({ companyId: COMPANY_ID });
  assert.equal(result.simulated, true);
  assert.equal(result.total, 0);
  assert.equal(result.segments.length, 5);
  assert.ok(result.segments.every((segment) => segment.count === 0 && segment.share === 0));
});

test('campaign suggestions are valid, bounded and deterministic', () => {
  const metrics = {
    totalCustomers: 40,
    newCustomers: 5,
    loyalCustomers: 8,
    inactiveCustomers: 12,
    goldMembers: 4,
    platinumMembers: 2,
    rewardsMembers: 20,
    activeOffers: 2,
    hasRating: true,
  };
  const first = buildSuggestions(metrics);
  const second = buildSuggestions(metrics);
  assert.deepEqual(first, second);
  assert.ok(first.length >= 3 && first.length <= 5);
  const audiences = new Set(['all', 'new', 'loyal', 'inactive', 'gold', 'platinum', 'rewards']);
  for (const suggestion of first) {
    assert.ok(audiences.has(suggestion.audience));
    assert.ok(suggestion.messageTitle.length > 2 && suggestion.messageTitle.length <= 80);
    assert.ok(suggestion.messageBody.length > 2 && suggestion.messageBody.length <= 500);
    assert.ok(suggestion.expectedOpenRate >= 18 && suggestion.expectedOpenRate <= 78);
  }
  assert.ok(first.some((suggestion) => suggestion.audience === 'loyal'));
  assert.ok(first.some((suggestion) => suggestion.audience === 'platinum'));
});

test('campaign suggestions always reach three proposals, even with no data', () => {
  const suggestions = buildSuggestions({
    totalCustomers: 0,
    newCustomers: 0,
    loyalCustomers: 0,
    inactiveCustomers: 0,
    goldMembers: 0,
    platinumMembers: 0,
    rewardsMembers: 0,
    activeOffers: 0,
    hasRating: false,
  });
  assert.equal(suggestions.length, 3);
  assert.equal(new Set(suggestions.map((suggestion) => suggestion.key)).size, 3);
  assert.ok(openRate('platinum') > openRate('inactive'));
});

test('campaign suggestion service reads the company data and returns metrics', async (context) => {
  mockRows(context, Customer, [
    { _id: CUSTOMER_ONE, createdAt: new Date('2026-06-01T00:00:00Z') },
    { _id: CUSTOMER_TWO, createdAt: new Date('2025-01-01T00:00:00Z') },
  ]);
  mockRows(context, SalesOrder, [
    order({ customerId: CUSTOMER_ONE, paidMinor: 2000 }),
    order({ _id: 'order-2', customerId: CUSTOMER_ONE, paidMinor: 2000 }),
  ]);
  mockRows(context, LoyaltyAccount, [
    { userId: CUSTOMER_ONE, pointsBalance: 2500 },
    { userId: CUSTOMER_TWO, pointsBalance: 6000 },
  ]);
  mockRows(context, GoOnRewardOffer, [{ title: 'Café offert', status: 'active', expiresAt: null }]);
  const service = createCampaignSuggestionService({ now: () => NOW });
  const result = await service.getSuggestions({ companyId: COMPANY_ID });
  assert.equal(result.simulated, true);
  assert.equal(result.metrics.newCustomers, 1);
  assert.equal(result.metrics.loyalCustomers, 1);
  assert.equal(result.metrics.goldMembers, 1);
  assert.equal(result.metrics.platinumMembers, 1);
  assert.ok(result.suggestions.length >= 3);
});
