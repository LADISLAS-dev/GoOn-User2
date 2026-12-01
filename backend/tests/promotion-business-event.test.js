const test = require('node:test');
const assert = require('node:assert/strict');
const PromotionCoupon = require('../models/PromotionCoupon');
const PublicationView = require('../models/PublicationView');
const Company = require('../models/company');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Notification = require('../models/Notification');
const rbacService = require('../services/rbacService');
const auditLogService = require('../services/auditLogService');
const businessEventEngine = require('../services/businessEventEngine');

test('an active coupon for a public commerce company emits PROMOTION_CREATED without its code', async (context) => {
  const company = {
    _id: '507f1f77bcf86cd799439011',
    ownerId: '507f191e810c19729de860ea',
    categoryId: '15',
    categoryIds: ['15'],
    setupStatus: 'ready',
    enabledModules: [{ key: 'promotions', enabled: true }],
  };
  const user = { _id: '507f191e810c19729de860eb' };
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ company, user }));
  context.mock.method(auditLogService, 'logAuditEvent', async () => true);
  context.mock.method(PromotionCoupon, 'create', async (values) => ({ _id: '507f191e810c19729de860ec', ...values }));
  const emitted = [];
  context.mock.method(businessEventEngine.businessEventEngine || businessEventEngine, 'publish', async (event) => { emitted.push(event); return event; });

  const router = require('../routes/promotionRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({
    user: { uid: 'owner-firebase' },
    params: { companyId: company._id },
    body: { code: 'WELCOME10', title: 'Spring offer', currency: 'USD', discountPercent: 10, startsAt: '2027-01-01T00:00:00.000Z' },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].eventType, 'PROMOTION_CREATED');
  assert.equal(emitted[0].metadata.title, 'Spring offer');
  assert.equal(emitted[0].metadata.discountPercent, 10);
  assert.equal(emitted[0].metadata.code, undefined);
});

test('promotion views count public offers without a notification and deduplicate', async (context) => {
  const companyId = '507f1f77bcf86cd799439011';
  const couponId = '507f191e810c19729de860ec';
  const userId = '507f191e810c19729de860eb';
  let recorded = false;
  const query = (value) => ({ select() { return this; }, async lean() { return value; } });
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  const notificationLookup = context.mock.method(Notification, 'exists', async () => null);
  context.mock.method(PromotionCoupon, 'findOne', () => query({ _id: couponId, companyId, createdBy: 'creator' }));
  context.mock.method(Company, 'findById', () => query({ _id: companyId, ownerId: 'owner', categoryId: '15', setupStatus: 'ready', enabledModules: [{ key: 'promotions', enabled: true }] }));
  context.mock.method(Employee, 'exists', async () => false);
  const update = context.mock.method(PublicationView, 'updateOne', async () => { const upsertedCount = recorded ? 0 : 1; recorded = true; return { upsertedCount }; });
  const router = require('../routes/promotionRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:couponId/view').route;
  const handler = route.stack[0].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const request = { user: { uid: 'user' }, params: { couponId } };
  const first = response();
  await handler(request, first);
  const second = response();
  await handler(request, second);
  assert.equal(first.body.counted, true);
  assert.equal(second.body.counted, false);
  assert.equal(notificationLookup.mock.callCount(), 0);
});

test('promotion view totals require company permissions', async (context) => {
  const companyId = '507f1f77bcf86cd799439011';
  const couponId = '507f191e810c19729de860ec';
  let allowed = false;
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => allowed
    ? { company: { _id: companyId, categoryId: '15', enabledModules: [{ key: 'promotions', enabled: true }] }, isOwner: true }
    : { error: { status: 403, message: 'Forbidden' } });
  context.mock.method(PromotionCoupon, 'find', () => ({ sort() { return this; }, skip() { return this; }, limit() { return this; }, async lean() { return [{ _id: couponId }]; } }));
  context.mock.method(PromotionCoupon, 'countDocuments', async () => 1);
  const aggregate = context.mock.method(PublicationView, 'aggregate', async () => [{ _id: couponId, count: 3 }]);
  const routePath = require.resolve('../routes/promotionRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.get).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const request = { user: { uid: 'user' }, params: { companyId }, query: {} };
  const denied = response();
  await handler(request, denied);
  assert.equal(denied.statusCode, 403);
  assert.equal(aggregate.mock.callCount(), 0);
  allowed = true;
  const success = response();
  await handler(request, success);
  assert.equal(success.body.data[0].viewCount, 3);
  delete require.cache[routePath];
});