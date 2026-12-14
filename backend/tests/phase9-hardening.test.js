'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { renderMetrics, observe } = require('../utils/metrics');
const { assertEncryptionConfigured, decrypt, encrypt } = require('../services/integrationCrypto');
const { buildCorsOptions } = require('../middleware/security');
const { createWebhookService, deliverPayload } = require('../services/webhookService');
const { processMessageRetries } = require('../services/integrationMessagingService');
const IntegrationMessage = require('../models/IntegrationMessage');
const MarketingAutomation = require('../models/MarketingAutomation');
const { merchantCampaignService } = require('../services/merchantCampaignService');
const { sendAutomation } = require('../services/growthMarketingService');

function withEnv(overrides, run) {
  const previous = {};
  for (const [key, value] of Object.entries(overrides)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const restore = () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  try {
    return run(restore);
  } catch (error) {
    restore();
    throw error;
  }
}

test('Prometheus histograms use valid _bucket, _sum and _count names', () => {
  observe('goon_http_request_duration_ms', { method: 'GET', route: '/phase9-metrics' }, 42);
  const text = renderMetrics();
  assert.match(text, /goon_http_request_duration_ms_bucket\{method="GET",route="\/phase9-metrics",le="50"\} 1/);
  assert.match(text, /goon_http_request_duration_ms_bucket\{method="GET",route="\/phase9-metrics",le="\+Inf"\} 1/);
  assert.match(text, /goon_http_request_duration_ms_sum\{method="GET",route="\/phase9-metrics"\} 42/);
  assert.match(text, /goon_http_request_duration_ms_count\{method="GET",route="\/phase9-metrics"\} 1/);
});

test('production rejects a missing or malformed encryption key', () => {
  withEnv({ NODE_ENV: 'production', INTEGRATIONS_ENCRYPTION_KEY: undefined }, (restore) => {
    assert.throws(() => assertEncryptionConfigured(), /INTEGRATIONS_ENCRYPTION_KEY is required/);
    process.env.INTEGRATIONS_ENCRYPTION_KEY = 'not-a-key';
    assert.throws(() => assertEncryptionConfigured(), /32 bytes/);
    restore();
  });
  withEnv({ INTEGRATIONS_ENCRYPTION_KEY: 'a'.repeat(64) }, () => {
    assert.equal(assertEncryptionConfigured(), true);
    const ciphertext = encrypt({ token: 'secret' });
    assert.notEqual(ciphertext.includes('secret'), true);
    assert.deepEqual(decrypt(ciphertext), { token: 'secret' });
  });
});

test('production CORS fails closed when no origin is configured', () => {
  withEnv({ NODE_ENV: 'production', CORS_ORIGINS: undefined }, () => {
    const options = buildCorsOptions();
    let error = null;
    options.origin('https://admin.example.com', (nextError) => { error = nextError; });
    assert.match(String(error?.message || ''), /CORS_ORIGINS must be configured/);
  });
});

test('webhooks do not follow redirects and cap response bodies', async () => {
  const secretCiphertext = encrypt('whsec_phase9');
  const redirect = await deliverPayload({
    endpoint: { url: 'https://example.com/hook', secretCiphertext },
    payload: { id: 'evt-1' },
    fetchImpl: async () => ({ ok: false, status: 302, text: async () => 'moved' }),
  });
  assert.equal(redirect.ok, false);
  assert.match(redirect.body, /Redirects are not followed/);

  const chunk = new TextEncoder().encode('x'.repeat(5000));
  let cancelled = false;
  const limited = await deliverPayload({
    endpoint: { url: 'https://example.com/hook', secretCiphertext },
    payload: { id: 'evt-2' },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => (cancelled ? { done: true } : (cancelled = true, { done: false, value: chunk })),
          cancel: async () => {},
        }),
      },
    }),
  });
  assert.equal(limited.ok, true);
  assert.equal(limited.body.length, 1000);
});

test('publishing the same event twice creates no duplicate delivery', async () => {
  const event = {
    _id: 'event-1',
    eventId: 'evt-1',
    eventType: 'order.created',
    companyId: 'company-1',
    data: { order_id: 'o1' },
    createdAt: new Date('2026-01-01T00:00:00Z'),
    toObject() { return this; },
  };
  let storedEvent = null;
  const seen = new Set();
  const deliveries = {
    async updateOne(filter, update, options) {
      assert.equal(options.upsert, true);
      assert.equal(update.$setOnInsert.status, 'pending');
      const key = `${filter.eventId}:${filter.endpointId}`;
      if (seen.has(key)) return { upsertedCount: 0 };
      seen.add(key);
      return { upsertedCount: 1 };
    },
  };
  const endpoints = {
    find: () => ({ lean: async () => [{ _id: 'endpoint-1', applicationId: 'app-1' }] }),
  };
  const events = {
    findOne: () => ({ lean: async () => storedEvent }),
    create: async (row) => { storedEvent = { ...event, ...row }; return storedEvent; },
    updateOne: async () => ({ modifiedCount: 1 }),
  };
  const service = createWebhookService({ endpoints, deliveries, events });
  const first = await service.publishEvent({ companyId: 'company-1', eventType: 'order.created', idempotencyKey: 'order:o1' });
  const second = await service.publishEvent({ companyId: 'company-1', eventType: 'order.created', idempotencyKey: 'order:o1' });
  assert.equal(first.deliveries, 1);
  assert.equal(second.deliveries, 0);
});

test('messaging retries claim a lease before calling the provider', async (t) => {
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.EMAIL_FROM;
  process.env.RESEND_API_KEY = 'test-key';
  process.env.EMAIL_FROM = 'GoOn <test@example.com>';
  t.after(() => {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = previousFrom;
  });
  const row = {
    _id: 'message-1', companyId: null, channel: 'email', provider: 'resend',
    recipient: 'user@example.com', subject: 'GoOn', body: '<p>Hello</p>',
    attempts: 2, maxAttempts: 3, status: 'processing', leaseToken: 'lease-1',
  };
  t.mock.method(IntegrationMessage, 'find', () => ({
    sort() { return this; }, limit() { return this; }, select() { return this; },
    async lean() { return [{ _id: row._id }]; },
  }));
  let claimedLease = null;
  t.mock.method(IntegrationMessage, 'findOneAndUpdate', (filter, update) => {
    claimedLease = update.$set.leaseToken;
    assert.equal(update.$set.status, 'processing');
    assert.equal(update.$inc.attempts, 1);
    return { lean: async () => ({ ...row, attempts: 3, leaseToken: claimedLease }) };
  });
  let sentUpdate = null;
  t.mock.method(IntegrationMessage, 'updateOne', async (filter, update) => {
    sentUpdate = { filter, update };
    return { modifiedCount: 1 };
  });
  const result = await processMessageRetries({
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ id: 'email-1' }) }),
  });
  assert.deepEqual(result, { processed: 1, sent: 1, failed: 0 });
  assert.ok(claimedLease);
  assert.equal(sentUpdate.filter.status, 'processing');
  assert.equal(sentUpdate.filter.leaseToken, claimedLease);
  assert.equal(sentUpdate.update.$set.status, 'sent');
});

test('a growth campaign leaves sending state when audience loading fails', async (t) => {
  const companyId = new mongoose.Types.ObjectId().toString();
  const automationId = new mongoose.Types.ObjectId().toString();
  const claimed = {
    _id: automationId, companyId, status: 'sending', audience: 'all',
    channel: 'push', title: 'Promo', body: 'Hello', approvedBy: null, lastSentAt: new Date(),
  };
  t.mock.method(MarketingAutomation, 'findOneAndUpdate', async () => claimed);
  let recoveryUpdate = null;
  t.mock.method(MarketingAutomation, 'updateOne', async (filter, update) => {
    recoveryUpdate = { filter, update };
    return { modifiedCount: 1 };
  });
  t.mock.method(merchantCampaignService, 'estimateAudience', async () => {
    throw new Error('audience unavailable');
  });
  await assert.rejects(
    sendAutomation({ companyId, automationId, actorId: null }),
    /audience unavailable/,
  );
  assert.equal(recoveryUpdate.filter.status, 'sending');
  assert.equal(recoveryUpdate.update.$set.status, 'failed');
  assert.match(recoveryUpdate.update.$set.lastError, /audience unavailable/);
});
