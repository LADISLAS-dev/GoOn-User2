const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const Company = require('../models/company');
const PlatformDelegation = require('../models/PlatformDelegation');
const firebaseAdmin = require('../services/firebaseAdmin');
const auditService = require('../services/auditLogService');
const delegationService = require('../services/platformDelegationService');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');

const actorId = '507f1f77bcf86cd799439010';
const delegationId = '507f1f77bcf86cd799439011';
const companyId = '507f1f77bcf86cd799439012';
const targetUserId = '507f1f77bcf86cd799439013';

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

function adminRoute(context, method, routePath) {
  const file = require.resolve('../routes/adminRoutes');
  delete require.cache[file];
  context.after(() => delete require.cache[file]);
  const router = require(file);
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method]).route.stack.at(-1).handle;
}

function userQuery(filter, value) {
  return {
    select() {
      if (filter.firebaseUid === 'admin-firebase-uid') return Promise.resolve({ _id: actorId });
      return Promise.resolve(value);
    },
  };
}

test('delegation access returns the scoped role, not Super Admin access', async (context) => {
  context.mock.method(superAdminMiddleware, 'isSuperAdmin', () => false);
  context.mock.method(delegationService, 'findActiveDelegation', async () => ({ roleKey: 'staff', companyIds: [companyId] }));
  const handler = adminRoute(context, 'get', '/access');
  const res = response();
  await handler({ user: { uid: 'delegate-uid' } }, res);
  assert.deepEqual(res.body, { isSuperAdmin: false, delegation: { roleKey: 'staff' } });
});

test('creating a delegation provisions Firebase and GoOn records only after an audit attempt', async (context) => {
  const events = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });
  context.mock.method(User, 'findOne', (filter) => userQuery(filter, null));
  context.mock.method(User, 'create', async () => ({ _id: targetUserId }));
  context.mock.method(Company, 'find', () => ({ select() { return this; }, lean: async () => [{ _id: companyId }] }));
  context.mock.method(PlatformDelegation, 'exists', async () => null);
  let createdDelegation;
  context.mock.method(PlatformDelegation, 'create', async (document) => { createdDelegation = document; return document; });
  context.mock.method(PlatformDelegation, 'findById', () => ({
    select() { return this; },
    populate() { return this; },
    lean: async () => ({ _id: delegationId, roleKey: 'manager', companyIds: [{ _id: companyId, name: 'Assigned shop' }] }),
  }));
  const authClient = {
    async getUserByEmail() { throw Object.assign(new Error('not found'), { code: 'auth/user-not-found' }); },
    async createUser({ email }) { return { uid: 'new-delegate-uid', email, disabled: false, customClaims: {} }; },
    async generatePasswordResetLink() { return 'https://firebase.example/reset'; },
    async deleteUser() {},
  };
  context.mock.getter(Object.getPrototypeOf(firebaseAdmin), 'auth', () => () => authClient);

  const handler = adminRoute(context, 'post', '/delegations');
  const res = response();
  await handler({ user: { uid: 'admin-firebase-uid' }, body: { name: 'Team Manager', email: 'manager@example.test', roleKey: 'manager', companyIds: [companyId] } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(createdDelegation.firebaseUid, 'new-delegate-uid');
  assert.equal(createdDelegation.userId, targetUserId);
  assert.equal(createdDelegation.roleKey, 'manager');
  assert.equal(res.body.setup.resetLink, 'https://firebase.example/reset');
  assert.deepEqual(events.map((event) => event.action), ['delegation.create_attempt', 'delegation.create']);
});

test('delegation creation rejects invalid company selection before audit or Firebase calls', async (context) => {
  const audit = context.mock.method(auditService, 'logAuditEvent', async () => true);
  context.mock.method(User, 'findOne', (filter) => userQuery(filter, null));
  const handler = adminRoute(context, 'post', '/delegations');
  const res = response();
  await handler({ user: { uid: 'admin-firebase-uid' }, body: { name: 'Team Manager', email: 'manager@example.test', roleKey: 'manager', companyIds: [] } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(audit.mock.callCount(), 0);
});

test('suspending a delegation is audited and returned with its inactive status', async (context) => {
  const events = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });
  context.mock.method(User, 'findOne', (filter) => userQuery(filter, null));
  const delegation = {
    _id: delegationId,
    roleKey: 'manager',
    companyIds: [companyId],
    status: 'active',
    async save() {},
  };
  let lookupCount = 0;
  context.mock.method(PlatformDelegation, 'findById', () => {
    lookupCount += 1;
    if (lookupCount === 1) return Promise.resolve(delegation);
    return {
      select() { return this; },
      populate() { return this; },
      lean: async () => ({ ...delegation, companyIds: [{ _id: companyId, name: 'Assigned shop' }] }),
    };
  });
  const handler = adminRoute(context, 'patch', '/delegations/:delegationId');
  const res = response();
  await handler({ user: { uid: 'admin-firebase-uid' }, params: { delegationId }, body: { status: 'suspended' } }, res);

  assert.equal(delegation.status, 'suspended');
  assert.deepEqual(events.map((event) => event.action), ['delegation.update_attempt', 'delegation.update']);
  assert.equal(res.body.data.status, 'suspended');
});

test('an existing GoOn account is linked to a delegation without calling Firebase Admin', async (context) => {
  const events = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });
  const existingUserId = '507f1f77bcf86cd799439014';
  context.mock.method(User, 'findOne', (filter) => ({
    select: async () => {
      if (filter.firebaseUid === 'admin-firebase-uid') return { _id: actorId };
      if (filter.email) return { _id: existingUserId, firebaseUid: 'existing-firebase-uid', name: 'Existing User', adminAccessStatus: 'active' };
      return null;
    },
  }));
  context.mock.method(Company, 'find', () => ({ select() { return this; }, lean: async () => [{ _id: companyId }] }));
  context.mock.method(PlatformDelegation, 'exists', async () => null);
  let createdDelegation;
  context.mock.method(PlatformDelegation, 'create', async (document) => { createdDelegation = document; return document; });
  context.mock.method(PlatformDelegation, 'findById', () => ({
    select() { return this; },
    populate() { return this; },
    lean: async () => ({ _id: delegationId, firebaseUid: 'existing-firebase-uid', userId: existingUserId, roleKey: 'staff', status: 'active', companyIds: [{ _id: companyId, name: 'Assigned shop' }] }),
  }));
  context.mock.getter(Object.getPrototypeOf(firebaseAdmin), 'auth', () => () => { throw new Error('Firebase Admin must not be called for an existing GoOn account'); });

  const handler = adminRoute(context, 'post', '/delegations');
  const res = response();
  await handler({ user: { uid: 'admin-firebase-uid' }, body: { name: 'Existing User', email: 'existing@example.test', roleKey: 'staff', companyIds: [companyId] } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(createdDelegation.firebaseUid, 'existing-firebase-uid');
  assert.equal(createdDelegation.userId, existingUserId);
  assert.equal(res.body.data.pendingActivation, false);
  assert.equal(res.body.setup, undefined);
  assert.deepEqual(events.map((event) => event.action), ['delegation.create_attempt', 'delegation.create']);
});

test('delegation creation stores a pending invitation when Firebase Admin is unavailable', async (context) => {
  const events = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });
  context.mock.method(User, 'findOne', (filter) => userQuery(filter, null));
  context.mock.method(Company, 'find', () => ({ select() { return this; }, lean: async () => [{ _id: companyId }] }));
  context.mock.method(PlatformDelegation, 'exists', async () => null);
  let createdDelegation;
  context.mock.method(PlatformDelegation, 'create', async (document) => { createdDelegation = document; return document; });
  context.mock.method(PlatformDelegation, 'findById', () => ({
    select() { return this; },
    populate() { return this; },
    lean: async () => ({ _id: delegationId, firebaseUid: createdDelegation.firebaseUid, roleKey: 'manager', status: 'active', companyIds: [{ _id: companyId, name: 'Assigned shop' }] }),
  }));
  const authClient = {
    async getUserByEmail() { throw Object.assign(new Error('Could not load the default credentials'), { code: 'app/invalid-credential' }); },
  };
  context.mock.getter(Object.getPrototypeOf(firebaseAdmin), 'auth', () => () => authClient);

  const handler = adminRoute(context, 'post', '/delegations');
  const res = response();
  await handler({ user: { uid: 'admin-firebase-uid' }, body: { name: 'Pending Manager', email: 'Pending@Example.test', roleKey: 'manager', companyIds: [companyId] } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(createdDelegation.firebaseUid, 'pending:pending@example.test');
  assert.equal(createdDelegation.userId, undefined);
  assert.equal(res.body.data.pendingActivation, true);
  assert.equal(res.body.setup.pending, true);
  assert.match(res.body.setup.message, /pending@example\.test/);
  assert.deepEqual(events.map((event) => event.action), ['delegation.create_attempt', 'delegation.create']);
});

test('a pending invitation binds to the GoOn account on first authenticated access', async (context) => {
  const pending = {
    _id: delegationId,
    firebaseUid: 'pending:new@example.test',
    name: 'New Manager',
    email: 'new@example.test',
    roleKey: 'manager',
    companyIds: [companyId],
    status: 'active',
  };
  context.mock.method(PlatformDelegation, 'findOne', (filter) => ({
    select() { return this; },
    lean: async () => (filter.firebaseUid === 'pending:new@example.test' ? pending : null),
  }));
  context.mock.method(PlatformDelegation, 'exists', async () => null);
  let update;
  context.mock.method(PlatformDelegation, 'findOneAndUpdate', (filter, patch) => {
    update = { filter, patch };
    return {
      select() { return this; },
      lean: async () => ({ ...pending, ...patch.$set }),
    };
  });
  context.mock.method(User, 'findOne', () => ({ select: async () => null }));
  let createdUser;
  context.mock.method(User, 'create', async (document) => { createdUser = document; return { ...document, _id: 'new-user-id' }; });

  const bound = await delegationService.findActiveDelegation('new-firebase-uid', 'New@Example.test');

  assert.equal(createdUser.firebaseUid, 'new-firebase-uid');
  assert.equal(createdUser.email, 'new@example.test');
  assert.equal(update.patch.$set.firebaseUid, 'new-firebase-uid');
  assert.equal(update.patch.$set.userId, 'new-user-id');
  assert.equal(bound.firebaseUid, 'new-firebase-uid');
  assert.equal(bound.roleKey, 'manager');
});

test('setup link can be generated for an active delegation and is audited', async (context) => {
  const events = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });
  context.mock.method(User, 'findOne', (filter) => userQuery(filter, null));
  const delegation = {
    _id: delegationId,
    firebaseUid: 'delegate-uid',
    userId: targetUserId,
    name: 'Team Manager',
    email: 'manager@example.test',
    roleKey: 'manager',
    companyIds: [companyId],
    status: 'active',
  };
  let lookupCount = 0;
  context.mock.method(PlatformDelegation, 'findById', () => {
    lookupCount += 1;
    if (lookupCount === 1) return Promise.resolve(delegation);
    return {
      select() { return this; },
      populate() { return this; },
      lean: async () => ({ ...delegation, companyIds: [{ _id: companyId, name: 'Assigned shop' }] }),
    };
  });
  const authClient = {
    async generatePasswordResetLink(email) { assert.equal(email, 'manager@example.test'); return 'https://firebase.example/reset'; },
  };
  context.mock.getter(Object.getPrototypeOf(firebaseAdmin), 'auth', () => () => authClient);

  const handler = adminRoute(context, 'post', '/delegations/:delegationId/setup-link');
  const res = response();
  await handler({ user: { uid: 'admin-firebase-uid' }, params: { delegationId }, body: {} }, res);

  assert.equal(res.body.success, true);
  assert.equal(res.body.setup.resetLink, 'https://firebase.example/reset');
  assert.deepEqual(events.map((event) => event.action), ['delegation.setup_link']);
});

test('delegation management routes remain behind the Super Admin middleware', () => {
  const router = require('../routes/adminRoutes');
  const guard = router.stack.findIndex((layer) => layer.handle === superAdminMiddleware);
  assert.ok(guard >= 0);
  for (const routePath of ['/delegations', '/delegations/:delegationId', '/delegations/:delegationId/setup-link']) {
    const index = router.stack.findIndex((layer) => layer.route?.path === routePath);
    assert.ok(index > guard);
  }
});