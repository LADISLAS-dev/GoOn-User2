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

test('AI health reports the registered modules without a database', async () => {
  const response = await fetch(`${baseUrl}/ai/health`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);
  assert.ok(Array.isArray(body.data.modules));
  assert.ok(body.data.modules.some((module) => module.key === 'user_recommendations'));
  assert.ok(body.data.modules.some((module) => module.key === 'campaign_generator'));
});

test('AI user routes require authentication', async () => {
  const response = await fetch(`${baseUrl}/ai/for-you`);
  assert.equal(response.status, 401);
});

test('AI admin routes require a super administrator', async () => {
  const response = await fetch(`${baseUrl}/ai/admin/dashboard`);
  assert.equal(response.status, 401);
});

test('AI merchant routes require authentication before company access', async () => {
  const response = await fetch(`${baseUrl}/ai/merchant/000000000000000000000000/assistant`);
  assert.equal(response.status, 401);
});
