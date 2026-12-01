const test = require('node:test');
const assert = require('node:assert/strict');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const Company = require('../models/company');
const MarketplaceListing = require('../models/MarketplaceListing');
const { notificationEngine } = require('../services/notificationEngine');
const { businessEventEngine } = require('../services/businessEventEngine');
const { createAppointment } = require('../controllers/appointmentController');

test('appointment creation keeps its response and localized push via the engine', async (context) => {
  context.mock.method(User, 'findById', async (id) => ({ _id: id, name: id === 'sender-1' ? 'Sender' : 'Receiver', language: 'en' }));
  context.mock.method(Appointment, 'create', async (values) => ({ _id: 'appointment-1', ...values }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);
  const publish = context.mock.method(businessEventEngine, 'publish', async (event) => event);
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await createAppointment({ body: {
    companyId: 'company-1', senderId: 'sender-1', receiverId: 'receiver-1', message: 'Hello',
  } }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.appointment._id, 'appointment-1');
  const request = notify.mock.calls[0].arguments[0];
  assert.equal(request.notification.title, 'Sender');
  assert.match(request.push.title, /appointment/i);
  assert.equal(request.data.appointmentId, 'appointment-1');
  assert.equal(request.notification.idempotencyKey, 'appointment:appointment-1:created');
  assert.equal(request.legacyDeliveryStatus, true);
  assert.equal(publish.mock.callCount(), 1);
  assert.equal(publish.mock.calls[0].arguments[0].eventType, 'APPOINTMENT_CREATED');
  assert.equal(publish.mock.calls[0].arguments[0].metadata.message, undefined);
});

test('property viewing is linked to an active listing owned by the company', async (context) => {
  const companyId = '507f1f77bcf86cd799439011';
  const listingId = '507f1f77bcf86cd799439012';
  const senderId = '507f1f77bcf86cd799439013';
  const ownerId = '507f1f77bcf86cd799439014';
  context.mock.method(User, 'findOne', async () => ({ _id: senderId }));
  context.mock.method(User, 'findById', async (id) => ({ _id: id, name: String(id) === senderId ? 'Sender' : 'Owner', language: 'en' }));
  context.mock.method(Company, 'findById', async () => ({ _id: companyId, ownerId, setupStatus: 'ready' }));
  let filter;
  context.mock.method(MarketplaceListing, 'findOne', (query) => {
    filter = query;
    return { select() { return this; }, async lean() { return { _id: listingId }; } };
  });
  context.mock.method(Appointment, 'create', async (values) => ({ _id: 'appointment-1', ...values }));
  context.mock.method(notificationEngine, 'notify', async (values) => values);
  context.mock.method(businessEventEngine, 'publish', async (event) => event);
  const router = require('../routes/appointmentRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'candidate' }, body: { companyId, marketplaceListingId: listingId, date: '2099-01-01T10:00:00.000Z', message: 'Viewing: House' } }, response);
  assert.deepEqual(filter, { _id: listingId, companyId, listingType: 'property', status: 'active' });
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.appointment.marketplaceListingId, listingId);
  assert.equal(response.body.appointment.status, 'pending');
  assert.equal(response.body.appointment.receiverId, ownerId);
});

test('property viewing rejects unavailable listings and dates in the past', async (context) => {
  const companyId = '507f1f77bcf86cd799439011';
  const listingId = '507f1f77bcf86cd799439012';
  context.mock.method(User, 'findOne', async () => ({ _id: 'candidate' }));
  context.mock.method(Company, 'findById', async () => ({ _id: companyId, ownerId: 'owner', setupStatus: 'ready' }));
  let listing = null;
  context.mock.method(MarketplaceListing, 'findOne', () => ({ select() { return this; }, async lean() { return listing; } }));
  const create = context.mock.method(Appointment, 'create', async () => { throw new Error('Unexpected creation'); });
  const router = require('../routes/appointmentRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const request = { user: { uid: 'candidate' }, body: { companyId, marketplaceListingId: listingId, date: '2099-01-01T10:00:00.000Z', message: 'Viewing' } };
  const unavailable = response();
  await handler(request, unavailable);
  assert.equal(unavailable.statusCode, 404);
  listing = { _id: listingId };
  const past = response();
  await handler({ ...request, body: { ...request.body, date: '2000-01-01T10:00:00.000Z' } }, past);
  assert.equal(past.statusCode, 400);
  assert.equal(create.mock.callCount(), 0);
});

test('a saved appointment is not reported as failed when notification delivery fails', async (context) => {
  context.mock.method(User, 'findById', async (id) => ({ _id: id, name: 'User', language: 'en' }));
  context.mock.method(Appointment, 'create', async (values) => ({ _id: 'appointment-1', ...values }));
  context.mock.method(businessEventEngine, 'publish', async (event) => event);
  context.mock.method(notificationEngine, 'notify', async () => { throw new Error('Notification unavailable'); });
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await createAppointment({ body: { companyId: 'company', senderId: 'sender', receiverId: 'owner', message: 'Viewing' } }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.appointment.status, 'pending');
});