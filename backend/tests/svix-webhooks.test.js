'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  applicationUid,
  createSvixClient,
  createSvixWebhookService,
  isSvixEnabled,
} = require('../services/svixWebhookService');

const silentLog = { info() {}, warn() {}, error() {}, debug() {} };

function fakeClient({ eventTypeError = null } = {}) {
  const calls = { applications: [], eventTypes: [], messages: [] };
  return {
    calls,
    application: {
      async getOrCreate(input) {
        calls.applications.push(input);
        return { id: `app_${input.uid}`, uid: input.uid };
      },
    },
    eventType: {
      async create(input) {
        calls.eventTypes.push(input);
        if (eventTypeError) throw eventTypeError;
        return { name: input.name };
      },
    },
    message: {
      async create(appId, message, options) {
        calls.messages.push({ appId, message, options });
        return { id: `msg_${calls.messages.length}` };
      },
    },
  };
}

test('Svix is disabled without SVIX_API_KEY', () => {
  assert.equal(isSvixEnabled({}), false);
  assert.equal(isSvixEnabled({ SVIX_API_KEY: '   ' }), false);
  assert.equal(createSvixClient({ apiKey: '' }), null);
  const service = createSvixWebhookService({ client: null, env: {}, log: silentLog });
  assert.equal(service.enabled(), false);
});

test('Svix messages carry the company application, event type, payload and idempotency key', async () => {
  const client = fakeClient();
  const service = createSvixWebhookService({ client, env: {}, log: silentLog });
  await service.sendWebhookEvent({
    companyId: 'company-1',
    eventType: 'order.created',
    data: { order_id: 'o-1', total_minor: 1250 },
    idempotencyKey: 'order.created:o-1',
  });
  await service.sendWebhookEvent({
    companyId: 'company-1',
    eventType: 'order.created',
    data: { order_id: 'o-2' },
  });

  assert.equal(applicationUid('company-1'), 'goon-company-company-1');
  assert.equal(client.calls.applications.length, 1);
  assert.deepEqual(client.calls.applications[0], { name: 'GoOn company-1', uid: 'goon-company-company-1' });
  assert.equal(client.calls.eventTypes.length, 1);
  assert.equal(client.calls.eventTypes[0].name, 'order.created');
  assert.equal(client.calls.eventTypes[0].description, 'Commande créée');
  assert.equal(client.calls.messages.length, 2);
  assert.equal(client.calls.messages[0].appId, 'app_goon-company-company-1');
  assert.deepEqual(client.calls.messages[0].message, {
    eventType: 'order.created',
    payload: { order_id: 'o-1', total_minor: 1250 },
  });
  assert.deepEqual(client.calls.messages[0].options, { idempotencyKey: 'order.created:o-1' });
  assert.deepEqual(client.calls.messages[1].options, {});
});

test('Existing Svix event types (409) are reused and unknown types are rejected', async () => {
  const conflict = Object.assign(new Error('event type already exists'), { code: 409 });
  const client = fakeClient({ eventTypeError: conflict });
  const service = createSvixWebhookService({ client, env: {}, log: silentLog });
  const message = await service.sendWebhookEvent({ companyId: 'company-2', eventType: 'order.paid', data: {} });
  assert.equal(message.id, 'msg_1');

  await assert.rejects(
    service.sendWebhookEvent({ companyId: 'company-2', eventType: 'unknown.event', data: {} }),
    (error) => error.status === 400,
  );
  assert.equal(client.calls.messages.length, 1);
});

test('Safe dispatch swallows Svix failures', async () => {
  const client = fakeClient();
  client.message.create = async () => {
    throw Object.assign(new Error('svix unavailable'), { code: 503 });
  };
  const service = createSvixWebhookService({ client, env: {}, log: silentLog });
  const result = await service.sendWebhookEventSafe({ companyId: 'company-3', eventType: 'reward.redeemed', data: {} });
  assert.equal(result, null);
});
