const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const audit = require('../services/auditLogService');

const actorId = '507f1f77bcf86cd799439021';
const targetId = '507f1f77bcf86cd799439022';

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

function loadHandler(context) {
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  context.after(() => { delete require.cache[routePath]; });
  const router = require(routePath);
  const layer = router.stack.find((entry) => entry.route?.path === '/users/:userId/access');
  return layer.route.stack.at(-1).handle;
}

function request(body, userId = targetId) {
  return { params: { userId }, user: { uid: 'admin-firebase' }, body, get: () => '' };
}

test('user access update rejects invalid status and short reason before database access', async (context) => {
  const findOne = context.mock.method(User, 'findOne', () => { throw new Error('must not read actor'); });
  const handler = loadHandler(context);
  const res = response();
  await handler(request({ status: 'deleted', reason: 'Valid reason text' }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(findOne.mock.callCount(), 0);

  const resShort = response();
  await handler(request({ status: 'suspended', reason: 'short' }), resShort);
  assert.equal(resShort.statusCode, 400);
  assert.equal(findOne.mock.callCount(), 0);
});

test('user access update refuses to suspend the current administrator', async (context) => {
  process.env.SUPER_ADMIN_UIDS = '';
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(User, 'findById', () => ({
    select: () => ({ lean: async () => ({ _id: actorId, firebaseUid: 'admin-firebase', adminAccessStatus: 'active' }) }),
  }));
  const update = context.mock.method(User, 'findByIdAndUpdate', () => { throw new Error('must not update'); });
  const handler = loadHandler(context);
  const res = response();
  await handler(request({ status: 'suspended', reason: 'Valid reason text' }, actorId), res);
  assert.equal(res.statusCode, 400);
  assert.equal(update.mock.callCount(), 0);
});

test('user access update suspends another account and records an audit entry', async (context) => {
  const previousEnv = process.env.SUPER_ADMIN_UIDS;
  process.env.SUPER_ADMIN_UIDS = '';
  context.after(() => {
    if (previousEnv === undefined) delete process.env.SUPER_ADMIN_UIDS;
    else process.env.SUPER_ADMIN_UIDS = previousEnv;
  });
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(User, 'findById', () => ({
    select: () => ({ lean: async () => ({ _id: targetId, name: 'Target', email: 'target@example.test', firebaseUid: 'firebase-target', adminAccessStatus: 'active' }) }),
  }));
  let updatePatch;
  context.mock.method(User, 'findByIdAndUpdate', (filter, patch) => {
    updatePatch = patch;
    return {
      select: () => ({
        populate: () => ({
          lean: async () => ({
            _id: targetId,
            name: 'Target',
            email: 'target@example.test',
            ...patch.$set,
            adminAccessChangedBy: { _id: actorId, name: 'Admin' },
          }),
        }),
      }),
    };
  });
  const events = [];
  context.mock.method(audit, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });
  const handler = loadHandler(context);
  const res = response();
  await handler(request({ status: 'suspended', reason: 'Repeated policy violations' }), res);
  assert.equal(res.statusCode, undefined);
  assert.equal(res.body.success, true);
  assert.equal(updatePatch.$set.adminAccessStatus, 'suspended');
  assert.equal(res.body.data.adminAccessStatus, 'suspended');
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'user.access.update');
  assert.equal(events[0].entityId, targetId);
  assert.equal(events[0].changedFields[0], 'adminAccessStatus');
});
