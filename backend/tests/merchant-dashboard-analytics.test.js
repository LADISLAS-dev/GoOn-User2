const test = require('node:test');
const assert = require('node:assert/strict');

const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const Customer = require('../models/Customer');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const PromotionCoupon = require('../models/PromotionCoupon');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const LoyaltyTransaction = require('../models/LoyaltyTransaction');
const {
  buildKpis, mergeSeries, percentageChange, resolvePeriod, createMerchantDashboardService,
} = require('../services/merchantDashboardService');
const {
  buildDaySequence, mergeCategories, mergeDaySeries, mergeHours, mergeWeekdays,
  createMerchantAnalyticsService,
} = require('../services/merchantAnalyticsService');

const COMPANY_ID = '507f1f77bcf86cd799439011';
const NOW = new Date('2026-06-30T12:00:00Z');

function queueMethod(context, model, method, responses) {
  let index = 0;
  return context.mock.method(model, method, async () => responses[index++] ?? []);
}

function mockDashboard(context, {
  salesOrderAggregates = [],
  appointmentAggregates = [],
  newCustomers = [0, 0],
  loyalty = [],
  rewardsUsed = 0,
  activeCoupons = 0,
  reviews = [],
} = {}) {
  queueMethod(context, SalesOrder, 'aggregate', salesOrderAggregates);
  queueMethod(context, Appointment, 'aggregate', appointmentAggregates);
  queueMethod(context, Customer, 'countDocuments', newCustomers);
  queueMethod(context, LoyaltyTransaction, 'aggregate', [loyalty]);
  context.mock.method(GoOnRewardRedemption, 'countDocuments', async () => rewardsUsed);
  context.mock.method(PromotionCoupon, 'countDocuments', async () => activeCoupons);
  queueMethod(context, AppointmentAppreciation, 'aggregate', [reviews]);
}

function mockAnalytics(context, {
  salesOrderAggregates = [],
  appointmentAggregates = [],
  customerAggregates = [],
  newMembers = 0,
  reviews = [],
  previousCustomers = 0,
} = {}) {
  queueMethod(context, SalesOrder, 'aggregate', salesOrderAggregates);
  queueMethod(context, Appointment, 'aggregate', appointmentAggregates);
  queueMethod(context, Customer, 'aggregate', customerAggregates);
  queueMethod(context, LoyaltyTransaction, 'aggregate', []);
  context.mock.method(LoyaltyAccount, 'countDocuments', async () => newMembers);
  queueMethod(context, AppointmentAppreciation, 'aggregate', [reviews]);
  queueMethod(context, Customer, 'countDocuments', [previousCustomers]);
}

test('resolvePeriod returns day, week, month and year windows with a previous period', () => {
  const week = resolvePeriod('week', NOW);
  assert.equal(week.key, 'week');
  assert.equal(week.days, 7);
  assert.equal(week.start.toISOString(), '2026-06-24T00:00:00.000Z');
  assert.equal(week.end.toISOString(), NOW.toISOString());
  assert.equal(week.previousStart.toISOString(), '2026-06-17T00:00:00.000Z');
  assert.equal(resolvePeriod('today', NOW).start.toISOString(), '2026-06-30T00:00:00.000Z');
  assert.equal(resolvePeriod('month', NOW).days, 30);
  assert.equal(resolvePeriod('year', NOW).days, 365);
  assert.equal(resolvePeriod('unknown', NOW).key, 'month');
});

test('percentageChange returns null without a positive baseline and rounds to one decimal', () => {
  assert.equal(percentageChange(120, 100), 20);
  assert.equal(percentageChange(50, 100), -50);
  assert.equal(percentageChange(10, 0), null);
  assert.equal(percentageChange(10, null), null);
  assert.equal(percentageChange(7, 3), 133.3);
});

test('buildKpis excludes cancelled revenue and computes conversion and cancellation rates', () => {
  const kpis = buildKpis({
    orderTotals: [
      { _id: 'fulfilled', count: 3, revenueMinor: 15000, paidCount: 2 },
      { _id: 'cancelled', count: 1, revenueMinor: 5000, paidCount: 1 },
    ],
    appointmentTotals: [{ _id: 'accepted', count: 1, revenueMinor: 2000, paidCount: 1 }],
    newCustomers: 4,
  });
  assert.equal(kpis.revenueMinor, 17000);
  assert.equal(kpis.orders, 4);
  assert.equal(kpis.appointments, 1);
  assert.equal(kpis.newCustomers, 4);
  assert.equal(kpis.conversionRate, 50);
  assert.equal(kpis.cancellationRate, 20);
  assert.equal(kpis.averageBasketMinor, 7500);
});

test('buildKpis computes returning customers, return rate and reviews', () => {
  const kpis = buildKpis({
    orderTotals: [{ _id: 'confirmed', count: 2, revenueMinor: 5000, paidCount: 1 }],
    appointmentTotals: [],
    orderCustomers: [{ _id: 'a', count: 2 }, { _id: 'b', count: 1 }],
    appointmentCustomers: [{ _id: 'a', count: 1 }],
    loyaltyTotals: [{ _id: 'earn', count: 2, points: 230 }, { _id: 'redeem', count: 1, points: 100 }],
    rewardsUsed: 2,
    activeCoupons: 3,
    reviewStats: [{ average: 4.5, count: 2 }, { average: 3, count: 1 }],
  });
  assert.equal(kpis.returningCustomers, 1);
  assert.equal(kpis.returnRate, 50);
  assert.equal(kpis.pointsDistributed, 230);
  assert.equal(kpis.rewardsUsed, 3);
  assert.equal(kpis.activeCoupons, 3);
  assert.equal(kpis.averageRating, 4);
  assert.equal(kpis.reviewsCount, 3);
});

test('mergeSeries fills missing days with zeros for the dashboard period', () => {
  const period = resolvePeriod('week', NOW);
  const series = mergeSeries(period, [
    { _id: '2026-06-24', count: 2, revenueMinor: 5000 },
  ], [
    { _id: '2026-06-30', count: 1, revenueMinor: 900 },
  ]);
  assert.equal(series.length, 7);
  assert.equal(series[0].day, '2026-06-24');
  assert.equal(series[0].orders, 2);
  assert.equal(series[0].revenueMinor, 5000);
  assert.equal(series[1].orders, 0);
  assert.equal(series[6].appointments, 1);
  assert.equal(series[6].revenueMinor, 900);
});

test('dashboard aggregates revenue, rewards and loyalty points for one company', async (context) => {
  mockDashboard(context, {
    salesOrderAggregates: [
      [{ _id: 'fulfilled', count: 3, revenueMinor: 15000, paidCount: 2, currencies: ['USD'] }, { _id: 'cancelled', count: 1, revenueMinor: 5000, paidCount: 0 }],
      [{ _id: 'customer-1', count: 2 }, { _id: 'customer-2', count: 1 }],
      [{ _id: '2026-06-29', count: 2, revenueMinor: 10000 }],
      [{ _id: 'Article A', quantity: 4, revenueMinor: 8000 }],
      [{ orderNumber: 'SO-1', status: 'fulfilled', totalMinor: 8000, paidMinor: 8000, currency: 'USD', createdAt: NOW, customer: { name: 'Awa' } }],
      [{ _id: 'fulfilled', count: 2, revenueMinor: 9000, paidCount: 2, currencies: ['USD'] }, { _id: 'cancelled', count: 1, revenueMinor: 0, paidCount: 0 }],
      [{ _id: 'customer-1', count: 1 }],
    ],
    appointmentAggregates: [
      [{ _id: 'accepted', count: 2, revenueMinor: 3000, paidCount: 1 }],
      [{ _id: 'customer-1', count: 1 }],
      [{ _id: '2026-06-30', count: 2, revenueMinor: 3000 }],
      [{ status: 'accepted', message: 'Consultation', totalMinor: 3000, paidMinor: 3000, currency: 'USD', createdAt: NOW }],
      [{ _id: 'accepted', count: 2, revenueMinor: 0, paidCount: 0 }],
      [{ _id: 'customer-1', count: 1 }],
    ],
    newCustomers: [3, 1],
    loyalty: [{ _id: 'earn', count: 2, points: 230 }],
    rewardsUsed: 2,
    activeCoupons: 1,
    reviews: [{ average: 4, count: 1 }],
  });

  const service = createMerchantDashboardService({ now: () => NOW });
  const result = await service.getDashboard({ companyId: COMPANY_ID, period: 'week' });

  assert.equal(result.period.days, 7);
  assert.equal(result.currency, 'USD');
  assert.equal(result.kpis.revenueMinor, 18000);
  assert.equal(result.kpis.orders, 4);
  assert.equal(result.kpis.appointments, 2);
  assert.equal(result.kpis.pointsDistributed, 230);
  assert.equal(result.kpis.rewardsUsed, 2);
  assert.equal(result.kpis.activeCoupons, 1);
  assert.equal(result.kpis.averageRating, 4);
  assert.equal(result.series.length, 7);
  assert.equal(result.series[6].appointments, 2);
  assert.equal(result.topProducts[0].name, 'Article A');
  assert.equal(result.recentActivity.length, 2);
  assert.equal(result.comparison.revenuePercent, 100);
});

test('dashboard compares against the previous period', async (context) => {
  mockDashboard(context, {
    salesOrderAggregates: [
      [{ _id: 'fulfilled', count: 2, revenueMinor: 10000, paidCount: 2, currencies: ['EUR'] }],
      [{ _id: 'a', count: 1 }],
      [],
      [],
      [],
      [{ _id: 'fulfilled', count: 1, revenueMinor: 10000, paidCount: 1, currencies: ['EUR'] }],
      [{ _id: 'a', count: 1 }],
    ],
    appointmentAggregates: [
      [{ _id: 'accepted', count: 1, revenueMinor: 0, paidCount: 0 }],
      [],
      [],
      [],
      [{ _id: 'accepted', count: 1, revenueMinor: 0, paidCount: 0 }],
      [],
    ],
    newCustomers: [2, 2],
  });

  const result = await createMerchantDashboardService({ now: () => NOW })
    .getDashboard({ companyId: COMPANY_ID, period: 'month' });
  assert.equal(result.comparison.revenuePercent, 0);
  assert.equal(result.comparison.ordersPercent, 100);
  assert.equal(result.comparison.customersPercent, 0);
});

test('dashboard rejects an invalid company id', async () => {
  const service = createMerchantDashboardService({ now: () => NOW });
  await assert.rejects(() => service.getDashboard({ companyId: 'not-an-id' }), (error) => error.status === 400);
});

test('analytics rejects an unsupported window', async () => {
  const service = createMerchantAnalyticsService({ now: () => NOW });
  await assert.rejects(() => service.getAnalytics({ companyId: COMPANY_ID, days: 12 }), (error) => error.status === 400);
  await assert.rejects(() => service.getAnalytics({ companyId: 'bad', days: 30 }), (error) => error.status === 400);
});

test('analytics returns a filled series, comparison, best day and best hour', async (context) => {
  mockAnalytics(context, {
    salesOrderAggregates: [
      [{ _id: '2026-06-28', count: 2, revenueMinor: 8000 }, { _id: '2026-06-29', count: 1, revenueMinor: 2000 }],
      [{ _id: 'Produits', count: 5, revenueMinor: 9000 }],
      [{ _id: 14, count: 3 }],
      [{ _id: null, count: 2, revenueMinor: 4000 }],
    ],
    appointmentAggregates: [
      [{ _id: '2026-06-27', count: 1 }],
      [{ _id: 'Soins', count: 2 }],
      [{ _id: 14, count: 2 }],
      [{ _id: null, count: 1 }],
    ],
    customerAggregates: [
      [{ _id: '2026-06-26', count: 4 }],
    ],
    newMembers: 3,
    reviews: [{ average: 4.5, count: 2 }],
    previousCustomers: 2,
  });

  const result = await createMerchantAnalyticsService({ now: () => NOW })
    .getAnalytics({ companyId: COMPANY_ID, days: 7 });

  assert.equal(result.window.days, 7);
  assert.equal(result.series.length, 7);
  assert.equal(result.series[5].orders, 1);
  assert.equal(result.series[5].revenueMinor, 2000);
  assert.equal(result.series[6].orders, 0);
  assert.equal(result.series[3].appointments, 1);
  assert.equal(result.series[2].newCustomers, 4);
  assert.equal(result.categories[0].label, 'Produits');
  assert.equal(result.categories[0].count, 5);
  assert.equal(result.categories[1].label, 'Soins');
  assert.equal(result.hours[14].count, 5);
  assert.equal(result.loyalty.newMembers, 3);
  assert.equal(result.comparison.revenue.current, 10000);
  assert.equal(result.comparison.revenue.previous, 4000);
  assert.equal(result.comparison.revenue.percent, 150);
  assert.equal(result.comparison.appointments.previous, 1);
  assert.equal(result.comparison.customers.percent, 100);
  assert.ok(result.bestDay);
  assert.deepEqual(result.bestHour, { hour: 14, count: 5 });
});

test('analytics helpers fill empty periods and merge categories without duplicates', () => {
  const start = new Date('2026-06-24T00:00:00Z');
  const series = mergeDaySeries(start, 3);
  assert.deepEqual(series.map((row) => row.orders), [0, 0, 0]);
  assert.equal(series[0].day, '2026-06-24');
  assert.equal(buildDaySequence(start, 2).length, 2);

  const categories = mergeCategories(
    [{ _id: 'Produits', count: 4, revenueMinor: 1000 }],
    [{ _id: 'Produits', count: 1 }, { _id: 'Soins', count: 2 }],
  );
  assert.equal(categories[0].label, 'Produits');
  assert.equal(categories[0].count, 5);
  assert.equal(categories[0].revenueMinor, 1000);
  assert.equal(categories[1].label, 'Soins');
});

test('mergeHours and mergeWeekdays aggregate without losing empty buckets', () => {
  const hours = mergeHours([{ _id: 9, count: 2 }], [{ _id: 9, count: 3 }, { _id: 15, count: 1 }]);
  assert.equal(hours.length, 24);
  assert.equal(hours[9].count, 5);
  assert.equal(hours[15].count, 1);
  assert.equal(hours[0].count, 0);

  const weekdays = mergeWeekdays([
    { day: '2026-06-29', orders: 2, appointments: 0 },
    { day: '2026-06-30', orders: 0, appointments: 3 },
  ]);
  assert.equal(weekdays.find((row) => row.label === 'lundi').count, 2);
  assert.equal(weekdays.find((row) => row.label === 'mardi').count, 3);
  assert.equal(weekdays.length, 7);
});
