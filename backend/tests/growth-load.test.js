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

test('Growth public surface handles 100 concurrent requests', async () => {
  const started = Date.now();
  const responses = await Promise.all(Array.from({ length: 100 }, (_, index) => (
    fetch(`${baseUrl}${index % 2 ? '/growth/health' : '/growth/help?q=GoOn'}`)
  )));
  const duration = Date.now() - started;
  assert.equal(responses.filter((response) => response.status === 200).length, 100);
  assert.ok(duration < 5000, `100 Growth requests took ${duration}ms`);
});
