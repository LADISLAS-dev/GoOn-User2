const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const BusinessActivityFeedEntry = require('../models/BusinessActivityFeedEntry');
const Company = require('../models/company');
const { createBusinessActivityFeedService } = require('../services/businessActivityFeedService');
const feedRouter = require('../routes/businessActivityRoutes');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.sort = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

test('public feed snapshots only currently public business activity', async () => {
  const entryWrites = [];
  const companyId = '507f1f77bcf86cd799439011';
  const company = { _id: companyId, name: 'Atelier Awa', categoryId: '15', setupStatus: 'ready' };
  const service = createBusinessActivityFeedService({
    companies: { findById: () => query(company) },
    products: { findOne: () => query(null) },
    entries: { create: async (entry) => { entryWrites.push(entry); return entry; } },
  });
  const entry = await service.consume({
    _id: 'event-object-1', eventId: 'event-product-1', eventType: 'PRODUCT_CREATED',
    businessId: companyId, occurredAt: new Date(),
    metadata: { productId: '507f1f77bcf86cd799439012' },
  });
  assert.equal(entry, null);
  assert.equal(entryWrites.length, 0);
});

test('product feed entries are emitted only while product and catalog remain available', async () => {
  const entryWrites = [];
  const companyId = '507f1f77bcf86cd799439011';
  const productId = '507f1f77bcf86cd799439012';
  const company = { _id: companyId, name: 'Atelier Awa', categoryId: '15', setupStatus: 'ready' };
  const service = createBusinessActivityFeedService({
    companies: { findById: () => query(company) },
    products: { findOne: () => query({
      _id: productId, companyId, name: 'T-shirt', category: 'Clothing',
      imageUrl: 'https://cdn.example.com/shirt.jpg', status: 'active', isAvailable: true, stockOnHand: 3,
      priceMinor: 12500, currency: 'XOF',
    }) },
    entries: { create: async (entry) => { entryWrites.push(entry); return entry; } },
  });
  const entry = await service.consume({
    eventId: 'event-product-2', eventType: 'PRODUCT_CREATED', businessId: companyId,
    occurredAt: new Date(), metadata: { productId },
  });
  assert.equal(entry.eventType, 'PRODUCT_CREATED');
  assert.equal(entry.snapshot.name, 'T-shirt');
  assert.equal(entry.snapshot.imageUrl, 'https://cdn.example.com/shirt.jpg');
  assert.equal(entryWrites.length, 1);
});

test('photo, delivery, and restock events create bounded public feed snapshots', async () => {
  const entryWrites = [];
  const companyId = '507f1f77bcf86cd799439011';
  const productId = '507f1f77bcf86cd799439012';
  const service = createBusinessActivityFeedService({
    companies: { findById: () => query({ _id: companyId, name: 'Atelier Awa', categoryId: '15', setupStatus: 'ready' }) },
    products: { findOne: () => query({
      _id: productId, companyId, name: 'Lamp', category: 'Lighting',
      status: 'active', isAvailable: true, stockOnHand: 3,
    }) },
    entries: { create: async (entry) => { entryWrites.push(entry); return entry; } },
  });

  const photos = await service.consume({ eventId: 'media-1', eventType: 'BUSINESS_MEDIA_UPDATED', businessId: companyId, metadata: { carouselCount: 2, galleryCount: 3 } });
  const hours = await service.consume({ eventId: 'hours-1', eventType: 'BUSINESS_HOURS_CHANGED', businessId: companyId, metadata: { openingHours: 'Mon-Sat 09:00-18:00' } });
  const reviewReply = await service.consume({ eventId: 'reply-1', eventType: 'REVIEW_RESPONDED', businessId: companyId, metadata: { reviewerId: 'private-user', response: 'private reply' } });
  const delivery = await service.consume({ eventId: 'delivery-1', eventType: 'DELIVERY_ENABLED', businessId: companyId, metadata: { deliveryZoneCount: 4 } });
  const restock = await service.consume({ eventId: 'restock-1', eventType: 'PRODUCT_RESTOCKED', businessId: companyId, metadata: { productId } });

  assert.deepEqual(photos.snapshot, { carouselCount: 2, galleryCount: 3 });
  assert.deepEqual(hours.snapshot, { openingHours: 'Mon-Sat 09:00-18:00' });
  assert.deepEqual(reviewReply.snapshot, { replyAdded: true });
  assert.deepEqual(delivery.snapshot, { deliveryZoneCount: 4 });
  assert.equal(restock.snapshot.name, 'Lamp');
  assert.equal(restock.snapshot.restocked, true);
  assert.deepEqual(entryWrites.map((entry) => entry.eventType), ['BUSINESS_MEDIA_UPDATED', 'BUSINESS_HOURS_CHANGED', 'REVIEW_RESPONDED', 'DELIVERY_ENABLED', 'PRODUCT_RESTOCKED']);
});

test('public event feed entries expose only safe event summary fields', async () => {
  const entryWrites = [];
  const eventId = '507f1f77bcf86cd799439012';
  const service = createBusinessActivityFeedService({
    companies: { findById: () => query({ _id: '507f1f77bcf86cd799439011', name: 'Atelier Awa', setupStatus: 'ready' }) },
    publicEvents: { findOne: () => query({
      _id: eventId,
      companyId: '507f1f77bcf86cd799439011',
      title: 'Open market',
      description: 'Public event description',
      venue: 'Main plaza',
      startsAt: new Date('2026-12-01T10:00:00Z'),
      endsAt: new Date('2026-12-01T14:00:00Z'),
      status: 'published',
      createdAt: new Date('2026-11-22T12:00:00Z'),
    }) },
    entries: { create: async (entry) => { entryWrites.push(entry); return entry; } },
    now: () => new Date('2026-11-22T12:00:00Z'),
  });

  const entry = await service.consume({
    eventId: 'public-event:one:created',
    eventType: 'BUSINESS_EVENT_CREATED',
    businessId: '507f1f77bcf86cd799439011',
    metadata: { publicEventId: eventId },
  });
  assert.deepEqual(entry.snapshot, {
    title: 'Open market',
    startsAt: new Date('2026-12-01T10:00:00Z'),
    endsAt: new Date('2026-12-01T14:00:00Z'),
    venue: 'Main plaza',
  });
  assert.equal(entry.snapshot.description, undefined);
  assert.equal(entryWrites.length, 1);
});

test('active promotions from service businesses appear in the public feed when enabled', async () => {
  const entryWrites = [];
  const companyId = '507f1f77bcf86cd799439011';
  const promotionId = '507f1f77bcf86cd799439012';
  const startsAt = new Date('2026-11-22T12:00:00Z');
  const expiresAt = new Date('2026-12-01T12:00:00Z');
  const service = createBusinessActivityFeedService({
    companies: { findById: () => query({
      _id: companyId,
      name: 'Cleaning service',
      categoryId: '34',
      setupStatus: 'ready',
      enabledModules: [{ key: 'promotions', enabled: true }],
    }) },
    promotions: { findOne: () => query({
      _id: promotionId,
      companyId,
      title: 'Spring cleaning',
      discountPercent: 20,
      currency: 'XOF',
      status: 'active',
      startsAt,
      expiresAt,
    }) },
    entries: { create: async (entry) => { entryWrites.push(entry); return entry; } },
  });

  const entry = await service.consume({
    eventId: 'promotion:service:created',
    eventType: 'PROMOTION_CREATED',
    businessId: companyId,
    occurredAt: startsAt,
    metadata: { promotionId },
  });

  assert.equal(entry.eventType, 'PROMOTION_CREATED');
  assert.deepEqual(entry.snapshot, { title: 'Spring cleaning', discountPercent: 20, currency: 'XOF' });
  assert.equal(entry.visibleFrom.toISOString(), startsAt.toISOString());
  assert.equal(entry.expiresAt.toISOString(), expiresAt.toISOString());
  assert.equal(entryWrites.length, 1);
});

test('cancelled public events deactivate their existing Feed entry', async () => {
  let update;
  const service = createBusinessActivityFeedService({
    companies: { findById: () => query({ _id: '507f1f77bcf86cd799439011', setupStatus: 'ready' }) },
    entries: { updateOne: async (filter, patch) => { update = { filter, patch }; return { modifiedCount: 1 }; } },
  });
  await service.consume({
    eventId: 'public-event:one:cancelled',
    eventType: 'BUSINESS_EVENT_CANCELLED',
    businessId: '507f1f77bcf86cd799439011',
    metadata: { publicEventId: '507f1f77bcf86cd799439012' },
  });
  assert.equal(update.filter.entityId, '507f1f77bcf86cd799439012');
  assert.equal(update.patch.$set.active, false);
});

test('public activity API paginates without exposing private event records', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const cursorId = new mongoose.Types.ObjectId();
  let capturedFilter;
  context.mock.method(Company, 'findById', () => query({ _id: companyId, setupStatus: 'ready' }));
  context.mock.method(BusinessActivityFeedEntry, 'find', (filter) => {
    capturedFilter = filter;
    const chain = {
      sort() { return chain; },
      limit(limit) { chain.requestedLimit = limit; return chain; },
      async lean() {
        assert.equal(chain.requestedLimit, 3);
        return [
          { _id: new mongoose.Types.ObjectId(), eventAt: new Date('2026-03-03T00:00:00Z') },
          { _id: cursorId, eventAt: new Date('2026-03-02T00:00:00Z') },
          { _id: new mongoose.Types.ObjectId(), eventAt: new Date('2026-03-01T00:00:00Z') },
        ];
      },
    };
    return chain;
  });
  const route = feedRouter.stack.find((layer) => layer.route?.path === '/companies/:companyId' && layer.route.methods.get).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const res = response();
  await handler({ params: { companyId: String(companyId) }, query: { limit: '2' } }, res);
  assert.equal(res.statusCode, undefined);
  assert.equal(res.body.data.length, 2);
  assert.ok(res.body.nextCursor);
  assert.equal(capturedFilter.active, true);
  assert.equal(capturedFilter.companyId, String(companyId));
});
