const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const BusinessEvent = require('../models/BusinessEvent');
const rbacService = require('../services/rbacService');
const { buildBusinessTimelineEntry } = require('../services/businessTimelineService');

test('timeline produces safe summaries instead of returning raw event metadata', () => {
  const entry = buildBusinessTimelineEntry({
    _id: 'event-doc-1', eventId: 'message-event-1', eventType: 'MESSAGE_RECEIVED',
    occurredAt: new Date('2026-01-01T10:00:00Z'), userId: { name: 'Customer' },
    metadata: { messageId: 'message-1', recipientUserId: 'owner-1', text: 'private text', attachmentUrl: '/private/file' },
  });
  assert.equal(entry.eventType, 'MESSAGE_RECEIVED');
  assert.equal(entry.actorName, 'Customer');
  assert.deepEqual(entry.details, {});
  assert.equal(entry.metadata, undefined);
  assert.equal(entry.entityId, undefined);
});

test('timeline keeps a small set of useful order and catalog fields', () => {
  const entry = buildBusinessTimelineEntry({
    eventId: 'order-event-1', eventType: 'ORDER_CREATED', userId: null,
    metadata: { orderNumber: 'SO-1', channel: 'retail_app', totalMinor: 123456, customerName: 'Private customer' },
  });
  assert.deepEqual(entry.details, { orderNumber: 'SO-1', channel: 'retail_app' });
  assert.equal(entry.details.totalMinor, undefined);
  assert.equal(entry.details.customerName, undefined);
});

test('timeline summarizes media, delivery, and restock events without raw metadata', () => {
  const media = buildBusinessTimelineEntry({
    eventId: 'media-event-1', eventType: 'BUSINESS_MEDIA_UPDATED',
    metadata: { carouselCount: 2, galleryCount: 3, imageUrls: ['/private/path'] },
  });
  const delivery = buildBusinessTimelineEntry({
    eventId: 'delivery-event-1', eventType: 'DELIVERY_ENABLED', metadata: { deliveryZoneCount: 4 },
  });
  const hours = buildBusinessTimelineEntry({
    eventId: 'hours-event-1', eventType: 'BUSINESS_HOURS_CHANGED', metadata: { openingHours: 'Mon-Sat 09:00-18:00' },
  });
  const reply = buildBusinessTimelineEntry({
    eventId: 'reply-event-1', eventType: 'REVIEW_RESPONDED', metadata: { reviewerId: 'private-user', response: 'private reply' },
  });
  const restock = buildBusinessTimelineEntry({
    eventId: 'restock-event-1', eventType: 'PRODUCT_RESTOCKED', metadata: { productName: 'Lamp', stockOnHand: 5 },
  });

  assert.deepEqual(media.details, { photoCount: 5 });
  assert.deepEqual(delivery.details, { deliveryZoneCount: 4 });
  assert.deepEqual(hours.details, { openingHours: 'Mon-Sat 09:00-18:00' });
  assert.deepEqual(reply.details, { replyAdded: true });
  assert.deepEqual(restock.details, { name: 'Lamp' });
  assert.equal(media.metadata, undefined);
});

test('timeline summarizes public business events without event description metadata', () => {
  const entry = buildBusinessTimelineEntry({
    eventId: 'public-event-1',
    eventType: 'BUSINESS_EVENT_CREATED',
    metadata: { title: 'Open market', startsAt: '2026-12-01T10:00:00.000Z', description: 'private metadata' },
  });
  assert.deepEqual(entry.details, { title: 'Open market', startsAt: '2026-12-01T10:00:00.000Z' });
});

test('timeline records public event cancellation without description data', () => {
  const entry = buildBusinessTimelineEntry({
    eventId: 'public-event-cancelled',
    eventType: 'BUSINESS_EVENT_CANCELLED',
    metadata: { title: 'Open market', description: 'private event details' },
  });
  assert.deepEqual(entry.details, { title: 'Open market' });
});

test('private timeline route enforces audit permission and returns only safe summaries', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  let permission;
  const chain = {
    select() { return chain; },
    populate() { return chain; },
    sort() { return chain; },
    skip() { return chain; },
    limit() { return chain; },
    async lean() {
      return [{
        _id: new mongoose.Types.ObjectId(), eventId: 'message-event-2', eventType: 'MESSAGE_RECEIVED',
        occurredAt: new Date(), userId: { name: 'Customer' },
        metadata: { messageId: 'm1', recipientUserId: 'owner', text: 'secret body' },
      }];
    },
  };
  context.mock.method(rbacService, 'resolveCompanyAccess', async (input) => {
    permission = input.permission;
    return { company: { _id: companyId } };
  });
  context.mock.method(BusinessEvent, 'find', () => chain);
  context.mock.method(BusinessEvent, 'countDocuments', async () => 1);
  const router = require('../routes/businessActivityRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/companies/:companyId/timeline' && layer.route.methods.get).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'staff' }, params: { companyId: String(companyId) }, query: {} }, response);

  assert.equal(response.statusCode, undefined);
  assert.equal(permission, 'audit:read');
  assert.equal(response.body.data[0].actorName, 'Customer');
  assert.deepEqual(response.body.data[0].details, {});
  assert.equal(response.body.data[0].metadata, undefined);
});
