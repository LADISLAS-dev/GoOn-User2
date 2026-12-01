const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const BusinessEvent = require('../models/BusinessEvent');
const BusinessEventDelivery = require('../models/BusinessEventDelivery');
const BusinessEventCheckpoint = require('../models/BusinessEventCheckpoint');
const { createBusinessEventEngine, registerConsumer } = require('../services/businessEventEngine');

const uri = process.env.GOON_EVENT_TEST_MONGO_URI;

test('MongoDB persists events, deduplicates consumers and retries independently', { skip: !uri }, async () => {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
  try {
    await Promise.all([BusinessEvent.init(), BusinessEventDelivery.init(), BusinessEventCheckpoint.init()]);
    await Promise.all([BusinessEvent.deleteMany({}), BusinessEventDelivery.deleteMany({}), BusinessEventCheckpoint.deleteMany({})]);

    const calls = { discovery: 0, analytics: 0, deadLetter: 0 };
    registerConsumer({
      key: 'test.discovery', eventTypes: ['BUSINESS_CREATED'], startFrom: 'latest',
      handle: async () => { calls.discovery += 1; await new Promise((resolve) => setTimeout(resolve, 20)); },
    });
    registerConsumer({
      key: 'test.analytics', eventTypes: ['PRODUCT_CREATED'], startFrom: 'latest', maxAttempts: 3, retryDelayMs: 0,
      handle: async () => { calls.analytics += 1; if (calls.analytics === 1) throw new Error('temporary'); },
    });
    registerConsumer({
      key: 'test.dead-letter', eventTypes: ['SERVICE_CREATED'], startFrom: 'latest', maxAttempts: 1,
      handle: async () => { calls.deadLetter += 1; throw new Error('permanent'); },
    });

    const engine = createBusinessEventEngine();
    await engine.initializeConsumers();
    const businessInput = { eventId: 'event-business-1', eventType: 'BUSINESS_CREATED', businessId: new mongoose.Types.ObjectId(), metadata: { public: true } };
    const [event, duplicate] = await Promise.all([engine.publish(businessInput), engine.publish(businessInput)]);
    assert.equal(String(event._id), String(duplicate._id));
    await assert.rejects(engine.publish({ ...businessInput, metadata: { public: false } }), { code: 'BUSINESS_EVENT_ID_CONFLICT' });
    await Promise.all([
      engine.publish({ eventId: 'event-product-1', eventType: 'PRODUCT_CREATED', businessId: new mongoose.Types.ObjectId(), metadata: { productId: 'p1' } }),
      engine.publish({ eventId: 'event-service-1', eventType: 'SERVICE_CREATED', businessId: new mongoose.Types.ObjectId(), metadata: { serviceId: 's1' } }),
    ]);

    await Promise.all([engine.dispatchOnce({ batchSize: 10 }), engine.dispatchOnce({ batchSize: 10 })]);
    await engine.dispatchOnce({ batchSize: 10 });
    await engine.dispatchOnce({ batchSize: 10 });

    assert.equal(calls.discovery, 1);
    assert.equal(calls.analytics, 2);
    assert.equal(calls.deadLetter, 1);
    assert.equal(await BusinessEvent.countDocuments({}), 3);
    assert.equal(await BusinessEventDelivery.countDocuments({ status: 'processed' }), 2);
    assert.equal(await BusinessEventDelivery.countDocuments({ status: 'dead' }), 1);
  } finally {
    await mongoose.disconnect();
  }
});