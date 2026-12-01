const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Company = require('../models/company');
const User = require('../models/User');
const businessEventEngine = require('../services/businessEventEngine');

test('a service added to a public company emits SERVICE_CREATED', async (context) => {
  const ownerId = new mongoose.Types.ObjectId();
  const company = new Company({
    name: 'Public service business', ownerId, setupStatus: 'ready', services: [],
  });
  context.mock.method(User, 'findOne', () => {
    const query = Promise.resolve({ _id: ownerId });
    query.select = () => query;
    return query;
  });
  context.mock.method(Company, 'findById', async () => company);
  context.mock.method(company, 'save', async () => company);
  const emitted = [];
  context.mock.method(businessEventEngine.businessEventEngine || businessEventEngine, 'publish', async (event) => { emitted.push(event); return event; });

  const router = require('../routes/companyRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:id/services' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'owner-firebase' }, params: { id: String(company._id) }, body: { name: 'Brake repair', category: 'Maintenance', price: 25000 } }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.name, 'Brake repair');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].eventType, 'SERVICE_CREATED');
  assert.equal(emitted[0].metadata.name, 'Brake repair');
  assert.equal(String(emitted[0].businessId), String(company._id));
});