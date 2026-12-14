'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { encrypt, verifyWebhookSignature } = require('../services/integrationCrypto');
const { createWebhookService, deliverPayload, payloadFor } = require('../services/webhookService');
const IntegrationLog = require('../models/IntegrationLog');

function query(value) {
  return { select() { return this; }, lean: async () => value };
}

function fakeDelivery(overrides = {}) {
  return {
    _id: 'delivery-1',
    endpointId: 'endpoint-1',
    applicationId: 'app-1',
    companyId: 'company-1',
    eventId: 'event-1',
    eventType: 'order.created',
    payload: { id: 'evt-1', type: 'order.created', data: { order_id: 'o1' } },
    status: 'pending',
    attempts: 0,
    maxAttempts: 2,
    availableAt: new Date(0),
    leaseToken: null,
    leaseUntil: null,
    ...overrides,
  };
}

function buildHarness({ delivery = fakeDelivery(), fetchImpl } = {}) {
  const state = {
    delivery: { ...delivery },
    updates: [],
    endpointUpdates: [],
  };
  const endpoint = {
    _id: 'endpoint-1',
    url: 'https://example.com/hook',
    status: 'active',
    secretCiphertext: encrypt('whsec_test'),
  };
  const endpoints = {
    findById: () => query(endpoint),
    updateOne: async (filter, update) => { state.endpointUpdates.push({ filter, update }); return { modifiedCount: 1 }; },
  };
  const deliveries = {
    findOneAndUpdate: async () => {
      if (!['pending', 'retry', 'delivering'].includes(state.delivery.status)) return null;
      if (state.delivery.status === 'delivering' && new Date(state.delivery.leaseUntil || 0) > new Date()) return null;
      state.delivery.status = 'delivering';
      state.delivery.attempts += 1;
      state.delivery.leaseToken = 'lease-1';
      state.delivery.leaseUntil = new Date(Date.now() + 60000);
      return { ...state.delivery };
    },
    updateOne: async (filter, update) => {
      state.updates.push(update);
      state.delivery = { ...state.delivery, ...(update.$set || {}) };
      return { modifiedCount: 1 };
    },
  };
  const service = createWebhookService({ endpoints, deliveries, fetchImpl });
  return { service, state };
}

test('webhook payload includes a stable envelope and event data', () => {
  const payload = payloadFor({ eventId: 'evt-1', eventType: 'order.created', createdAt: new Date('2026-01-01T00:00:00Z'), data: { order_id: 'o1' } });
  assert.equal(payload.id, 'evt-1');
  assert.equal(payload.type, 'order.created');
  assert.equal(payload.api_version, 'v1');
  assert.equal(payload.data.order_id, 'o1');
  assert.equal(payload.created_at, '2026-01-01T00:00:00.000Z');
});

test('deliverPayload signs the exact request body with HMAC', async () => {
  let captured;
  const result = await deliverPayload({
    endpoint: { url: 'https://example.com/hook', secretCiphertext: encrypt('whsec_test') },
    payload: { id: 'evt-1', type: 'order.created', data: { a: 1 } },
    deliveryId: 'delivery-1',
    now: () => new Date('2026-01-01T00:00:00Z'),
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, status: 200, text: async () => 'ok' };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(captured.url, 'https://example.com/hook');
  assert.equal(captured.options.headers['X-GoOn-Event'], 'order.created');
  assert.equal(captured.options.headers['X-GoOn-Delivery'], 'delivery-1');
  const secret = 'whsec_test';
  assert.equal(verifyWebhookSignature(secret, captured.options.headers['X-GoOn-Signature'], captured.options.body, { now: new Date('2026-01-01T00:00:00Z').getTime() }), true);
});

test('a successful delivery is marked delivered and failures schedule retries', async () => {
  const success = buildHarness({
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'accepted' }),
  });
  assert.equal(await success.service.processDelivery('delivery-1'), 'delivered');
  assert.equal(success.state.delivery.status, 'delivered');
  assert.equal(success.state.delivery.attempts, 1);

  const failure = buildHarness({
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => 'provider unavailable' }),
  });
  assert.equal(await failure.service.processDelivery('delivery-1'), 'retry');
  assert.equal(failure.state.delivery.status, 'retry');
  assert.equal(failure.state.delivery.responseStatus, 503);
  assert.ok(failure.state.delivery.availableAt > new Date());
});

test('a permanent 404 and an exhausted delivery become dead', async () => {
  const permanent = buildHarness({
    fetchImpl: async () => ({ ok: false, status: 404, text: async () => 'not found' }),
  });
  assert.equal(await permanent.service.processDelivery('delivery-1'), 'dead');

  const exhausted = buildHarness({
    delivery: fakeDelivery({ attempts: 1, maxAttempts: 1 }),
    fetchImpl: async () => ({ ok: false, status: 500, text: async () => 'still down' }),
  });
  assert.equal(await exhausted.service.processDelivery('delivery-1'), 'dead');
});

test('publishing an event creates one delivery per matching active endpoint', async () => {
  let created = 0;
  const event = {
    _id: 'event-1', eventId: 'evt-1', eventType: 'order.created', companyId: 'company-1',
    data: { order_id: 'o1' }, createdAt: new Date('2026-01-01T00:00:00Z'), toObject() { return this; },
  };
  const endpoints = {
    find: () => ({ lean: async () => [
      { _id: 'e1', applicationId: 'app-1', url: 'https://one.example/hook', events: ['order.created'] },
      { _id: 'e2', applicationId: 'app-2', url: 'https://two.example/hook', events: ['order.created'] },
    ] }),
  };
  const deliveries = {
    create: async (row) => { created += 1; assert.equal(row.status, 'pending'); assert.equal(row.eventType, 'order.created'); return row; },
  };
  const events = {
    findOne: () => ({ lean: async () => null }),
    create: async (row) => ({ ...event, ...row }),
    updateOne: async () => ({ modifiedCount: 1 }),
  };
  const service = createWebhookService({ endpoints, deliveries, events });
  const result = await service.publishEvent({ companyId: 'company-1', eventType: 'order.created', data: { order_id: 'o1' } });
  assert.equal(result.deliveries, 2);
  assert.equal(created, 2);
});

test('replay clones a delivery without reusing the original id', async (t) => {
  t.mock.method(IntegrationLog, 'create', async () => ({}));
  const original = fakeDelivery({ status: 'dead', attempts: 4 });
  let created;
  const deliveries = {
    findById: () => query(original),
    create: async (row) => { created = row; return { ...row, _id: 'replay-1' }; },
  };
  const service = createWebhookService({ deliveries });
  const replay = await service.replayDelivery({ deliveryId: original._id });
  assert.equal(replay._id, 'replay-1');
  assert.equal(created.status, 'pending');
  assert.equal(created.attempts, 0);
  assert.equal(created.replayedFrom, original._id);
});
