const test = require('node:test');
const assert = require('node:assert/strict');
const { createProductCreatedAnnouncementService } = require('../services/productCreatedAnnouncementService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.lean = () => promise;
  return promise;
}

test('product events in the same 10-minute window enqueue into one company campaign', async () => {
  const upserts = [];
  const service = createProductCreatedAnnouncementService({
    campaigns: {
      findOne: () => query(null),
      findOneAndUpdate(filter, update) {
        upserts.push({ filter, update });
        return query(update.$setOnInsert);
      },
    },
    notificationService: {},
    now: () => new Date('2026-11-22T12:00:00.000Z'),
    windowMs: 10 * 60 * 1000,
  });

  const first = await service.enqueue({ eventId: 'event-1', eventType: 'PRODUCT_CREATED', businessId: 'business-1', metadata: { productId: 'product-1' }, createdAt: new Date('2026-11-22T12:01:00Z') });
  const second = await service.enqueue({ eventId: 'event-2', eventType: 'PRODUCT_CREATED', businessId: 'business-1', metadata: { productId: 'product-2' }, createdAt: new Date('2026-11-22T12:08:00Z') });
  const otherBusiness = await service.enqueue({ eventId: 'event-3', eventType: 'PRODUCT_CREATED', businessId: 'business-2', metadata: { productId: 'product-3' }, createdAt: new Date('2026-11-22T12:08:00Z') });

  assert.equal(first.windowKey, second.windowKey);
  assert.notEqual(first.windowKey, otherBusiness.windowKey);
  assert.equal(upserts.length, 3);
  assert.equal(first.windowEnd.toISOString(), '2026-11-22T12:10:00.000Z');
});