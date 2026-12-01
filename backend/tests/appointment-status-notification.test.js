const test = require('node:test');
const assert = require('node:assert/strict');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const rbac = require('../services/rbacService');
const audit = require('../services/auditLogService');
const { notificationEngine } = require('../services/notificationEngine');

test('appointment status changes notify the correct participant through the engine', async (context) => {
  context.mock.method(rbac, 'resolveCompanyAccess', async () => ({ company: { ownerId: 'owner-1' } }));
  context.mock.method(audit, 'logAuditEvent', async () => true);
  context.mock.method(User, 'findOne', async () => ({ _id: 'owner-1', name: 'Owner' }));
  context.mock.method(User, 'findById', async (id) => ({ _id: id, language: 'en' }));
  context.mock.method(Appointment, 'findById', async () => ({
    _id: 'appointment-1', companyId: 'company-1', senderId: 'customer-1', receiverId: 'owner-1', status: 'pending',
    updatedAt: new Date('2026-01-01T10:00:00.000Z'),
  }));
  context.mock.method(Appointment, 'findByIdAndUpdate', async () => ({ _id: 'appointment-1', status: 'accepted' }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);
  const router = require('../routes/appointmentRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:id' && layer.route.methods.patch).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'owner-firebase' }, params: { id: 'appointment-1' }, body: { status: 'accepted' } }, response);
  assert.equal(response.body.status, 'accepted');
  assert.equal(notify.mock.callCount(), 1);
  const request = notify.mock.calls[0].arguments[0];
  assert.equal(request.receiver._id, 'customer-1');
  assert.equal(request.notification.status, 'accepted');
  assert.equal(request.notification.idempotencyKey, `appointment:appointment-1:transition:pending:accepted:${Date.parse('2026-01-01T10:00:00.000Z')}`);
  assert.equal(request.data.appointmentId, 'appointment-1');
  assert.equal(request.data.senderName, 'Owner');
});

test('a confirmed appointment remains successful if the notification fails', async (context) => {
  context.mock.method(rbac, 'resolveCompanyAccess', async () => ({ company: { ownerId: 'owner-1' } }));
  context.mock.method(audit, 'logAuditEvent', async () => true);
  context.mock.method(User, 'findOne', async () => ({ _id: 'owner-1', name: 'Owner' }));
  context.mock.method(User, 'findById', async (id) => ({ _id: id, language: 'en' }));
  context.mock.method(Appointment, 'findById', async () => ({ _id: 'appointment-1', companyId: 'company-1', senderId: 'customer-1', receiverId: 'owner-1', status: 'pending', updatedAt: new Date() }));
  context.mock.method(Appointment, 'findByIdAndUpdate', async () => ({ _id: 'appointment-1', status: 'accepted' }));
  context.mock.method(notificationEngine, 'notify', async () => { throw new Error('Notification unavailable'); });
  const router = require('../routes/appointmentRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:id' && layer.route.methods.patch).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'owner-firebase' }, params: { id: 'appointment-1' }, body: { status: 'accepted' } }, response);
  assert.equal(response.body.status, 'accepted');
});