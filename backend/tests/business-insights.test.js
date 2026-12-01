const test = require('node:test');
const assert = require('node:assert/strict');
const { buildBusinessInsights, normalizeAppointmentMetrics } = require('../services/businessInsightsService');

test('insights cite the time-bounded appointment source and report server metrics', () => {
  const calculatedAt = new Date('2026-11-17T00:00:00.000Z');
  const result = buildBusinessInsights({
    appointmentRows: [
      { _id: 'pending', count: 2 },
      { _id: 'accepted', count: 1 },
      { _id: 'completed', count: 2 },
    ],
    feedback: { total: 1, likes: 1, dislikes: 0, averageRating: 5 },
    periodStart: new Date('2026-08-19T00:00:00.000Z'),
    calculatedAt,
  });

  assert.equal(result.version, 1);
  assert.equal(result.period.days, 90);
  assert.equal(result.period.end, calculatedAt);
  assert.equal(result.metrics.appointments.total, 5);
  assert.equal(result.metrics.appointments.acceptanceRate, 60);
  assert.deepEqual(result.insights[0].sources, [{
    key: 'appointments', label: 'Rendez-vous', window: '90 derniers jours',
  }]);
  assert.equal(Object.hasOwn(result.metrics, 'sales'), false);
});

test('sales metrics stay separated by currency and are omitted without order permission', () => {
  const salesRows = [
    { currency: 'USD', orderCount: 2, paidOrderCount: 1, collectedMinor: 1250 },
    { currency: 'XOF', orderCount: 1, paidOrderCount: 1, collectedMinor: 5000 },
  ];
  const permitted = buildBusinessInsights({ canReadSales: true, salesRows });
  const restricted = buildBusinessInsights({ canReadSales: false, salesRows });

  assert.deepEqual(permitted.metrics.sales.map((item) => item.currency), ['USD', 'XOF']);
  assert.ok(permitted.sources.some((source) => source.key === 'sales_orders'));
  assert.equal(Object.hasOwn(restricted.metrics, 'sales'), false);
  assert.equal(restricted.sources.some((source) => source.key === 'sales_orders'), false);
});

test('appointment metrics ignore invalid counts and unknown statuses', () => {
  assert.deepEqual(normalizeAppointmentMetrics([
    { _id: 'pending', count: 2 },
    { _id: 'unknown', count: 10 },
    { _id: 'completed', count: -1 },
  ]), {
    total: 2,
    pending: 2,
    accepted: 0,
    rejected: 0,
    completed: 0,
    cancelled: 0,
    acceptanceRate: 0,
  });
});