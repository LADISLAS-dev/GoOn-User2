const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getEventTypeDefinition,
  normalizeBusinessEvent,
  registerEventType,
} = require('../services/businessEventCatalog');
const { registerConsumer } = require('../services/businessEventEngine');

test('business event catalog normalizes the current versioned event envelope', () => {
  const event = normalizeBusinessEvent({
    eventType: 'business_created',
    eventId: 'event-1',
    businessId: 'company-1',
    metadata: { visibility: 'public' },
  }, { now: new Date('2026-01-01T00:00:00.000Z') });
  assert.equal(event.eventType, 'BUSINESS_CREATED');
  assert.equal(event.schemaVersion, 1);
  assert.equal(event.priority, 'high');
  assert.equal(event.businessId, 'company-1');
  assert.equal(event.occurredAt.toISOString(), '2026-01-01T00:00:00.000Z');
});

test('catalog rejects unknown events, missing scope, invalid versions and oversized metadata', () => {
  assert.throws(() => normalizeBusinessEvent({ eventType: 'UNKNOWN_EVENT', eventId: 'e1' }), /Unknown business event type/);
  assert.throws(() => normalizeBusinessEvent({ eventType: 'BUSINESS_CREATED', eventId: 'e1' }), /requires businessId/);
  assert.throws(() => normalizeBusinessEvent({ eventType: 'BUSINESS_CREATED', eventId: 'e1', businessId: 'b1', schemaVersion: 2 }), /Unsupported/);
  assert.throws(() => normalizeBusinessEvent({ eventType: 'PRODUCT_CREATED', eventId: 'e1', businessId: 'b1', metadata: { description: 'x'.repeat(17000) } }), /16 KB/);
  assert.throws(() => normalizeBusinessEvent({ eventType: 'PRODUCT_CREATED', eventId: 'e1', businessId: 'b1', metadata: { '$where': 'bad' } }), /unsafe key/);
});

test('new event types can be registered without changing the engine', () => {
  const definition = registerEventType({ eventType: 'CUSTOM_TEST_EVENT', schemaVersion: 1, defaultPriority: 'low' });
  assert.equal(definition.eventType, 'CUSTOM_TEST_EVENT');
  assert.equal(getEventTypeDefinition('CUSTOM_TEST_EVENT').defaultPriority, 'low');
  assert.throws(() => registerEventType({ eventType: 'CUSTOM_TEST_EVENT' }), /already registered/);
});

test('order events may represent guest checkouts without a user actor', () => {
  const event = normalizeBusinessEvent({
    eventType: 'ORDER_CREATED',
    eventId: 'guest-order-1',
    businessId: 'company-1',
    metadata: { channel: 'restaurant_app' },
  });
  assert.equal(event.userId, null);
});

test('cross-cutting consumers can subscribe to future registered event types', () => {
  const consumer = registerConsumer({
    key: 'test.analytics-wildcard',
    eventTypes: ['*'],
    handle: async () => {},
  });
  assert.deepEqual(consumer.eventTypes, ['*']);
});