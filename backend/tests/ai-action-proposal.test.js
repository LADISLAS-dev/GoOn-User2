const test = require('node:test');
const assert = require('node:assert/strict');
const AuditLog = require('../models/AuditLog');
const { logAuditEvent } = require('../services/auditLogService');
const {
  hashDescriptionProposal,
  matchesDescriptionProposalHash,
  normalizeDescriptionProposal,
} = require('../services/aiActionProposalService');

test('description proposals accept only a bounded description field', () => {
  assert.deepEqual(normalizeDescriptionProposal({ description: '  A clearer description.  ' }), {
    description: 'A clearer description.',
  });
  assert.deepEqual(normalizeDescriptionProposal({ description: '' }), { description: '' });
  assert.throws(() => normalizeDescriptionProposal({ description: 'x'.repeat(181) }), /180/);
  assert.throws(() => normalizeDescriptionProposal({ description: 'Valid', name: 'Unexpected' }), /uniquement/);
  assert.throws(() => normalizeDescriptionProposal({ description: 12 }), /texte/);
});

test('proposal hashes bind approval to the normalized payload', () => {
  const payload = { description: 'New description' };
  const hash = hashDescriptionProposal(payload);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(matchesDescriptionProposalHash(payload, hash), true);
  assert.equal(matchesDescriptionProposalHash({ description: 'Changed description' }, hash), false);
  assert.equal(matchesDescriptionProposalHash(payload, 'invalid'), false);
});

test('proposal audit events use an idempotent audit upsert', async (context) => {
  let write;
  context.mock.method(AuditLog, 'updateOne', async (...args) => { write = args; return { upsertedCount: 1 }; });
  const proposalId = '507f1f77bcf86cd799439011';
  const recorded = await logAuditEvent({ ip: '127.0.0.1', get: () => 'test-agent' }, {
    companyId: '507f1f77bcf86cd799439012',
    actorId: '507f1f77bcf86cd799439013',
    action: 'company.update',
    entityType: 'company',
    entityId: '507f1f77bcf86cd799439012',
    actionProposalId: proposalId,
    changedFields: ['description'],
  });

  assert.equal(recorded, true);
  assert.equal(String(write[0].actionProposalId), proposalId);
  assert.equal(write[1].$setOnInsert.action, 'company.update');
  assert.equal(String(write[1].$setOnInsert.actionProposalId), proposalId);
  assert.deepEqual(write[1].$setOnInsert.changedFields, ['description']);
  assert.deepEqual(write[2], { upsert: true });
});