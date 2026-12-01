const test = require('node:test');
const assert = require('node:assert/strict');
const AdminAssistanceSession = require('../models/AdminAssistanceSession');
const { findActiveAssistanceSession } = require('../services/adminAssistanceService');

test('assistance session lookup binds the actor, company, expiration and revocation', async (context) => {
  const sessionId = '507f1f77bcf86cd799439011';
  const actorId = '507f1f77bcf86cd799439012';
  const companyId = '507f1f77bcf86cd799439013';
  const now = new Date('2026-01-01T00:00:00Z');
  let filter;
  context.mock.method(AdminAssistanceSession, 'findOne', (query) => {
    filter = query;
    return { lean: async () => ({ _id: sessionId }) };
  });

  assert.ok(await findActiveAssistanceSession({ sessionId, actorId, companyId, now }));
  assert.deepEqual(filter, {
    _id: sessionId,
    actorId,
    companyId,
    $or: [{ targetType: 'company' }, { targetType: { $exists: false } }],
    endedAt: null,
    expiresAt: { $gt: now },
  });
  assert.equal(await findActiveAssistanceSession({ sessionId: 'invalid', actorId, companyId, now }), null);
});

test('only the correct actor and company can use an unexpired, unended session', async (context) => {
  const sessionId = '507f1f77bcf86cd799439011';
  const actorId = '507f1f77bcf86cd799439012';
  const companyId = '507f1f77bcf86cd799439013';
  const otherId = '507f1f77bcf86cd799439014';
  const now = new Date('2026-01-01T00:00:00Z');
  const storedSession = { _id: sessionId, actorId, companyId, endedAt: null, expiresAt: new Date('2026-01-01T00:15:00Z') };
  context.mock.method(AdminAssistanceSession, 'findOne', (query) => ({
    lean: async () => (
      storedSession._id === query._id
      && storedSession.actorId === query.actorId
      && storedSession.companyId === query.companyId
      && storedSession.endedAt === query.endedAt
      && storedSession.expiresAt > query.expiresAt.$gt
        ? storedSession : null
    ),
  }));

  assert.ok(await findActiveAssistanceSession({ sessionId, actorId, companyId, now }));
  assert.equal(await findActiveAssistanceSession({ sessionId, actorId: otherId, companyId, now }), null);
  assert.equal(await findActiveAssistanceSession({ sessionId, actorId, companyId: otherId, now }), null);
  assert.equal(await findActiveAssistanceSession({ sessionId, actorId, companyId, now: storedSession.expiresAt }), null);
  storedSession.endedAt = now;
  assert.equal(await findActiveAssistanceSession({ sessionId, actorId, companyId, now }), null);
});