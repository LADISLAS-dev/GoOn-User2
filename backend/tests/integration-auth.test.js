'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const IntegrationRequestLog = require('../models/IntegrationRequestLog');
const IntegrationApplication = require('../models/IntegrationApplication');

const application = {
  _id: 'app-1',
  name: 'Test App',
  slug: 'test-app',
  environment: 'sandbox',
  companyId: '507f1f77bcf86cd799439011',
  ownerId: 'user-1',
  rateLimitPerMinute: 60,
  monthlyQuota: 100000,
};
const key = {
  _id: 'key-1',
  name: 'Test key',
  prefix: 'abcdef123456',
  last4: 'abcd',
  scopes: ['companies:read'],
  expiresAt: null,
};

let forceQuotaError = null;
const apiKeyService = require('../services/apiKeyService');
apiKeyService.authenticateApiKey = async () => ({ application, key });
apiKeyService.enforceQuota = async () => {
  if (forceQuotaError) throw forceQuotaError;
  return {};
};

IntegrationRequestLog.create = async () => ({});
IntegrationApplication.updateOne = async () => ({ modifiedCount: 1 });

const publicApiRoutes = require('../routes/publicApiRoutes');
const app = express();
app.use((req, res, next) => { res.locals.requestId = 'test-request'; next(); });
app.use(express.json());
app.use('/api/v1', publicApiRoutes);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('a valid API key receives its application and key context', async () => {
  const response = await fetch(`${baseUrl}/api/v1/me`, { headers: { 'X-API-Key': 'goon_sandbox_abcdef123456_valid' } });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.data.application.slug, 'test-app');
  assert.deepEqual(body.data.key.scopes, ['companies:read']);
  assert.equal(response.headers.get('x-goon-environment'), 'sandbox');
});

test('the key cannot access a company other than its own', async () => {
  const response = await fetch(`${baseUrl}/api/v1/companies/507f1f77bcf86cd799439012`, {
    headers: { 'X-API-Key': 'goon_sandbox_abcdef123456_valid' },
  });
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.code, 'COMPANY_SCOPE_DENIED');
});

test('a missing scope returns 403 before reading private data', async () => {
  const response = await fetch(`${baseUrl}/api/v1/companies/507f1f77bcf86cd799439011/customers`, {
    headers: { 'Authorization': 'Bearer goon_sandbox_abcdef123456_valid' },
  });
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.code, 'INSUFFICIENT_SCOPE');
});

test('quota errors return 429 with retry information', async () => {
  forceQuotaError = Object.assign(new Error('Quota par minute dépassé.'), { status: 429, code: 'RATE_LIMITED', retryAfter: 60 });
  const response = await fetch(`${baseUrl}/api/v1/me`, { headers: { 'X-API-Key': 'goon_sandbox_abcdef123456_valid' } });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '60');
  const body = await response.json();
  assert.equal(body.code, 'RATE_LIMITED');
  forceQuotaError = null;
});
