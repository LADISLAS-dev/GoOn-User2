const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const User = require('../models/User');
const { businessEventEngine } = require('../services/businessEventEngine');
const BusinessEvent = require('../models/BusinessEvent');
const rbacService = require('../services/rbacService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.lean = () => promise;
  return promise;
}

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

test('opening a public service records one daily interest event for an authenticated non-owner', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const serviceId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const company = {
    _id: companyId,
    ownerId: new mongoose.Types.ObjectId(),
    setupStatus: 'ready',
    services: [{ _id: serviceId, categoryId: 'repairs' }],
  };
  const emitted = [];
  context.mock.method(Company, 'findById', () => query(company));
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(Employee, 'exists', async () => null);
  context.mock.method(businessEventEngine, 'publish', async (event) => { emitted.push(event); return event; });

  const router = require('../routes/companyRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:id/services/:serviceId/view' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const request = {
    user: { uid: 'customer-firebase' },
    params: { id: String(companyId), serviceId: String(serviceId) },
  };
  const first = response();
  await handler(request, first);
  const second = response();
  await handler(request, second);

  assert.equal(first.statusCode, 202);
  assert.equal(emitted.length, 2);
  assert.equal(emitted[0].eventType, 'SERVICE_VIEWED');
  assert.equal(String(emitted[0].businessId), String(companyId));
  assert.equal(String(emitted[0].userId), String(userId));
  assert.equal(emitted[0].eventId, emitted[1].eventId);
  assert.equal(emitted[0].metadata.categoryId, 'repairs');
});

test('service viewer counts require analytics access and deduplicate accounts', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const serviceId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  let allowed = false;
  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ permission }) => {
    assert.equal(permission, 'analytics:read');
    return allowed ? { company: { _id: companyId, ownerId } } : { error: { status: 403, message: 'Forbidden' } };
  });
  context.mock.method(Company, 'findById', () => query({ services: [{ _id: serviceId }] }));
  context.mock.method(Employee, 'find', () => query([]));
  let pipeline;
  const aggregate = context.mock.method(BusinessEvent, 'aggregate', async (input) => { pipeline = input; return [{ _id: String(serviceId), count: 2 }]; });
  const routePath = require.resolve('../routes/companyRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/:id/services/:serviceId/view-count').route;
  const handler = route.stack[route.stack.length - 1].handle;
  const request = { user: { uid: 'user' }, params: { id: String(companyId), serviceId: String(serviceId) } };
  const denied = response();
  await handler(request, denied);
  assert.equal(denied.statusCode, 403);
  assert.equal(aggregate.mock.callCount(), 0);
  allowed = true;
  const success = response();
  await handler(request, success);
  assert.equal(success.body.viewCount, 2);
  assert.equal(pipeline[0].$match.eventType, 'SERVICE_VIEWED');
  assert.equal(pipeline[1].$group._id.userId, '$userId');
  delete require.cache[routePath];
});

test('service list counts remain scoped to an authorized company', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const serviceId = new mongoose.Types.ObjectId();
  let allowed = false;
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => allowed ? { company: { _id: companyId, ownerId: 'owner' } } : { error: { status: 403, message: 'Forbidden' } });
  context.mock.method(Company, 'findById', () => query({ services: [{ _id: serviceId }] }));
  context.mock.method(Employee, 'find', () => query([]));
  const aggregate = context.mock.method(BusinessEvent, 'aggregate', async () => [{ _id: String(serviceId), count: 4 }]);
  const routePath = require.resolve('../routes/companyRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/:id/services/view-counts').route;
  const handler = route.stack[route.stack.length - 1].handle;
  const request = { user: { uid: 'user' }, params: { id: String(companyId) } };
  const denied = response();
  await handler(request, denied);
  assert.equal(denied.statusCode, 403);
  assert.equal(aggregate.mock.callCount(), 0);
  allowed = true;
  const success = response();
  await handler(request, success);
  assert.equal(success.body.data[0].viewCount, 4);
  delete require.cache[routePath];
});