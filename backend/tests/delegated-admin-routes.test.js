const test = require('node:test');
const assert = require('node:assert/strict');
const Company = require('../models/company');
const SalesOrder = require('../models/SalesOrder');
const PlatformDelegation = require('../models/PlatformDelegation');
const User = require('../models/User');
const { findActiveDelegation } = require('../services/platformDelegationService');

const companyId = '507f1f77bcf86cd799439011';
const otherCompanyId = '507f1f77bcf86cd799439012';

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

function routeHandler(context, method, routePath) {
  const file = require.resolve('../routes/delegatedAdminRoutes');
  delete require.cache[file];
  context.after(() => delete require.cache[file]);
  const router = require(file);
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method]).route.stack.at(-1).handle;
}

test('active delegation requires an active record and a non-suspended GoOn user', async (context) => {
  const delegation = { firebaseUid: 'delegate-uid', userId: 'user-id', roleKey: 'manager', companyIds: [companyId] };
  let userStatus = 'active';
  context.mock.method(PlatformDelegation, 'findOne', (filter) => {
    assert.deepEqual(filter, { firebaseUid: 'delegate-uid', status: 'active' });
    return { select() { return this; }, lean: async () => delegation };
  });
  context.mock.method(User, 'findById', (id) => {
    assert.equal(id, 'user-id');
    return { select() { return this; }, lean: async () => ({ _id: id, adminAccessStatus: userStatus }) };
  });

  assert.equal(await findActiveDelegation('delegate-uid'), delegation);
  userStatus = 'suspended';
  assert.equal(await findActiveDelegation('delegate-uid'), null);
  assert.equal(await findActiveDelegation(''), null);
});

test('delegated company list queries only assigned businesses and excludes archived ones', async (context) => {
  let filter;
  const companies = [{ _id: companyId, name: 'Assigned shop' }];
  context.mock.method(Company, 'find', (query) => {
    filter = query;
    return { select() { return this; }, sort() { return this; }, lean: async () => companies };
  });
  const handler = routeHandler(context, 'get', '/companies');
  const res = response();
  await handler({ platformDelegation: { companyIds: [companyId], roleKey: 'staff' } }, res);

  assert.deepEqual(filter._id.$in, [companyId]);
  assert.equal(filter['archive.archivedAt'], null);
  assert.deepEqual(res.body.data, companies);
});

test('staff cannot read sales orders, and unassigned companies are hidden', async (context) => {
  const findOrders = context.mock.method(SalesOrder, 'find', () => { throw new Error('must not query orders'); });
  context.mock.method(Company, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: companyId }) }));
  const handler = routeHandler(context, 'get', '/companies/:companyId/orders');
  const staffResponse = response();
  await handler({ params: { companyId }, query: {}, platformDelegation: { companyIds: [companyId], roleKey: 'staff' } }, staffResponse);
  assert.equal(staffResponse.statusCode, 403);

  const unassignedResponse = response();
  await handler({ params: { companyId: otherCompanyId }, query: {}, platformDelegation: { companyIds: [companyId], roleKey: 'manager' } }, unassignedResponse);
  assert.equal(unassignedResponse.statusCode, 404);
  assert.equal(findOrders.mock.callCount(), 0);
});

test('assigned but archived companies cannot expose sales orders', async (context) => {
  const findOrders = context.mock.method(SalesOrder, 'find', () => { throw new Error('must not query archived orders'); });
  context.mock.method(Company, 'findOne', () => ({ select() { return this; }, lean: async () => null }));
  const handler = routeHandler(context, 'get', '/companies/:companyId/orders');
  const res = response();
  await handler({ params: { companyId }, query: {}, platformDelegation: { companyIds: [companyId], roleKey: 'manager' } }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(findOrders.mock.callCount(), 0);
});

test('manager order queries remain constrained to the selected assigned company', async (context) => {
  let filter;
  let selectedFields;
  const orders = [{ _id: 'order-id', orderNumber: 'SO-1', companyId }];
  context.mock.method(Company, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: companyId }) }));
  context.mock.method(SalesOrder, 'find', (query) => {
    filter = query;
    return {
      select(value) { selectedFields = value; return this; },
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      lean: async () => orders,
    };
  });
  context.mock.method(SalesOrder, 'countDocuments', async (query) => {
    assert.deepEqual(query, { companyId });
    return 1;
  });
  const handler = routeHandler(context, 'get', '/companies/:companyId/orders');
  const res = response();
  await handler({ params: { companyId }, query: { page: '1', limit: '500' }, platformDelegation: { companyIds: [companyId], roleKey: 'manager' } }, res);

  assert.deepEqual(filter, { companyId });
  assert.match(selectedFields, /orderNumber status/);
  assert.doesNotMatch(selectedFields, /deliveryAddress stripePaymentIntentId/);
  assert.equal(res.body.pagination.limit, 50);
  assert.deepEqual(res.body.data, orders);
});