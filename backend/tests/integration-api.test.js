'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { app } = require('../server');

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

test('public API health and OpenAPI contract are public', async () => {
  const health = await fetch(`${baseUrl}/api/v1/health`);
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.data.version, 'v1');

  const openapi = await fetch(`${baseUrl}/api/v1/openapi.json`);
  assert.equal(openapi.status, 200);
  const contract = await openapi.json();
  assert.equal(contract.openapi, '3.0.3');
  assert.ok(contract.paths['/companies/{companyId}/customers']);
  assert.equal(contract.components.securitySchemes.ApiKeyAuth.name, 'X-API-Key');
});

test('public API resources reject missing API keys', async () => {
  const response = await fetch(`${baseUrl}/api/v1/me`);
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.equal(body.code, 'API_KEY_REQUIRED');
});

test('public API rejects malformed keys without touching private data', async () => {
  const response = await fetch(`${baseUrl}/api/v1/me`, { headers: { 'X-API-Key': 'goon_live_bad_key' } });
  assert.equal(response.status, 401);
});

test('integration admin endpoints require authentication', async () => {
  for (const path of ['/integrations/catalog', '/integrations/admin/overview', '/integrations/admin/applications']) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 401, path);
  }
});

test('email bounce callback refuses unsigned requests when unconfigured', async () => {
  const response = await fetch(`${baseUrl}/integrations/providers/email/bounce`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'email.bounced', data: { email: 'user@example.com' } }),
  });
  assert.ok([401, 503].includes(response.status));
});
