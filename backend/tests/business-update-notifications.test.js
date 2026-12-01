const test = require('node:test');
const assert = require('node:assert/strict');
const { buildBusinessUpdateCopy, createBusinessUpdateNotificationService } = require('../services/businessUpdateNotificationService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('business update notification copy covers address, service, and promotion events', () => {
  assert.match(buildBusinessUpdateCopy({ eventType: 'BUSINESS_LOCATION_CHANGED' }, 'fr', 'Atelier Awa').message, /adresse/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'BUSINESS_HOURS_CHANGED' }, 'fr', 'Atelier Awa').message, /horaires/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'BUSINESS_EVENT_CREATED', metadata: { title: 'Open market' } }, 'en', 'Atelier Awa').message, /Open market/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'BUSINESS_EVENT_CANCELLED', metadata: { title: 'Open market' } }, 'en', 'Atelier Awa').message, /no longer take place/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'REVIEW_RESPONDED' }, 'en', 'Atelier Awa').message, /replied to your review/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'SERVICE_CREATED', metadata: { name: 'Coupe' } }, 'fr', 'Atelier Awa').message, /Coupe/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'PROMOTION_CREATED', metadata: { title: 'Weekend', discountPercent: 20 } }, 'en', 'Atelier Awa').message, /20% off/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'BUSINESS_MEDIA_UPDATED' }, 'en', 'Atelier Awa').message, /photos/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'DELIVERY_ENABLED' }, 'en', 'Atelier Awa').message, /delivery/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'PRODUCT_RESTOCKED', metadata: { productName: 'Lamp' } }, 'en', 'Atelier Awa').message, /Lamp/);
  assert.match(buildBusinessUpdateCopy({ eventType: 'PROMOTION_CREATED', metadata: { title: 'Weekend' } }, 'en', 'Atelier Awa', 'loyal_customer').message, /loyal customers/);
  assert.equal(buildBusinessUpdateCopy({ eventType: 'PRODUCT_CREATED' }, 'en', 'Atelier Awa'), null);
});

test('promotions reach active followers and recent visitors despite prior daily notifications', async () => {
  const company = {
    _id: 'company-1',
    ownerId: 'owner-user',
    name: 'Atelier Awa',
    setupStatus: 'ready',
  };
  const userRows = [
    { _id: 'follower-user', firebaseUid: 'follower', language: 'fr', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'visitor-user', firebaseUid: 'visitor', language: 'en', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'customer-user', firebaseUid: 'customer', language: 'en', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'muted-user', firebaseUid: 'muted', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'owner-user', firebaseUid: 'owner', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'employee-user', firebaseUid: 'employee', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'disabled-user', firebaseUid: 'disabled', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { _id: 'general-off-user', firebaseUid: 'general-off', notificationPreferences: { masterEnabled: true, allowGeneral: false } },
  ];
  const notifications = [];
  let visitFilter;
  const service = createBusinessUpdateNotificationService({
    companies: { findById: () => query(company) },
    followers: {
      find(filter) {
        return query(filter.notificationsEnabled === false
          ? [{ userId: 'muted-user' }]
          : [{ userId: 'follower-user' }, { userId: 'muted-user' }, { userId: 'owner-user' }]);
      },
    },
    signals: {
      find(filter) {
        visitFilter = filter;
        return query([
          { userId: 'visitor-user' },
          { userId: 'customer-user', signalType: 'order', delta: 20 },
          { userId: 'muted-user' },
          { userId: 'employee-user' },
          { userId: 'disabled-user' },
          { userId: 'general-off-user' },
        ]);
      },
    },
    categorySignals: { find: () => query([]) },
    employees: { find: () => query([{ userId: 'employee-user' }]) },
    users: {
      find(filter) {
        const ids = new Set(filter._id.$in);
        return query(userRows.filter((user) => ids.has(user._id)));
      },
    },
    notificationRecords: { countDocuments: async () => 11 },
    deletedAccounts: { find: () => query([]) },
    firebaseAuth: {
      async getUsers() {
        return { users: userRows.filter((user) => user.firebaseUid !== 'disabled').map((user) => ({ uid: user.firebaseUid })) };
      },
    },
    notifications: { async notify(request) { notifications.push(request); } },
    now: () => new Date('2026-11-22T12:00:00.000Z'),
  });

  const result = await service.processBusinessUpdateEvent({
    eventId: 'promotion:offer-1:created',
    eventType: 'PROMOTION_CREATED',
    businessId: 'company-1',
    metadata: { title: 'Weekend offer', discountPercent: 20 },
  });

  assert.deepEqual(result, { notified: 3 });
  assert.deepEqual(notifications.map((request) => request.receiver._id).sort(), ['customer-user', 'follower-user', 'visitor-user']);
  assert.equal(notifications[0].notification.type, 'business_update');
  assert.equal(notifications[0].notification.idempotencyKey, 'business-update:promotion:offer-1:created:follower-user');
  assert.equal(notifications[0].data.eventType, 'PROMOTION_CREATED');
  assert.deepEqual(visitFilter.signalType.$in, ['visit', 'service_view', 'order', 'appointment', 'product_favorite']);
  assert.equal(visitFilter.occurredAt.$gte.toISOString(), '2026-08-24T12:00:00.000Z');
  assert.match(notifications.find((request) => request.receiver._id === 'customer-user').notification.title, /offer for you/);
});

test('business update notifications skip a business that is no longer public', async () => {
  let targetQueryCount = 0;
  const service = createBusinessUpdateNotificationService({
    companies: { findById: () => query({ _id: 'company-1', isDraft: true, setupStatus: 'draft' }) },
    followers: { find: () => { targetQueryCount += 1; return query([]); } },
    signals: { find: () => query([]) },
    categorySignals: { find: () => query([]) },
    employees: { find: () => query([]) },
  });

  const result = await service.processBusinessUpdateEvent({
    eventId: 'location:one',
    eventType: 'BUSINESS_LOCATION_CHANGED',
    businessId: 'company-1',
  });
  assert.deepEqual(result, { skipped: 'business_not_public', notified: 0 });
  assert.equal(targetQueryCount, 0);
});

test('PRODUCT_RESTOCKED notifies interested users only while the public product is in stock', async () => {
  const sent = [];
  const user = { _id: 'visitor-user', firebaseUid: 'visitor', language: 'en', notificationPreferences: { masterEnabled: true, allowGeneral: true } };
  const service = createBusinessUpdateNotificationService({
    companies: { findById: () => query({ _id: 'company-1', ownerId: 'owner-user', name: 'Atelier Awa', categoryId: '15', categoryIds: ['15'], setupStatus: 'ready' }) },
    products: {
      findOne(filter) {
        assert.deepEqual(filter.stockOnHand, { $gt: 0 });
        return query({ name: 'Lamp', stockOnHand: 3 });
      },
    },
    followers: { find: (filter) => query(filter.notificationsEnabled === false ? [] : [{ userId: user._id }]) },
    signals: { find: () => query([]) },
    categorySignals: { find: () => query([]) },
    employees: { find: () => query([]) },
    users: { find: () => query([user]) },
    notificationRecords: { countDocuments: async () => 0 },
    deletedAccounts: { find: () => query([]) },
    firebaseAuth: { getUsers: async () => ({ users: [{ uid: 'visitor' }] }) },
    notifications: { notify: async (request) => sent.push(request) },
  });

  const result = await service.processBusinessUpdateEvent({
    eventId: 'product:product-1:restocked:movement-1',
    eventType: 'PRODUCT_RESTOCKED',
    businessId: 'company-1',
    metadata: { productId: 'product-1' },
  });
  assert.deepEqual(result, { notified: 1 });
  assert.match(sent[0].notification.message, /Lamp/);
});

test('business update notifications stop after two updates for one business in a UTC day', async () => {
  let notifyCount = 0;
  const user = { _id: 'visitor-user', firebaseUid: 'visitor', notificationPreferences: { masterEnabled: true, allowGeneral: true } };
  const service = createBusinessUpdateNotificationService({
    companies: { findById: () => query({ _id: 'company-1', ownerId: 'owner-user', name: 'Atelier Awa', setupStatus: 'ready' }) },
    followers: { find: (filter) => query(filter.notificationsEnabled === false ? [] : [{ userId: user._id }]) },
    signals: { find: () => query([]) },
    categorySignals: { find: () => query([]) },
    employees: { find: () => query([]) },
    users: { find: () => query([user]) },
    notificationRecords: { countDocuments: async () => 2 },
    deletedAccounts: { find: () => query([]) },
    firebaseAuth: { getUsers: async () => ({ users: [{ uid: 'visitor' }] }) },
    notifications: { notify: async () => { notifyCount += 1; } },
  });

  const result = await service.processBusinessUpdateEvent({
    eventId: 'address:two', eventType: 'BUSINESS_LOCATION_CHANGED', businessId: 'company-1',
  });
  assert.deepEqual(result, { notified: 0 });
  assert.equal(notifyCount, 0);
});

test('REVIEW_RESPONDED notifies only the review author and keeps reply text out of event data', async () => {
  const sent = [];
  const reviewer = { _id: 'reviewer-1', firebaseUid: 'reviewer', language: 'en', notificationPreferences: { masterEnabled: true, allowGeneral: true } };
  const service = createBusinessUpdateNotificationService({
    companies: { findById: () => query({ _id: 'company-1', ownerId: 'owner-user', name: 'Atelier Awa', setupStatus: 'ready' }) },
    followers: { find: () => query([]) },
    signals: { find: () => query([]) },
    employees: { find: () => query([]) },
    users: { find: (filter) => query(filter._id.$in.includes(reviewer._id) ? [reviewer] : []) },
    notificationRecords: { countDocuments: async () => 0 },
    deletedAccounts: { find: () => query([]) },
    firebaseAuth: { getUsers: async () => ({ users: [{ uid: 'reviewer' }] }) },
    notifications: { notify: async (request) => sent.push(request) },
  });

  const result = await service.processBusinessUpdateEvent({
    eventId: 'review:review-1:response:abc',
    eventType: 'REVIEW_RESPONDED',
    businessId: 'company-1',
    metadata: { reviewId: 'review-1', reviewerId: reviewer._id, response: 'private reply text' },
  });
  assert.deepEqual(result, { notified: 1 });
  assert.equal(sent[0].receiver._id, reviewer._id);
  assert.equal(sent[0].data.eventType, 'REVIEW_RESPONDED');
  assert.equal(Object.hasOwn(sent[0].data, 'response'), false);
});

test('public event notifications have their own daily cap separate from regular business updates', async () => {
  const user = { _id: 'follower-1', firebaseUid: 'follower', language: 'en', notificationPreferences: { masterEnabled: true, allowGeneral: true, allowBusinessEvents: true } };
  const notifications = [];
  const service = createBusinessUpdateNotificationService({
    companies: { findById: () => query({ _id: 'company-1', ownerId: 'owner-1', name: 'Cafe Awa', categoryId: '15', setupStatus: 'ready' }) },
    followers: { find: (filter) => query(filter.notificationsEnabled === false ? [] : [{ userId: user._id }]) },
    signals: { find: () => query([]) },
    categorySignals: { find: () => query([]) },
    employees: { find: () => query([]) },
    users: { find: () => query([user]) },
    notificationRecords: { countDocuments: async (filter) => {
      assert.deepEqual(filter['metadata.eventType'].$in, ['BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED']);
      return 0;
    } },
    deletedAccounts: { find: () => query([]) },
    firebaseAuth: { getUsers: async () => ({ users: [{ uid: 'follower' }] }) },
    notifications: { notify: async (request) => { notifications.push(request); return { deliveryState: 'sent' }; } },
  });

  const result = await service.processBusinessUpdateEvent({
    eventId: 'public-event:created:one',
    eventType: 'BUSINESS_EVENT_CREATED',
    businessId: 'company-1',
    metadata: { publicEventId: 'event-1', title: 'Board games meetup' },
  });
  assert.deepEqual(result, { notified: 1 });
  assert.equal(notifications.length, 1);
});

test('promotion notifications include recent category searchers', async () => {
  const searcher = { _id: 'searcher-1', firebaseUid: 'searcher', language: 'en', notificationPreferences: { masterEnabled: true, allowGeneral: true, allowPromotions: true } };
  const sent = [];
  const service = createBusinessUpdateNotificationService({
    companies: { findById: () => query({ _id: 'company-1', ownerId: 'owner-1', name: 'Atelier Awa', categoryId: '15', setupStatus: 'ready' }) },
    followers: { find: () => query([]) },
    signals: { find: () => query([]) },
    categorySignals: { find: (filter) => {
      assert.deepEqual(filter.categoryId.$in, ['15']);
      return query([{ userId: searcher._id, categoryId: '15', delta: 5 }]);
    } },
    employees: { find: () => query([]) },
    users: { find: () => query([searcher]) },
    notificationRecords: { countDocuments: async () => 0 },
    deletedAccounts: { find: () => query([]) },
    firebaseAuth: { getUsers: async () => ({ users: [{ uid: 'searcher' }] }) },
    notifications: { notify: async (request) => sent.push(request) },
  });

  const result = await service.processBusinessUpdateEvent({
    eventId: 'promotion:offer:created',
    eventType: 'PROMOTION_CREATED',
    businessId: 'company-1',
    metadata: { promotionId: '507f1f77bcf86cd799439099', title: 'Weekend deal', discountPercent: 15 },
  });
  assert.deepEqual(result, { notified: 1 });
  assert.equal(sent[0].receiver._id, searcher._id);
  assert.equal(sent[0].data.promotionId, '507f1f77bcf86cd799439099');
});