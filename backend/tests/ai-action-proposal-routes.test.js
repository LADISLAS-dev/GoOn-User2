const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Company = require('../models/company');
const User = require('../models/User');
const AIActionProposal = require('../models/AIActionProposal');
const rbacService = require('../services/rbacService');
const auditLogService = require('../services/auditLogService');
const { hashDescriptionProposal } = require('../services/aiActionProposalService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.lean = () => promise;
  return promise;
}

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

test('owner approval applies the description and links an idempotent audit event', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const proposalId = new mongoose.Types.ObjectId();
  const payload = { description: 'A new public description' };
  const proposal = {
    _id: proposalId,
    companyId,
    ownerId,
    actionType: 'company.description.update',
    baseDescription: 'Previous description',
    payload,
    payloadHash: hashDescriptionProposal(payload),
    traceId: 'trace-action-1',
    status: 'pending',
    expiresAt: new Date(Date.now() + 60_000),
  };
  const auditEvents = [];

  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ isOwner: true, role: { permissions: ['analytics:read'] } }));
  context.mock.method(User, 'findOne', () => query({ _id: ownerId }));
  context.mock.method(AIActionProposal, 'findOne', async () => proposal);
  context.mock.method(AIActionProposal, 'findOneAndUpdate', async (filter) => {
    if (filter.status === 'pending') return { ...proposal, status: 'approved' };
    if (filter.status === 'approved') return { ...proposal, status: 'executed' };
    return null;
  });
  context.mock.method(Company, 'findOneAndUpdate', (filter, update) => {
    assert.equal(String(filter._id), String(companyId));
    assert.equal(String(filter.ownerId), String(ownerId));
    assert.equal(filter.description, proposal.baseDescription);
    assert.equal(update.$set.description, payload.description);
    return query({ _id: companyId, description: payload.description });
  });
  context.mock.method(auditLogService, 'logAuditEvent', async (_req, event) => {
    auditEvents.push(event);
    return true;
  });

  const routePath = require.resolve('../routes/aiAssistantRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/companies/:companyId/action-proposals/:proposalId/approve' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const res = response();
  await handler({
    user: { uid: 'owner-firebase' },
    params: { companyId: String(companyId), proposalId: String(proposalId) },
    body: { payloadHash: proposal.payloadHash },
    ip: '127.0.0.1',
    get: () => 'test-agent',
  }, res);

  assert.equal(res.statusCode, undefined);
  assert.equal(res.body.data.status, 'executed');
  assert.equal(res.body.data.description, payload.description);
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].action, 'company.update');
  assert.equal(String(auditEvents[0].actionProposalId), String(proposalId));
});

test('non-owners cannot approve action proposals', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const proposalId = new mongoose.Types.ObjectId();
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ isOwner: false, role: { permissions: ['analytics:read'] } }));
  context.mock.method(User, 'findOne', () => query({ _id: new mongoose.Types.ObjectId() }));
  context.mock.method(AIActionProposal, 'findOne', async () => { throw new Error('Proposal lookup must not run'); });

  const routePath = require.resolve('../routes/aiAssistantRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/companies/:companyId/action-proposals/:proposalId/approve' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const res = response();
  await handler({
    user: { uid: 'employee-firebase' },
    params: { companyId: String(companyId), proposalId: String(proposalId) },
    body: { payloadHash: 'a'.repeat(64) },
  }, res);

  assert.equal(res.statusCode, 403);
  assert.match(res.body.error, /propriétaire/);
});

test('proposal creation snapshots the current description and binds its hash', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const payload = { description: 'A new public description' };
  let created;

  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ isOwner: true, role: { permissions: ['analytics:read'] } }));
  context.mock.method(User, 'findOne', () => query({ _id: ownerId }));
  context.mock.method(Company, 'findById', () => query({ _id: companyId, ownerId, description: 'Previous description' }));
  context.mock.method(AIActionProposal, 'create', async (input) => {
    created = { ...input, _id: new mongoose.Types.ObjectId() };
    return created;
  });

  const routePath = require.resolve('../routes/aiAssistantRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/companies/:companyId/action-proposals' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const res = response();
  await handler({ user: { uid: 'owner-firebase' }, params: { companyId: String(companyId) }, body: { payload } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(created.baseDescription, 'Previous description');
  assert.equal(created.payloadHash, hashDescriptionProposal(payload));
  assert.equal(created.status, undefined);
  assert.equal(res.body.data.version, 1);
});