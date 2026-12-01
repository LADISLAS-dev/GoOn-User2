const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const rbacService = require('../services/rbacService');
const businessEventModule = require('../services/businessEventEngine');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.lean = () => promise;
  return promise;
}

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

test('business review response requires appointment management and emits only reviewer identifiers', async (context) => {
  const appointmentId = new mongoose.Types.ObjectId();
  const appreciationId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const reviewerId = new mongoose.Types.ObjectId();
  const responderId = new mongoose.Types.ObjectId();
  let review = { _id: appreciationId, reviewerId, businessResponse: '' };
  let requestedPermission;
  const emitted = [];

  context.mock.method(Appointment, 'findById', () => query({ _id: appointmentId, companyId }));
  context.mock.method(rbacService, 'resolveCompanyAccess', async (input) => {
    requestedPermission = input.permission;
    return { company: { _id: companyId }, user: { _id: responderId } };
  });
  context.mock.method(AppointmentAppreciation, 'findOne', () => query(review));
  context.mock.method(AppointmentAppreciation, 'findByIdAndUpdate', (id, update) => {
    review = { ...review, ...update.$set };
    return query(review);
  });
  context.mock.method(businessEventModule.businessEventEngine, 'publish', async (event) => { emitted.push(event); return event; });

  const router = require('../routes/appointmentRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:id/appreciations/:appreciationId/business-response' && layer.route.methods.patch).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const request = {
    user: { uid: 'business-user' },
    params: { id: String(appointmentId), appreciationId: String(appreciationId) },
    body: { businessResponse: 'Thank you for sharing your feedback.' },
  };

  const result = response();
  await handler(request, result);
  assert.equal(result.statusCode, undefined);
  assert.equal(requestedPermission, 'appointments:manage');
  assert.equal(result.body.data.businessResponse, 'Thank you for sharing your feedback.');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].eventType, 'REVIEW_RESPONDED');
  assert.equal(emitted[0].metadata.reviewerId, String(reviewerId));
  assert.equal(Object.hasOwn(emitted[0].metadata, 'response'), false);

  const duplicate = response();
  await handler(request, duplicate);
  assert.equal(emitted.length, 1);
});