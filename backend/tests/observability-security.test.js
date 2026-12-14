'use strict';

process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_MAX = '1000';
process.env.CORS_ORIGINS = 'http://allowed.test';
process.env.LOG_LEVEL = 'error';

const test = require('node:test');
const assert = require('node:assert/strict');
const { app } = require('../server');
const { buildCorsOptions, sanitizeValue } = require('../middleware/security');
const { normalizeRoute } = require('../utils/metrics');

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('liveness is always available', async () => {
  const response = await fetch(`${baseUrl}/health/live`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'ok');
});

test('readiness fails when MongoDB is disconnected', async () => {
  const response = await fetch(`${baseUrl}/health/ready`);
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.status, 'not_ready');
  assert.equal(body.db, 'disconnected');
});

test('legacy health endpoint stays available', async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.ok(body.eventEngine);
});

test('request id is generated and returned', async () => {
  const response = await fetch(`${baseUrl}/health/live`);
  assert.match(response.headers.get('x-request-id') || '', /^[0-9a-f-]{36}$/);
});

test('incoming request id is preserved', async () => {
  const response = await fetch(`${baseUrl}/health/live`, {
    headers: { 'x-request-id': 'req-test-12345678' },
  });
  assert.equal(response.headers.get('x-request-id'), 'req-test-12345678');
});

test('security headers are present', async () => {
  const response = await fetch(`${baseUrl}/health/live`);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(response.headers.get('x-powered-by'), null);
});

test('allowed CORS origin is echoed', async () => {
  const response = await fetch(`${baseUrl}/health/live`, {
    headers: { Origin: 'http://allowed.test' },
  });
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://allowed.test');
});

test('CORS rejects an origin outside the allowlist', () => {
  const options = buildCorsOptions();
  let error = null;
  options.origin('http://evil.test', (nextError) => { error = nextError; });
  assert.match(String(error?.message || ''), /CORS/);
});

test('metrics endpoint exposes Prometheus text', async () => {
  const response = await fetch(`${baseUrl}/metrics`);
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.match(text, /goon_http_requests_total/);
  assert.match(text, /goon_process_uptime_seconds/);
});

test('unknown route returns JSON with request id', async () => {
  const response = await fetch(`${baseUrl}/missing-route`);
  assert.equal(response.status, 404);
  const body = await response.json();
  assert.equal(body.error, 'Not found');
  assert.ok(body.requestId);
});

test('protected route rejects a missing token', async () => {
  const response = await fetch(`${baseUrl}/gamification/me`);
  assert.equal(response.status, 401);
});

test('sanitizer removes Mongo operators and prototype keys', () => {
  const clean = sanitizeValue({
    email: 'user@example.com',
    $where: 'sleep(1000)',
    nested: { 'a.b': 1, ok: true, __proto__: { polluted: true } },
    list: [{ $gt: 0 }, { value: 2 }],
  });
  assert.deepEqual(clean, {
    email: 'user@example.com',
    nested: { ok: true },
    list: [{}, { value: 2 }],
  });
});

test('route labels hide object ids and numbers', () => {
  const req = { path: '/companies/64b000000000000000000001/orders/42', baseUrl: '' };
  assert.equal(normalizeRoute(req), '/companies/:id/orders/:number');
});
