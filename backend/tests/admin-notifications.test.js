'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const router = require('../routes/adminRoutes');
const AuditLog = require('../models/AuditLog');
const SupportTicket = require('../models/SupportTicket');

function chain(value) {
  const query = {
    populate() { return query; },
    select() { return query; },
    sort() { return query; },
    limit() { return query; },
    async lean() { return value; },
  };
  return query;
}

function routeHandler(path) {
  const layer = router.stack.find((entry) => entry.route?.path === path && entry.route.methods.get);
  assert.ok(layer, `GET ${path} must be registered`);
  return layer.route.stack.at(-1).handle;
}

test('admin notifications combine platform audit activity and open support tickets', async (t) => {
  t.mock.method(AuditLog, 'find', () => chain([{
    _id: 'audit-1',
    actorId: { _id: 'user-1', name: 'Admin' },
    action: 'banner.update',
    entityType: 'banner',
    entityId: 'banner-1',
    createdAt: new Date('2026-12-12T08:00:00Z'),
  }]));
  t.mock.method(SupportTicket, 'find', () => chain([{
    _id: 'ticket-1',
    subject: 'Paiement bloqué',
    status: 'new',
    requesterId: { _id: 'user-2', name: 'Client' },
    lastActivityAt: new Date('2026-12-12T09:00:00Z'),
    createdAt: new Date('2026-12-12T08:30:00Z'),
  }]));

  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await routeHandler('/notifications')({ query: {} }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.data.length, 2);
  assert.equal(response.body.data[0].ticketId, 'ticket-1');
  assert.equal(response.body.data[0].action, 'support_ticket.create');
  assert.equal(response.body.data[0].actorId.name, 'Client');
  assert.equal(response.body.data[1].action, 'banner.update');
});
