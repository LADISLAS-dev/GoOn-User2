const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User');
const Notification = require('../models/Notification');
const NotificationInteraction = require('../models/NotificationInteraction');
const { notificationEngine } = require('../services/notificationEngine');
const businessEventModule = require('../services/businessEventEngine');
const { sendNotification, getNotifications, markAllAsRead, recordNotificationInteraction, deleteNotification } = require('../controllers/notificationController');

test('notification API keeps its response and push payload while using the engine', async (context) => {
  context.mock.method(User, 'findOne', async () => ({ _id: 'sender-1', name: 'Sender' }));
  context.mock.method(User, 'findById', async () => ({ _id: 'receiver-1' }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => ({ _id: 'notification-1', ...values.notification, status: 'sent' }));
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await sendNotification({
    user: { uid: 'firebase-1' },
    body: { receiverId: 'receiver-1', message: ' Hello ', companyId: 'company-1', appointmentId: 'appointment-1' },
  }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.status, 'sent');
  const request = notify.mock.calls[0].arguments[0];
  assert.equal(request.notification.message, 'Hello');
  assert.equal(request.notification.type, 'appointment');
  assert.equal(request.data.senderId, 'sender-1');
  assert.equal(request.data.companyId, 'company-1');
  assert.equal(request.legacyDeliveryStatus, true);
});

test('dismissing a business notification emits a negative-interest event without notification copy', async (context) => {
  const emitted = [];
  let dismissedInteraction;
  context.mock.method(User, 'findOne', async () => ({ _id: 'user-1' }));
  context.mock.method(Notification, 'findOneAndDelete', async () => ({
    _id: 'notification-1',
    receiverId: 'user-1',
    companyId: 'company-1',
    type: 'business_update',
    message: 'private notification body',
  }));
  context.mock.method(NotificationInteraction, 'findOneAndUpdate', async (...args) => { dismissedInteraction = args; return {}; });
  context.mock.method(businessEventModule.businessEventEngine, 'publish', async (event) => { emitted.push(event); return event; });
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };

  await deleteNotification({ user: { uid: 'firebase-1' }, params: { id: 'notification-1' } }, response);
  assert.equal(response.body.success, true);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].eventType, 'BUSINESS_NOTIFICATION_DISMISSED');
  assert.equal(emitted[0].metadata.notificationType, 'business_update');
  assert.equal(Object.hasOwn(emitted[0].metadata, 'message'), false);
  assert.equal(dismissedInteraction[1].$setOnInsert.eventType, 'dismissed');
  assert.equal(Object.hasOwn(dismissedInteraction[1].$setOnInsert, 'message'), false);
});

test('notification listing uses a stable cursor and returns total unread counts', async (context) => {
  const receiverId = new (require('mongoose').Types.ObjectId)();
  const rows = [0, 1, 2].map((index) => ({
    _id: new (require('mongoose').Types.ObjectId)(),
    receiverId,
    read: index === 0,
    createdAt: new Date(Date.UTC(2026, 0, 3 - index)),
  }));
  let filter;
  let requestedLimit;
  context.mock.method(User, 'findOne', async () => ({ _id: receiverId }));
  context.mock.method(Notification, 'find', (value) => {
    filter = value;
    const chain = {
      populate() { return this; },
      sort(value) { this.sortValue = value; return this; },
      limit(value) { requestedLimit = value; return this; },
      lean: async () => rows.slice(0, requestedLimit),
    };
    return chain;
  });
  context.mock.method(Notification, 'countDocuments', async (value) => value.read ? 2 : 10);
  const res = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };

  await getNotifications({ user: { uid: 'firebase-1' }, params: { userId: String(receiverId) }, query: { limit: '2' } }, res);

  assert.equal(requestedLimit, 3);
  assert.equal(String(filter.receiverId), String(receiverId));
  assert.equal(res.body.notifications.length, 2);
  assert.equal(res.body.total, 10);
  assert.equal(res.body.unreadCount, 2);
  assert.equal(res.body.hasMore, true);
  assert.ok(res.body.nextCursor);
});

test('bulk mark-as-read updates only the authenticated user notifications', async (context) => {
  const userId = 'user-1';
  let update;
  context.mock.method(User, 'findOne', async () => ({ _id: userId }));
  context.mock.method(Notification, 'updateMany', async (...args) => { update = args; return { modifiedCount: 4 }; });
  const res = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };

  await markAllAsRead({ user: { uid: 'firebase-1' } }, res);

  assert.deepEqual(update[0], { receiverId: userId, read: { $ne: true } });
  assert.equal(update[1].$set.read, true);
  assert.ok(update[1].$set.readAt instanceof Date);
  assert.deepEqual(res.body, { success: true, modifiedCount: 4 });
});

test('opening a notification records an idempotent interaction and marks only its owner copy read', async (context) => {
  const userId = 'user-1';
  const notificationId = new mongoose.Types.ObjectId().toString();
  let interactionWrite;
  let notificationUpdate;
  context.mock.method(User, 'findOne', async () => ({ _id: userId }));
  context.mock.method(Notification, 'findOne', () => ({
    select() { return this; },
    lean: async () => ({ _id: notificationId, receiverId: userId, companyId: 'company-1', targetType: 'BUSINESS', targetId: 'company-1' }),
  }));
  context.mock.method(NotificationInteraction, 'findOneAndUpdate', async (...args) => { interactionWrite = args; return {}; });
  context.mock.method(Notification, 'updateOne', async (...args) => { notificationUpdate = args; return { modifiedCount: 1 }; });
  const res = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };

  await recordNotificationInteraction({
    user: { uid: 'firebase-1' },
    params: { id: notificationId },
    body: { eventType: 'opened', source: 'center' },
  }, res);

  assert.equal(interactionWrite[0].interactionKey, `${notificationId}:${userId}:opened`);
  assert.equal(interactionWrite[1].$setOnInsert.targetType, 'BUSINESS');
  assert.deepEqual(notificationUpdate[0], { _id: notificationId, receiverId: userId });
  assert.equal(notificationUpdate[1].$set.read, true);
  assert.ok(notificationUpdate[1].$set.openedAt instanceof Date);
  assert.deepEqual(res.body, { success: true, eventType: 'opened' });
});

test('detail duration interactions are bounded by the server', async (context) => {
  let interactionUpdate;
  context.mock.method(User, 'findOne', async () => ({ _id: 'user-1' }));
  context.mock.method(Notification, 'findOne', () => ({
    select() { return this; },
    lean: async () => ({ _id: 'notification-1', receiverId: 'user-1' }),
  }));
  context.mock.method(NotificationInteraction, 'findOneAndUpdate', async (...args) => { interactionUpdate = args; return {}; });
  const res = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };

  await recordNotificationInteraction({
    user: { uid: 'firebase-1' },
    params: { id: new mongoose.Types.ObjectId().toString() },
    body: { eventType: 'detail_closed', source: 'center', durationMs: 9999999 },
  }, res);

  assert.equal(interactionUpdate[1].$max.durationMs, 900000);
});