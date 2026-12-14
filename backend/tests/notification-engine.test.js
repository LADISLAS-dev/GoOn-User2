const test = require('node:test');
const assert = require('node:assert/strict');
const { createNotificationEngine } = require('../services/notificationEngine');

function makeEngine(pushResult) {
  const calls = [];
  const notifications = {
    async create(values) {
      calls.push({ operation: 'create', values });
      return { _id: 'notification-1', ...values };
    },
    async findByIdAndUpdate(id, update, options) {
      calls.push({ operation: 'update', id, update, options });
      return { _id: id, ...update.$set };
    },
  };
  const engine = createNotificationEngine({
    notifications,
    async sendPush(receiver, payload, options) {
      calls.push({ operation: 'push', receiver, payload, options });
      if (pushResult instanceof Error) throw pushResult;
      return pushResult;
    },
  });
  return { engine, calls };
}

test('engine persists before push and preserves business status and navigation data', async () => {
  const { engine, calls } = makeEngine({ successCount: 1 });
  const notification = await engine.notify({
    receiver: { _id: 'receiver-1' },
    notification: { senderId: 'sender-1', title: 'Ready', message: 'Order ready', type: 'order', status: 'ready' },
    data: { orderId: 'order-1', notificationId: 'untrusted' },
  });
  assert.deepEqual(calls.map((call) => call.operation), ['create', 'push', 'update']);
  assert.equal(calls[0].values.status, 'ready');
  assert.equal(calls[1].payload.data.notificationId, 'notification-1');
  assert.equal(calls[1].payload.data.orderId, 'order-1');
  assert.deepEqual(calls[2].update.$set, { deliveryState: 'sent', deliveryUncertain: false, errorMessage: null });
  assert.equal(notification.deliveryState, 'sent');
});

test('engine persists the resolved target and sends the same target in the push payload', async () => {
  const { engine, calls } = makeEngine({ successCount: 1 });
  await engine.notify({
    receiver: { _id: 'receiver-1' },
    notification: { companyId: 'business-1', title: 'New product', message: 'A lamp is available', type: 'product_created' },
    data: { businessId: 'business-1', productId: 'product-1' },
  });

  assert.equal(calls[0].values.targetType, 'PRODUCT');
  assert.equal(calls[0].values.targetId, 'product-1');
  assert.equal(calls[0].values.deepLink, 'goon://product/product-1?businessId=business-1');
  assert.equal(calls[1].payload.data.targetType, calls[0].values.targetType);
  assert.equal(calls[1].payload.data.targetId, calls[0].values.targetId);
  assert.equal(calls[1].payload.data.notificationId, 'notification-1');
});

test('engine removes unsupported notification image schemes', async () => {
  const { engine, calls } = makeEngine({ successCount: 1 });
  await engine.notify({
    receiver: { _id: 'receiver-1' },
    notification: { message: 'Hello', imageUrl: 'javascript:alert(1)' },
  });
  assert.equal(calls[0].values.imageUrl, '');
  assert.equal(calls[1].payload.data.imageUrl, undefined);
});

test('engine records digest, disabled, missing-token and push failure outcomes', async () => {
  for (const [result, expected] of [
    [{ queuedForDigest: true }, 'digest_queued'],
    [{ skipped: true, error: 'Notification disabled by user preferences' }, 'failed'],
    [{ error: 'No push tokens found for user' }, 'failed'],
    [new Error('Expo unavailable'), 'failed'],
  ]) {
    const { engine, calls } = makeEngine(result);
    await engine.notify({ receiver: { _id: 'receiver-1' }, notification: { message: 'Hello' } });
    const update = calls[2].update.$set;
    assert.equal(update.deliveryState, expected);
    if (expected === 'digest_queued') assert.ok(update.digestQueuedAt instanceof Date);
    else assert.ok(update.errorMessage);
  }
});

test('engine records an ambiguous Expo result without retrying', async () => {
  const { engine, calls } = makeEngine({ error: 'Request timeout', results: [{ status: 'fulfilled', value: { uncertain: true } }] });
  await engine.notify({ receiver: { _id: 'receiver-1' }, notification: { message: 'Hello' } });
  assert.equal(calls[2].update.$set.deliveryState, 'failed');
  assert.equal(calls[2].update.$set.deliveryUncertain, true);
  assert.equal(calls.filter((call) => call.operation === 'push').length, 1);
});

test('engine rejects a missing receiver without creating a notification', async () => {
  const { engine, calls } = makeEngine({ successCount: 1 });
  await assert.rejects(engine.notify({ notification: { message: 'Hello' } }), /receiver is required/);
  assert.equal(calls.length, 0);
});

test('engine preserves legacy delivery status and a separate push title', async () => {
  const { engine, calls } = makeEngine({ queuedForDigest: true });
  await engine.notify({
    receiver: { _id: 'receiver-1' },
    notification: { title: 'Sender', message: 'Booking', type: 'appointment', status: 'pending' },
    push: { title: 'New appointment' },
    legacyDeliveryStatus: true,
  });
  assert.equal(calls[1].payload.title, 'New appointment');
  assert.equal(calls[1].options.manageDigestState, false);
  assert.equal(calls[2].update.$set.status, 'pending');
  assert.equal(calls[2].update.$set.errorMessage, 'Queued for digest summary delivery');
});

test('engine does not send an already-created idempotent notification', async () => {
  let pushCount = 0;
  const duplicate = Object.assign(new Error('duplicate'), { code: 11000 });
  const engine = createNotificationEngine({
    notifications: {
      async create() { throw duplicate; },
      async findOne(query) {
        assert.deepEqual(query, { receiverId: 'receiver-1', idempotencyKey: 'event-1' });
        return { _id: 'existing' };
      },
    },
    async sendPush() { pushCount += 1; },
  });
  const result = await engine.notify({ receiver: { _id: 'receiver-1' }, notification: { message: 'Hello', idempotencyKey: 'event-1' } });
  assert.equal(result._id, 'existing');
  assert.equal(pushCount, 0);
});

test('engine honors the existing Expo preference check', async () => {
  let update;
  const engine = createNotificationEngine({
    notifications: {
      async create(values) { return { _id: 'notification-1', ...values }; },
      async findByIdAndUpdate(id, values) { update = values.$set; return { _id: id, ...update }; },
    },
  });
  await engine.notify({
    receiver: { _id: 'receiver-1', notificationPreferences: { masterEnabled: false } },
    notification: { message: 'Hello', type: 'order' },
  });
  assert.equal(update.deliveryState, 'failed');
  assert.match(update.errorMessage, /disabled by user preferences/);
});

test('engine honors notification preferences on a Mongoose user document', async () => {
  const User = require('../models/User');
  const receiver = new User({
    name: 'Test', email: 'test@example.invalid', firebaseUid: 'firebase-test',
    notificationPreferences: { masterEnabled: false },
  });
  let update;
  const engine = createNotificationEngine({
    notifications: {
      async create(values) { return { _id: 'notification-1', ...values }; },
      async findByIdAndUpdate(id, values) { update = values.$set; return { _id: id, ...update }; },
    },
  });
  await engine.notify({ receiver, notification: { message: 'Hello', type: 'order' } });
  assert.equal(update.deliveryState, 'failed');
  assert.match(update.errorMessage, /disabled by user preferences/);
});

test('order status notifications pass their existing data to the engine', async (context) => {
  const User = require('../models/User');
  const { notificationEngine } = require('../services/notificationEngine');
  const { notifyOrderStatusChange } = require('../services/orderNotificationService');
  context.mock.method(User, 'findById', async () => ({ _id: 'customer-1', language: 'en' }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);

  const result = await notifyOrderStatusChange({
    order: { _id: 'order-1', companyId: 'company-1', createdBy: 'customer-1', channel: 'retail_app', status: 'ready', orderNumber: 'SO-1', fulfillmentType: 'delivery' },
    companyName: 'Shop',
    actorId: 'owner-1',
  });
  assert.equal(notify.mock.callCount(), 1);
  assert.equal(result.notification.status, 'ready');
  assert.equal(result.notification.idempotencyKey, 'order:order-1:status:ready');
  assert.equal(result.notification.senderId, 'owner-1');
  assert.equal(result.data.orderId, 'order-1');
  assert.equal(result.data.companyId, 'company-1');
  assert.match(result.notification.message, /out for delivery/);
});

test('merchant order notifications alert the business owner', async (context) => {
  const User = require('../models/User');
  const { notificationEngine } = require('../services/notificationEngine');
  const { notifyMerchantNewOrder } = require('../services/orderNotificationService');
  context.mock.method(User, 'findById', async (id) => ({ _id: id, language: 'en' }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);

  const result = await notifyMerchantNewOrder({
    order: { _id: 'order-1', companyId: 'company-1', orderNumber: 'SO-1', totalMinor: 8019, currency: 'USD', status: 'received' },
    company: { ownerId: 'owner-1' },
    actorId: 'customer-1',
  });

  assert.equal(notify.mock.callCount(), 1);
  assert.equal(result.notification.type, 'order');
  assert.equal(result.notification.title, 'New order');
  assert.equal(result.notification.idempotencyKey, 'order:order-1:merchant:created');
  assert.equal(result.data.targetType, 'ORDER');
  assert.equal(result.data.orderId, 'order-1');
  assert.equal(result.data.companyId, 'company-1');
  assert.match(result.notification.message, /SO-1/);
  assert.match(result.notification.message, /\$80\.19/);
});

test('merchant order notifications skip the owner who created the order', async (context) => {
  const User = require('../models/User');
  const { notificationEngine } = require('../services/notificationEngine');
  const { notifyMerchantNewOrder } = require('../services/orderNotificationService');
  const findById = context.mock.method(User, 'findById', async (id) => ({ _id: id, language: 'fr' }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);

  const result = await notifyMerchantNewOrder({
    order: { _id: 'order-2', companyId: 'company-1', orderNumber: 'SO-2', totalMinor: 500, currency: 'USD' },
    company: { ownerId: 'owner-1' },
    actorId: 'owner-1',
  });

  assert.equal(result, null);
  assert.equal(notify.mock.callCount(), 0);
  assert.equal(findById.mock.callCount(), 0);
});