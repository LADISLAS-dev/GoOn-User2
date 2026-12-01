const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const Company = require('../models/company');
const BusinessType = require('../models/BusinessType');
const assistance = require('../services/adminAssistanceService');
const audit = require('../services/auditLogService');

const actorId = '507f1f77bcf86cd799439011';
const companyId = '507f1f77bcf86cd799439012';
const sessionId = '507f1f77bcf86cd799439013';

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

function loadHandler(context, path = '/businesses/:companyId/archive') {
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  context.after(() => { delete require.cache[routePath]; });
  const router = require(routePath);
  return router.stack.find((layer) => layer.route?.path === path).route.stack.at(-1).handle;
}

function request(body = {}) {
  return { params: { companyId }, user: { uid: 'admin' }, body, get: () => sessionId };
}

test('archive refuses invalid sessions before accessing a business', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(assistance, 'findActiveAssistanceSession', async () => null);
  const findCompany = context.mock.method(Company, 'findById', () => { throw new Error('must not read company'); });
  const handler = loadHandler(context);
  const res = response();
  await handler(request({ archive: true, confirmationName: 'Shop' }), res);
  assert.equal(res.statusCode, 403);
  assert.equal(findCompany.mock.callCount(), 0);
});

test('archive checks the exact business name before audit or mutation', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(assistance, 'findActiveAssistanceSession', async () => ({ _id: sessionId, reason: 'Assistance request' }));
  context.mock.method(Company, 'findById', () => ({ select: () => ({ lean: async () => ({ name: 'Shop' }) }) }));
  const updateCompany = context.mock.method(Company, 'findOneAndUpdate', () => { throw new Error('must not update company'); });
  const log = context.mock.method(audit, 'logAuditEvent', async () => true);
  const handler = loadHandler(context);
  const res = response();
  await handler(request({ archive: true, confirmationName: 'Wrong name' }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(updateCompany.mock.callCount(), 0);
  assert.equal(log.mock.callCount(), 0);
});

test('archive fails closed when recording the audit attempt fails', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(assistance, 'findActiveAssistanceSession', async () => ({ _id: sessionId, reason: 'Assistance request' }));
  context.mock.method(Company, 'findById', () => ({ select: () => ({ lean: async () => ({ name: 'Shop', setupStatus: 'ready' }) }) }));
  const updateCompany = context.mock.method(Company, 'findOneAndUpdate', () => { throw new Error('must not update company'); });
  context.mock.method(audit, 'logAuditEvent', async () => false);
  const handler = loadHandler(context);
  const res = response();
  await handler(request({ archive: true, confirmationName: 'Shop' }), res);
  assert.equal(res.statusCode, 503);
  assert.equal(updateCompany.mock.callCount(), 0);
});

test('archive updates only the business visibility state and records attempt and completion', async (context) => {
  const updatedAt = new Date('2026-01-01T00:00:00Z');
  const company = { name: 'Shop', setupStatus: 'ready', profileValidatedAt: updatedAt, isDraft: false, isVerified: true, updatedAt };
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(assistance, 'findActiveAssistanceSession', async () => ({ _id: sessionId, reason: 'Assistance request' }));
  context.mock.method(Company, 'findById', () => ({ select: () => ({ lean: async () => company }) }));
  let update;
  context.mock.method(Company, 'findOneAndUpdate', (filter, patch) => {
    update = { filter, patch };
    return { select: () => ({ lean: async () => ({ _id: companyId, ...patch.$set }) }) };
  });
  const actions = [];
  context.mock.method(audit, 'logAuditEvent', async (_req, event) => { actions.push(event.action); return true; });
  const handler = loadHandler(context);
  const res = response();
  await handler(request({ archive: true, confirmationName: 'Shop' }), res);

  assert.equal(res.body.success, true);
  assert.deepEqual(update.filter, { _id: companyId, updatedAt });
  assert.equal(update.patch.$set.setupStatus, 'archived');
  assert.equal(update.patch.$set.profileValidatedAt, null);
  assert.equal(update.patch.$set.archive.previousSetupStatus, 'ready');
  assert.deepEqual(actions, ['company.archive_attempt', 'company.archive']);
});

test('category transfer rejects invalid assistance before reading or mutating the business', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(assistance, 'findActiveAssistanceSession', async () => null);
  const findCompany = context.mock.method(Company, 'findById', () => { throw new Error('must not read company'); });
  const updateCompany = context.mock.method(Company, 'findOneAndUpdate', () => { throw new Error('must not update company'); });
  const handler = loadHandler(context, '/businesses/:companyId/category');
  const res = response();
  await handler(request({ categoryKey: '9' }), res);
  assert.equal(res.statusCode, 403);
  assert.equal(findCompany.mock.callCount(), 0);
  assert.equal(updateCompany.mock.callCount(), 0);
});

test('category transfer rejects incompatible business models before any mutation', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(assistance, 'findActiveAssistanceSession', async () => ({ _id: sessionId, reason: 'Assistance request' }));
  context.mock.method(Company, 'findById', () => ({ select: () => ({ lean: async () => ({ businessTypeId: '4', categoryId: '4', categoryIds: ['4'], platformConfig: { family: 'services' } }) }) }));
  context.mock.method(BusinessType, 'findOne', () => ({ select: () => ({ lean: async () => ({ key: '2' }) }) }));
  const updateCompany = context.mock.method(Company, 'findOneAndUpdate', () => { throw new Error('must not update company'); });
  const log = context.mock.method(audit, 'logAuditEvent', async () => true);
  const handler = loadHandler(context, '/businesses/:companyId/category');
  const res = response();
  await handler(request({ categoryKey: '2' }), res);
  assert.equal(res.statusCode, 409);
  assert.equal(updateCompany.mock.callCount(), 0);
  assert.equal(log.mock.callCount(), 0);
});

test('verification refuses an invalid assistance session before reading a business', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(assistance, 'findActiveAssistanceSession', async () => null);
  const findCompany = context.mock.method(Company, 'findById', () => { throw new Error('must not read company'); });
  const updateCompany = context.mock.method(Company, 'findOneAndUpdate', () => { throw new Error('must not update company'); });
  const handler = loadHandler(context, '/businesses/:companyId/verification');
  const res = response();
  await handler(request({ isVerified: true }), res);
  assert.equal(res.statusCode, 403);
  assert.equal(findCompany.mock.callCount(), 0);
  assert.equal(updateCompany.mock.callCount(), 0);
});

test('verification updates only the review flag and records audit attempt and completion', async (context) => {
  const updatedAt = new Date('2026-01-01T00:00:00Z');
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(assistance, 'findActiveAssistanceSession', async () => ({ _id: sessionId, reason: 'Verification review' }));
  context.mock.method(Company, 'findById', () => ({ select: () => ({ lean: async () => ({ name: 'Shop', isVerified: false, setupStatus: 'draft', updatedAt }) }) }));
  let update;
  context.mock.method(Company, 'findOneAndUpdate', (filter, patch) => {
    update = { filter, patch };
    return { select: () => ({ lean: async () => ({ _id: companyId, ...patch.$set }) }) };
  });
  const actions = [];
  context.mock.method(audit, 'logAuditEvent', async (_req, event) => { actions.push(event.action); return true; });
  const handler = loadHandler(context, '/businesses/:companyId/verification');
  const res = response();
  await handler(request({ isVerified: true }), res);

  assert.equal(res.body.success, true);
  assert.deepEqual(update.filter, { _id: companyId, updatedAt });
  assert.deepEqual(update.patch.$set, { isVerified: true });
  assert.deepEqual(actions, ['company.update_attempt', 'company.update']);
});