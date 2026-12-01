const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const BusinessAnalyticsEvent = require('../models/BusinessAnalyticsEvent');
const rbacService = require('../services/rbacService');
const {
  buildBusinessAnalyticsEvent,
  buildBusinessAnalyticsRecords,
  createBusinessAnalyticsService,
} = require('../services/businessAnalyticsService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('analytics projection keeps only event identity, type, time, company, and channel', () => {
  const row = buildBusinessAnalyticsEvent({
    eventId: 'order-event-1', eventType: 'ORDER_CREATED', businessId: 'company-1', userId: 'user-1',
    occurredAt: '2026-01-01T00:00:00Z', metadata: { channel: 'retail_app', customerName: 'Private', totalMinor: 12345 },
  });
  assert.deepEqual(Object.keys(row).sort(), ['channel', 'companyId', 'eventType', 'occurredAt', 'sourceEventId'].sort());
  assert.equal(row.channel, 'retail_app');
});

test('product views and order lines create privacy-safe product analytics rows', () => {
  const view = buildBusinessAnalyticsEvent({
    eventId: 'view-event-1', eventType: 'PRODUCT_VIEWED', businessId: 'company-1',
    metadata: { productId: 'product-1', categoryId: '15', customerEmail: 'private@example.com' },
  });
  assert.equal(view.entityType, 'product');
  assert.equal(view.entityId, 'product-1');
  assert.equal(view.customerEmail, undefined);

  const rows = buildBusinessAnalyticsRecords({
    eventId: 'order-event-1', eventType: 'ORDER_COMPLETED', businessId: 'company-1',
    occurredAt: '2026-01-01T00:00:00Z',
    metadata: { channel: 'retail_app', products: [{ productId: 'product-1', quantity: 2 }] },
  });
  assert.equal(rows.length, 2);
  assert.equal(rows[1].eventType, 'PRODUCT_PURCHASED');
  assert.equal(rows[1].entityId, 'product-1');
  assert.equal(rows[1].quantity, 2);

  const serviceView = buildBusinessAnalyticsEvent({
    eventId: 'service-view-1', eventType: 'SERVICE_VIEWED', businessId: 'company-1',
    metadata: { serviceId: 'service-1', categoryId: 'repairs', customerEmail: 'private@example.com' },
  });
  assert.equal(serviceView.entityType, 'service');
  assert.equal(serviceView.entityId, 'service-1');
  assert.equal(serviceView.customerEmail, undefined);
});

test('product analytics returns views for analytics roles and sales only when authorized', async () => {
  const companyId = new mongoose.Types.ObjectId();
  let pipeline;
  const service = createBusinessAnalyticsService({
    records: { aggregate: async (value) => { pipeline = value; return [{ _id: 'product-1', views: 6, unitsSold: 3 }]; } },
    products: { find: () => ({ select: () => ({ lean: async () => [{ _id: 'product-1', name: 'Lamp' }] }) }) },
  });

  const sales = await service.getCompanyProductAnalytics(companyId, { includeSales: true, now: new Date('2026-01-02T00:00:00Z') });
  assert.deepEqual(sales.data, [{ productId: 'product-1', name: 'Lamp', views: 6, unitsSold: 3 }]);
  assert.equal(pipeline[0].$match.entityType, 'product');
  assert.deepEqual(pipeline[0].$match.eventType, { $in: ['PRODUCT_VIEWED', 'PRODUCT_PURCHASED'] });

  const viewsOnly = await service.getCompanyProductAnalytics(companyId, { includeSales: false, now: new Date('2026-01-02T00:00:00Z') });
  assert.equal(viewsOnly.data[0].unitsSold, undefined);
  assert.equal(pipeline[0].$match.eventType, 'PRODUCT_VIEWED');
});

test('service analytics groups consultations by service and resolves current names', async () => {
  const companyId = new mongoose.Types.ObjectId();
  let pipeline;
  const service = createBusinessAnalyticsService({
    records: { aggregate: async (value) => { pipeline = value; return [{ _id: 'service-1', views: 4 }]; } },
    companies: {
      findById: () => ({
        select: () => ({ lean: async () => ({ services: [{ _id: 'service-1', name: 'Bike repair' }] }) }),
      }),
    },
  });

  const result = await service.getCompanyServiceAnalytics(companyId, { days: 30, now: new Date('2026-01-31T00:00:00Z') });
  assert.deepEqual(result.data, [{ serviceId: 'service-1', name: 'Bike repair', views: 4 }]);
  assert.equal(result.period.days, 30);
  assert.equal(pipeline[0].$match.entityType, 'service');
  assert.equal(pipeline[0].$match.eventType, 'SERVICE_VIEWED');
});

test('analytics consumer deduplicates source events', async () => {
  let createCount = 0;
  const service = createBusinessAnalyticsService({ records: { async create() {
    createCount += 1;
    if (createCount === 2) throw Object.assign(new Error('duplicate'), { code: 11000 });
  } } });
  const event = { eventId: 'follow-1', eventType: 'USER_FOLLOWED_BUSINESS', businessId: '507f1f77bcf86cd799439011', userId: 'user-1' };
  assert.deepEqual(await service.consume(event), { recorded: true });
  assert.deepEqual(await service.consume(event), { duplicate: true });
});

test('analytics aggregates by type and day and returns a bounded time window', async () => {
  const companyId = new mongoose.Types.ObjectId();
  const matches = [];
  const records = {
    aggregate(pipeline) {
      matches.push(pipeline[0].$match);
      return pipeline[1].$group._id === '$eventType'
        ? Promise.resolve([{ _id: 'PRODUCT_CREATED', count: 2 }])
        : Promise.resolve([{ _id: '2026-01-01', count: 2 }]);
    },
  };
  const service = createBusinessAnalyticsService({ records });
  const now = new Date('2026-01-31T00:00:00Z');
  const result = await service.getCompanyEventAnalytics(companyId, { days: 30, includeSales: false, now });
  assert.equal(result.total, 2);
  assert.equal(result.byType[0].eventType, 'PRODUCT_CREATED');
  assert.equal(result.period.days, 30);
  assert.deepEqual(matches[0].eventType, { $nin: ['ORDER_CREATED', 'ORDER_COMPLETED', 'ORDER_CANCELLED'] });
});

test('analytics endpoint uses analytics:read and omits sales without orders:read', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  let requestedPermission;
  const aggregateMatches = [];
  context.mock.method(rbacService, 'resolveCompanyAccess', async (args) => {
    requestedPermission = args.permission;
    return { company: { _id: companyId }, isOwner: false, role: { permissions: ['analytics:read'] } };
  });
  context.mock.method(BusinessAnalyticsEvent, 'aggregate', (pipeline) => {
    aggregateMatches.push(pipeline[0].$match);
    return Promise.resolve([]);
  });
  const router = require('../routes/businessActivityRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/companies/:companyId/analytics/events' && layer.route.methods.get).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'staff' }, params: { companyId: String(companyId) }, query: { days: '30' } }, response);
  assert.equal(requestedPermission, 'analytics:read');
  assert.equal(aggregateMatches.length, 2);
  assert.deepEqual(aggregateMatches[0].eventType, { $nin: ['ORDER_CREATED', 'ORDER_COMPLETED', 'ORDER_CANCELLED'] });
  assert.equal(response.body.data.total, 0);
});

test('service analytics endpoint requires analytics:read', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  let requestedPermission;
  context.mock.method(rbacService, 'resolveCompanyAccess', async (args) => {
    requestedPermission = args.permission;
    return { company: { _id: companyId }, isOwner: false, role: { permissions: ['analytics:read'] } };
  });
  context.mock.method(BusinessAnalyticsEvent, 'aggregate', async () => []);
  const routePath = require.resolve('../routes/businessActivityRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/companies/:companyId/analytics/services' && layer.route.methods.get).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };

  await handler({ user: { uid: 'staff' }, params: { companyId: String(companyId) }, query: { days: '30' } }, response);
  assert.equal(requestedPermission, 'analytics:read');
  assert.deepEqual(response.body.data.data, []);
});
