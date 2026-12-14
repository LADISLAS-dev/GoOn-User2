'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { GoOnApiError, GoOnClient, createClient } = require('../../sdk/goon-api-client');

function response(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] || null },
    json: async () => body,
  };
}

test('SDK sends the API key and encodes query parameters', async () => {
  let captured;
  const client = createClient({
    apiKey: 'goon_sandbox_abcdef123456_secret',
    baseUrl: 'https://api.example.com/api/v1/',
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return response({ success: true, data: [] });
    },
  });
  const result = await client.listCustomers('company 1', { page: 2, limit: 10, status: '' });
  assert.equal(result.success, true);
  assert.match(captured.url, /\/api\/v1\/companies\/company%201\/customers\?page=2&limit=10$/);
  assert.equal(captured.options.headers['X-API-Key'], 'goon_sandbox_abcdef123456_secret');
});

test('SDK serializes customer creation as JSON', async () => {
  let captured;
  const client = new GoOnClient({
    apiKey: 'goon_live_abcdef123456_secret',
    baseUrl: 'https://api.example.com/api/v1',
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return response({ success: true, data: { _id: 'c1' } }, { status: 201 });
    },
  });
  const result = await client.createCustomer('company-1', { name: 'Jane', email: 'jane@example.com' });
  assert.equal(result.data._id, 'c1');
  assert.equal(captured.options.method, 'POST');
  assert.equal(JSON.parse(captured.options.body).name, 'Jane');
  assert.equal(captured.options.headers['Content-Type'], 'application/json');
});

test('SDK exposes status, code and request id on API errors', async () => {
  const client = new GoOnClient({
    apiKey: 'goon_sandbox_abcdef123456_secret',
    fetchImpl: async () => response({ error: 'Scope insuffisant', code: 'INSUFFICIENT_SCOPE', request_id: 'req-1' }, { status: 403 }),
  });
  await assert.rejects(client.me(), (error) => {
    assert.ok(error instanceof GoOnApiError);
    assert.equal(error.status, 403);
    assert.equal(error.code, 'INSUFFICIENT_SCOPE');
    assert.equal(error.requestId, 'req-1');
    return true;
  });
});

test('SDK refuses invalid keys before making a network call', () => {
  assert.throws(() => new GoOnClient({ apiKey: 'bad-key', fetchImpl: async () => response({}) }));
});
