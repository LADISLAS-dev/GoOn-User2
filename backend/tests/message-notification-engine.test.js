const test = require('node:test');
const assert = require('node:assert/strict');
const Message = require('../models/Message');
const Company = require('../models/company');
const User = require('../models/User');
const { notificationEngine } = require('../services/notificationEngine');
const { businessEventEngine } = require('../services/businessEventEngine');
const router = require('../routes/messageRoutes');

test('message call invitations validate the room URL and notify with video_call payload', async (context) => {
  context.mock.method(User, 'findOne', async () => ({ _id: 'owner-1', name: 'Owner' }));
  context.mock.method(User, 'findById', async () => ({ _id: 'customer-1', name: 'Customer', language: 'fr' }));
  context.mock.method(Company, 'findById', async () => ({ _id: 'company-1', ownerId: 'owner-1' }));
  const create = context.mock.method(Message, 'create', async (values) => ({ _id: 'message-call', ...values }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);
  context.mock.method(businessEventEngine, 'publish', async (event) => event);
  const route = router.stack.find((layer) => layer.route?.path === '/' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  const callUrl = 'https://framatalk.org/goon-507f1f77bcf86cd799439011-ab12cd34';
  await handler({ user: { uid: 'owner-firebase' }, body: { companyId: 'company-1', receiverId: 'customer-1', text: '', callUrl } }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(create.mock.calls[0].arguments[0].callUrl, callUrl);
  const request = notify.mock.calls[0].arguments[0];
  assert.equal(request.notification.type, 'video_call');
  assert.equal(request.notification.message, 'Appel vidéo');
  assert.equal(request.notification.priority, 'high');
  assert.equal(request.data.meetingUrl, callUrl);
  assert.equal(request.data.roomLabel, 'Owner');
});

test('message call invitations reject untrusted URLs before saving', async (context) => {
  const create = context.mock.method(Message, 'create', async (values) => ({ _id: 'message-call', ...values }));
  const route = router.stack.find((layer) => layer.route?.path === '/' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ body: { companyId: 'company-1', receiverId: 'customer-1', callUrl: 'https://evil.example/room' } }, response);
  assert.equal(response.statusCode, 400);
  assert.equal(create.mock.callCount(), 0);
});

test('messages preserve shared-device token exclusion and the API response', async (context) => {
  context.mock.method(User, 'findOne', async () => ({ _id: 'owner-1', name: 'Owner', expoPushToken: 'ExpoPushToken[shared]' }));
  context.mock.method(User, 'findById', async () => ({ _id: 'customer-1', expoPushToken: 'ExpoPushToken[shared]' }));
  context.mock.method(Company, 'findById', async () => ({ _id: 'company-1', ownerId: 'owner-1' }));
  context.mock.method(Message, 'create', async (values) => ({ _id: 'message-1', ...values }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);
  const publish = context.mock.method(businessEventEngine, 'publish', async (event) => event);
  const route = router.stack.find((layer) => layer.route?.path === '/' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'owner-firebase' }, body: { companyId: 'company-1', receiverId: 'customer-1', text: 'Hello' } }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body._id, 'message-1');
  const request = notify.mock.calls[0].arguments[0];
  assert.equal(request.notification.idempotencyKey, 'message:message-1:created');
  assert.equal(request.data.senderName, 'Owner');
  assert.equal(request.pushOptions.tokens.length, 0);
  assert.match(request.skipPushReason, /same device/);
  assert.equal(publish.mock.callCount(), 1);
  assert.equal(publish.mock.calls[0].arguments[0].eventType, 'MESSAGE_RECEIVED');
});