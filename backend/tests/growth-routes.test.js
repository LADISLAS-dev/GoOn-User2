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

test('Growth health is public and reports seeded capabilities', async () => {
  const response = await fetch(`${baseUrl}/growth/health`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);
  assert.equal(body.data.enabled, true);
  assert.ok(body.data.flags >= 6);
});

test('Growth help works without a database using the built-in articles', async () => {
  const response = await fetch(`${baseUrl}/growth/help?q=GoOn`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(Array.isArray(body.data));
  assert.ok(body.data.length >= 1);
});

test('Growth QR endpoint returns a PNG for a valid invitation code', async () => {
  const response = await fetch(`${baseUrl}/growth/invite/GOON2026/qr`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /image\/png/);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.ok(bytes.length > 100);
  assert.deepEqual([...bytes.slice(0, 4)], [137, 80, 78, 71]);
});

test('Growth user routes require authentication', async () => {
  const response = await fetch(`${baseUrl}/growth/onboarding`);
  assert.equal(response.status, 401);
});

test('Growth merchant routes require authentication', async () => {
  const response = await fetch(`${baseUrl}/growth/merchant/000000000000000000000000/onboarding`);
  assert.equal(response.status, 401);
});

test('Growth admin routes require a super administrator', async () => {
  const response = await fetch(`${baseUrl}/growth/admin/bi`);
  assert.equal(response.status, 401);
});
