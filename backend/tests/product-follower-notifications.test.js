const test = require('node:test');
const assert = require('node:assert/strict');
const { buildProductCreatedCopy, createProductFollowerNotificationService } = require('../services/productFollowerNotificationService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.sort = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('PRODUCT_CREATED notifies active followers with general preferences only', async () => {
  const followerRows = [
    { _id: 'follow-1', userId: 'user-1' },
    { _id: 'follow-2', userId: 'user-2' },
    { _id: 'follow-3', userId: 'user-3' },
    { _id: 'follow-4', userId: 'user-4' },
  ];
  const users = [
    { _id: 'user-1', firebaseUid: 'active', language: 'fr', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'user-2', firebaseUid: 'deleted', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'user-3', firebaseUid: 'disabled', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'user-4', firebaseUid: 'general-off', notificationPreferences: { masterEnabled: true, allowGeneral: false } },
  ];
  const notifications = [];
  const service = createProductFollowerNotificationService({
    products: { findOne: () => query({ _id: 'product-1', companyId: 'company-1', name: 'T-shirt', status: 'active', isAvailable: true, stockOnHand: 3 }) },
    companies: { findById: () => query({ _id: 'company-1', name: 'Atelier Awa', categoryId: '15', setupStatus: 'ready' }) },
    followers: {
      find(filter) {
        if (filter.notificationsEnabled === false) return query([]);
        return query(filter._id ? [] : followerRows);
      },
    },
    signals: { find: () => query([]) },
    categorySignals: { find: () => query([]) },
    employees: { find: () => query([]) },
    users: { find: () => query(users) },
    notificationRecords: { countDocuments: async () => 0 },
    deletedAccounts: { find: () => query([{ firebaseUid: 'deleted' }]) },
    firebaseAuth: {
      async getUsers() {
        return { users: [{ uid: 'active' }, { uid: 'disabled', disabled: true }, { uid: 'general-off' }] };
      },
    },
    notifications: { async notify(request) { notifications.push(request); return { deliveryState: 'sent' }; } },
    followerBatchSize: 10,
    sendConcurrency: 2,
  });

  const result = await service.processProductCreatedEvent({ businessId: 'company-1', metadata: { productId: 'product-1' } });
  assert.deepEqual(result, { notified: 1 });
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].receiver.firebaseUid, 'active');
  assert.equal(notifications[0].notification.type, 'product_created');
  assert.equal(notifications[0].notification.senderType, 'system');
  assert.equal(notifications[0].notification.senderName, 'Atelier Awa');
  assert.equal(notifications[0].notification.idempotencyKey, 'product:product-1:created:user-1');
  assert.equal(notifications[0].data.productId, 'product-1');
  assert.match(notifications[0].notification.message, /T-shirt/);
});

test('PRODUCT_CREATED respects the daily per-business notification cap', async () => {
  let notifyCount = 0;
  const service = createProductFollowerNotificationService({
    products: { findOne: () => query({ _id: 'product-1', companyId: 'company-1', name: 'T-shirt', status: 'active', isAvailable: true, stockOnHand: 3 }) },
    companies: { findById: () => query({ _id: 'company-1', name: 'Atelier Awa', categoryId: '15', setupStatus: 'ready' }) },
    followers: { find: (filter) => query(filter.notificationsEnabled === false || filter._id ? [] : [{ _id: 'follow-1', userId: 'user-1' }]) },
    signals: { find: () => query([]) },
    categorySignals: { find: () => query([]) },
    employees: { find: () => query([]) },
    users: { find: () => query([{ _id: 'user-1', firebaseUid: 'active', notificationPreferences: { masterEnabled: true, allowGeneral: true } }]) },
    deletedAccounts: { find: () => query([]) },
    firebaseAuth: { getUsers: async () => ({ users: [{ uid: 'active' }] }) },
    notificationRecords: { countDocuments: async () => 2 },
    notifications: { notify: async () => { notifyCount += 1; } },
  });

  const result = await service.processProductCreatedEvent({ businessId: 'company-1', metadata: { productId: 'product-1' } });
  assert.deepEqual(result, { notified: 0 });
  assert.equal(notifyCount, 0);
});

test('PRODUCT_CREATED is ignored if the product is no longer available', async () => {
  let notifyCount = 0;
  const service = createProductFollowerNotificationService({
    products: { findOne: () => query({ _id: 'product-1', status: 'active', isAvailable: false, stockOnHand: 0 }) },
    companies: { findById: () => query({ _id: 'company-1', name: 'Atelier', categoryId: '15', setupStatus: 'ready' }) },
    notifications: { async notify() { notifyCount += 1; } },
  });
  const result = await service.processProductCreatedEvent({ businessId: 'company-1', metadata: { productId: 'product-1' } });
  assert.equal(result.skipped, 'product_not_publicly_available');
  assert.equal(notifyCount, 0);
});

test('multiple products from one campaign produce one concise summary notification', async () => {
  const sent = [];
  const user = { _id: 'user-1', firebaseUid: 'active', language: 'fr', notificationPreferences: { masterEnabled: true, allowGeneral: true } };
  const service = createProductFollowerNotificationService({
    products: {
      find: () => query([
        { _id: 'product-1', name: 'Pizza Truffe', status: 'active', isAvailable: true, stockOnHand: 5 },
        { _id: 'product-2', name: 'Pizza Royale', status: 'active', isAvailable: true, stockOnHand: 4 },
      ]),
    },
    companies: { findById: () => query({ _id: 'company-1', name: 'Chez Mario', categoryId: '2', setupStatus: 'ready' }) },
    followers: { find: (filter) => query(filter.notificationsEnabled === false || filter._id ? [] : [{ _id: 'follow-1', userId: user._id }]) },
    signals: { find: () => query([]) },
    categorySignals: { find: () => query([]) },
    employees: { find: () => query([]) },
    users: { find: () => query([user]) },
    deletedAccounts: { find: () => query([]) },
    firebaseAuth: { getUsers: async () => ({ users: [{ uid: 'active' }] }) },
    notificationRecords: { countDocuments: async () => 0 },
    notifications: { notify: async (request) => sent.push(request) },
  });

  const result = await service.processProductCreatedEvent({
    eventId: 'product-created:company-1:window-1',
    businessId: 'company-1',
    metadata: { productIds: ['product-1', 'product-2'] },
  });
  assert.deepEqual(result, { notified: 1, productCount: 2 });
  assert.equal(sent.length, 1);
  assert.match(sent[0].notification.message, /2 nouveaux produits/);
  assert.match(sent[0].notification.message, /Pizza Truffe, Pizza Royale/);
  assert.deepEqual(sent[0].data.productIds, ['product-1', 'product-2']);
});

test('PRODUCT_CREATED also notifies recent visitors who do not follow the business', async () => {
  const notifications = [];
  const service = createProductFollowerNotificationService({
    products: { findOne: () => query({ _id: 'product-1', companyId: 'company-1', name: 'Lamp', status: 'active', isAvailable: true, stockOnHand: 3 }) },
    companies: { findById: () => query({ _id: 'company-1', name: 'Atelier Awa', categoryId: '15', setupStatus: 'ready' }) },
    followers: { find: () => query([]) },
    signals: { find: () => query([{ userId: 'visitor-user', signalType: 'visit', delta: 5 }]) },
    categorySignals: { find: () => query([]) },
    employees: { find: () => query([]) },
    users: { find: () => query([{ _id: 'visitor-user', firebaseUid: 'visitor', language: 'en', notificationPreferences: { masterEnabled: true, allowGeneral: true } }]) },
    deletedAccounts: { find: () => query([]) },
    firebaseAuth: { getUsers: async () => ({ users: [{ uid: 'visitor' }] }) },
    notificationRecords: { countDocuments: async () => 0 },
    notifications: { notify: async (request) => notifications.push(request) },
  });

  const result = await service.processProductCreatedEvent({ businessId: 'company-1', metadata: { productId: 'product-1' } });
  assert.deepEqual(result, { notified: 1 });
  assert.equal(notifications[0].receiver._id, 'visitor-user');
});
