const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Company = require('../models/company');
const User = require('../models/User');
const InventoryMovement = require('../models/InventoryMovement');
const Employee = require('../models/Employee');
const BusinessEvent = require('../models/BusinessEvent');
const rbacService = require('../services/rbacService');
const auditLogService = require('../services/auditLogService');
const businessEventEngine = require('../services/businessEventEngine');

function responseRecorder() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('PRODUCT_CREATED is emitted only for products visible in an already-public catalog', async (context) => {
  let company = { _id: new mongoose.Types.ObjectId(), categoryId: '15', categoryIds: ['15'], setupStatus: 'ready' };
  const emitted = [];
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ company, user: { _id: new mongoose.Types.ObjectId() } }));
  context.mock.method(auditLogService, 'logAuditEvent', async () => true);
  context.mock.method(Product, 'create', async (values) => ({
    _id: new mongoose.Types.ObjectId(),
    ...values,
    status: 'active',
    isAvailable: values.isAvailable !== false,
    stockOnHand: 5,
  }));
  context.mock.method(businessEventEngine.businessEventEngine || businessEventEngine, 'publish', async (event) => { emitted.push(event); return event; });

  const router = require('../routes/productRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const request = (body) => ({ user: { uid: 'owner-firebase' }, params: { companyId: String(company._id) }, body });
  const input = { name: 'New item', sku: 'NEW-ITEM', priceMinor: 1250, currency: 'XOF' };

  const publicResponse = responseRecorder();
  await handler(request(input), publicResponse);
  assert.equal(publicResponse.statusCode, 201);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].eventType, 'PRODUCT_CREATED');
  assert.equal(emitted[0].metadata.channel, 'retail');

  company = { ...company, setupStatus: 'draft' };
  const draftResponse = responseRecorder();
  await handler(request({ ...input, sku: 'DRAFT-ITEM' }), draftResponse);
  assert.equal(draftResponse.statusCode, 201);
  assert.equal(emitted.length, 1);

  company = { ...company, categoryId: '2', categoryIds: ['2'], setupStatus: 'ready' };
  const unavailableResponse = responseRecorder();
  await handler(request({ ...input, sku: 'UNAVAILABLE-DISH', isAvailable: false }), unavailableResponse);
  assert.equal(unavailableResponse.statusCode, 201);
  assert.equal(emitted.length, 1);
});

test('PRODUCT_RESTOCKED is emitted only when a public product moves from zero stock to available', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const productId = new mongoose.Types.ObjectId();
  let stockOnHand = 0;
  let movementId = 0;
  const emitted = [];
  const company = { _id: companyId, categoryId: '15', categoryIds: ['15'], setupStatus: 'ready' };
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ company, user: { _id: new mongoose.Types.ObjectId() } }));
  context.mock.method(auditLogService, 'logAuditEvent', async () => true);
  context.mock.method(Product, 'findById', async () => ({
    _id: productId,
    companyId,
    name: 'Lamp',
    status: 'active',
    isAvailable: true,
    stockOnHand,
  }));
  context.mock.method(Product, 'findOneAndUpdate', async () => ({
    _id: productId,
    companyId,
    name: 'Lamp',
    status: 'active',
    isAvailable: true,
    stockOnHand: stockOnHand += 5,
  }));
  context.mock.method(InventoryMovement, 'create', async () => ({ _id: `movement-${++movementId}` }));
  context.mock.method(businessEventEngine.businessEventEngine || businessEventEngine, 'publish', async (event) => { emitted.push(event); return event; });

  const router = require('../routes/productRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:productId/movements' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const request = {
    user: { uid: 'owner-firebase' },
    params: { productId: String(productId) },
    body: { delta: 5, reason: 'restock' },
  };

  const firstResponse = responseRecorder();
  await handler(request, firstResponse);
  assert.equal(firstResponse.statusCode, 201);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].eventType, 'PRODUCT_RESTOCKED');
  assert.equal(emitted[0].metadata.productName, 'Lamp');

  const secondResponse = responseRecorder();
  await handler(request, secondResponse);
  assert.equal(secondResponse.statusCode, 201);
  assert.equal(emitted.length, 1);
});

test('PRODUCT_VIEWED is emitted on detail open with one stable event id per user, product, and day', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const productId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const emitted = [];
  context.mock.method(Product, 'findOne', () => query({
    _id: productId,
    companyId,
    status: 'active',
    isAvailable: true,
    category: 'Lighting',
    categoryId: '15',
  }));
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(Employee, 'exists', async () => null);
  context.mock.method(Company, 'findById', () => query({
    _id: companyId,
    ownerId: new mongoose.Types.ObjectId(),
    categoryId: '15',
    categoryIds: ['15'],
    setupStatus: 'ready',
  }));
  context.mock.method(businessEventEngine.businessEventEngine || businessEventEngine, 'publish', async (event) => { emitted.push(event); return event; });

  const router = require('../routes/productRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:productId/view' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const request = { user: { uid: 'customer-firebase' }, params: { productId: String(productId) } };

  const first = responseRecorder();
  await handler(request, first);
  const second = responseRecorder();
  await handler(request, second);

  assert.equal(first.statusCode, 202);
  assert.equal(second.statusCode, 202);
  assert.equal(emitted[0].eventType, 'PRODUCT_VIEWED');
  assert.equal(String(emitted[0].userId), String(userId));
  assert.equal(emitted[0].eventId, emitted[1].eventId);
  assert.equal(emitted[0].metadata.categoryId, '15');
});

test('professional product counts aggregate unique users and exclude staff', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const productId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const staffId = new mongoose.Types.ObjectId();
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ company: { _id: companyId, ownerId }, isOwner: true }));
  context.mock.method(Product, 'find', () => ({ sort() { return this; }, skip() { return this; }, limit() { return this; }, async lean() { return [{ _id: productId }]; } }));
  context.mock.method(Product, 'countDocuments', async () => 1);
  context.mock.method(Employee, 'find', () => query([{ userId: staffId }]));
  let pipeline;
  context.mock.method(BusinessEvent, 'aggregate', async (input) => { pipeline = input; return [{ _id: String(productId), count: 2 }]; });
  const routePath = require.resolve('../routes/productRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.get).route.stack[0].handle;
  const res = responseRecorder();
  await handler({ user: { uid: 'owner' }, params: { companyId: String(companyId) }, query: {} }, res);
  assert.equal(res.body.data[0].viewCount, 2);
  assert.deepEqual(pipeline[0].$match.userId.$nin, [ownerId, staffId]);
  assert.equal(pipeline[1].$group._id.userId, '$userId');
  delete require.cache[routePath];
});
