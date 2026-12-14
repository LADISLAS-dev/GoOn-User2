'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  generateApiKey,
  generateWebhookSecret,
  hashApiKey,
  parseApiKey,
  signWebhook,
  verifyWebhookSignature,
  webhookSignature,
  encrypt,
  decrypt,
} = require('../services/integrationCrypto');
const {
  EVENT_TYPES,
  getConnector,
  listConnectors,
  maskConnectorConfig,
  normalizeEvents,
  normalizeScopes,
  validateConnectorConfig,
} = require('../services/integrationRegistry');
const { consumeQuota, periodKeys, requireScopes } = require('../services/apiKeyService');
const { isRetryableStatus, retryDelayMs, validateWebhookUrl } = require('../services/webhookService');
const { normalizeEmail, normalizePhone, renderTemplate } = require('../services/integrationMessagingService');

test('API keys are parseable, hashed, environment-bound and never equal to their hash', () => {
  const key = generateApiKey({ environment: 'live' });
  assert.match(key.rawKey, /^goon_live_[a-f0-9]{12}_[a-f0-9]{48}$/);
  const parsed = parseApiKey(key.rawKey);
  assert.equal(parsed.environment, 'live');
  assert.equal(parsed.prefix, key.prefix);
  assert.equal(hashApiKey(key.rawKey), key.keyHash);
  assert.notEqual(key.keyHash, key.rawKey);
  assert.equal(parseApiKey('not-a-key'), null);
});

test('webhook HMAC signatures verify body, timestamp and reject tampering', () => {
  const secret = generateWebhookSecret();
  const timestamp = 1700000000;
  const body = JSON.stringify({ id: 'evt_1', type: 'order.created' });
  const signature = webhookSignature(secret, timestamp, body);
  assert.equal(verifyWebhookSignature(secret, signature, body, { now: timestamp * 1000 }), true);
  assert.equal(verifyWebhookSignature(secret, signature, `${body} `, { now: timestamp * 1000 }), false);
  assert.equal(verifyWebhookSignature(secret, signature, body, { now: (timestamp + 301) * 1000 }), false);
  assert.equal(signWebhook(secret, timestamp, body).length, 64);
});

test('secrets are encrypted with authenticated encryption', () => {
  const encrypted = encrypt({ apiKey: 'secret-value', from: 'a@example.com' });
  assert.doesNotMatch(encrypted, /secret-value/);
  assert.deepEqual(decrypt(encrypted), { apiKey: 'secret-value', from: 'a@example.com' });
  assert.throws(() => decrypt(`${encrypted.slice(0, -2)}xx`));
});

test('scopes, events and connector configuration reject unknown values', () => {
  assert.deepEqual(normalizeScopes(['companies:read', 'unknown', 'companies:read']), ['companies:read']);
  assert.deepEqual(normalizeEvents(['order.created', 'unknown']), ['order.created']);
  assert.throws(() => normalizeEvents(['unknown']));
  assert.equal(EVENT_TYPES.length, 11);
  assert.equal(listConnectors('pos').length, 5);
  assert.equal(listConnectors('calendar').length, 3);
  assert.equal(getConnector('square').category, 'pos');
  assert.deepEqual(validateConnectorConfig('square', { accessToken: 'token', locationId: 'loc' }), { accessToken: 'token', locationId: 'loc' });
  assert.throws(() => validateConnectorConfig('square', { accessToken: 'token' }));
  const masked = maskConnectorConfig('square', { accessToken: 'abcdef1234', locationId: 'loc' });
  assert.equal(masked.accessToken, '••••••1234');
  assert.equal(masked.locationId, 'loc');
});

test('scope checks require every declared permission', () => {
  assert.equal(requireScopes(['customers:read', 'orders:read'], ['customers:read']), true);
  assert.equal(requireScopes(['customers:read'], ['customers:read', 'orders:read']), false);
  assert.equal(requireScopes(undefined, []), true);
});

test('quota counters allow the limit then reject the next request', async () => {
  const state = new Map();
  const usageModel = {
    async findOneAndUpdate(filter, update) {
      const key = `${filter.periodType}:${filter.periodKey}`;
      const count = (state.get(key) || 0) + update.$inc.count;
      state.set(key, count);
      return { count };
    },
    async updateOne(filter, update) {
      const key = `${filter.periodType}:${filter.periodKey}`;
      state.set(key, (state.get(key) || 0) + update.$inc.count);
    },
  };
  const applicationId = 'app-1';
  assert.deepEqual(periodKeys(new Date('2026-12-12T09:08:00Z')), { minute: '2026-12-12T09:08', month: '2026-12' });
  assert.equal((await consumeQuota('minute', applicationId, 'm1', 2, usageModel)).allowed, true);
  assert.equal((await consumeQuota('minute', applicationId, 'm1', 2, usageModel)).allowed, true);
  assert.equal((await consumeQuota('minute', applicationId, 'm1', 2, usageModel)).allowed, false);
});

test('webhook retry policy retries transient failures and stops permanent failures', () => {
  assert.equal(isRetryableStatus(500), true);
  assert.equal(isRetryableStatus(429), true);
  assert.equal(isRetryableStatus(408), true);
  assert.equal(isRetryableStatus(404), false);
  assert.equal(isRetryableStatus(400), false);
  assert.equal(retryDelayMs(1), 15000);
  assert.equal(retryDelayMs(3), 60000);
  assert.ok(retryDelayMs(20) <= 3600000);
  assert.equal(validateWebhookUrl('https://example.com/hook'), 'https://example.com/hook');
  assert.throws(() => validateWebhookUrl('http://example.com/hook'));
  assert.throws(() => validateWebhookUrl('https://localhost/hook'));
});

test('email and SMS templates validate recipients and expose deterministic output', () => {
  assert.equal(normalizeEmail(' User@Example.COM '), 'user@example.com');
  assert.throws(() => normalizeEmail('invalid'));
  assert.equal(normalizePhone('+1 (555) 010-2000'), '+15550102000');
  assert.equal(normalizePhone('33612345678'), '+33612345678');
  assert.throws(() => normalizePhone('123'));
  const sms = renderTemplate('verification', 'sms', { code: '123456' });
  assert.match(sms, /123456/);
  const email = renderTemplate('welcome', 'email', { name: '<Jane>', message: 'Hello' });
  assert.match(email.html, /&lt;Jane&gt;/);
  assert.match(email.text, /Bonjour/);
});
