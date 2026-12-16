const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const Company = require('../models/company');
const Employee = require('../models/Employee');

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    set() { return this; },
  };
}

function loadHandler(context) {
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  context.after(() => { delete require.cache[routePath]; });
  const router = require(routePath);
  const layer = router.stack.find((entry) => entry.route?.path === '/live-users');
  return layer.route.stack.at(-1).handle;
}

test('live users endpoint returns presence counts and sanitized online users', async (context) => {
  const now = Date.now();
  const counts = [100, 4, 12, 40, 70, 90, 3, 9, 25, 2];
  let countIndex = 0;
  const countFilters = [];
  context.mock.method(User, 'countDocuments', async (filter) => {
    countFilters.push(filter);
    return counts[countIndex++];
  });
  const onlineUser = {
    _id: '507f1f77bcf86cd799439021',
    firebaseUid: 'secret-firebase-uid',
    name: 'Ada Lovelace',
    email: 'ada@example.test',
    phone: '+33600000000',
    avatar: '',
    language: 'fr',
    lastActiveAt: new Date(now - 2 * 60 * 1000),
    createdAt: new Date(now - 10 * 24 * 60 * 60 * 1000),
    adminAccessStatus: undefined,
  };
  const query = {
    select(fields) {
      assert.match(String(fields), /phone/);
      assert.match(String(fields), /firebaseUid/);
      return this;
    },
    sort() { return this; },
    limit() { return this; },
    lean: async () => [onlineUser],
  };
  context.mock.method(User, 'find', (filter) => {
    assert.ok(filter.lastActiveAt.$gte instanceof Date);
    return query;
  });
  context.mock.method(User, 'aggregate', async () => [
    { _id: 'fr', count: 60 },
    { _id: null, count: 10 },
  ]);
  context.mock.method(Company, 'find', (filter) => {
    assert.deepEqual(filter.ownerId.$in, [onlineUser._id]);
    return {
      select() { return this; },
      lean: async () => [{ _id: '507f1f77bcf86cd799439099', ownerId: onlineUser._id }],
    };
  });
  context.mock.method(Employee, 'find', () => ({
    select() { return this; },
    lean: async () => [{ userId: onlineUser._id, companyId: '507f1f77bcf86cd799439100' }],
  }));

  const handler = loadHandler(context);
  const res = response();
  await handler({ query: {} }, res);

  assert.equal(res.statusCode, undefined);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.onlineWindowMinutes, 5);
  assert.equal(res.body.data.refreshSeconds, 15);
  assert.deepEqual(res.body.data.stats, {
    online: 4,
    lastHour: 12,
    last24h: 40,
    last7d: 70,
    last30d: 90,
    totalUsers: 100,
    newToday: 3,
    new7d: 9,
    new30d: 25,
    suspendedTotal: 2,
  });
  assert.equal(countFilters.length, 10);
  assert.equal(countFilters[9].adminAccessStatus, 'suspended');
  assert.ok(countFilters[1].lastActiveAt.$gte instanceof Date);
  assert.ok(countFilters[6].createdAt.$gte instanceof Date);
  assert.equal(res.body.data.onlineUsers.length, 1);
  assert.equal(res.body.data.onlineUsers[0].name, 'Ada Lovelace');
  assert.equal(res.body.data.onlineUsers[0].phone, '+33600000000');
  assert.equal(res.body.data.onlineUsers[0].businessCount, 2);
  assert.equal(res.body.data.onlineUsers[0].isSuperAdmin, false);
  assert.equal(res.body.data.onlineUsers[0].adminAccessStatus, 'active');
  assert.equal('firebaseUid' in res.body.data.onlineUsers[0], false);
  assert.deepEqual(res.body.data.languages, [
    { language: 'fr', count: 60 },
    { language: 'unknown', count: 10 },
  ]);
});

test('live users endpoint returns a server error without leaking details', async (context) => {
  context.mock.method(User, 'countDocuments', async () => { throw new Error('database offline'); });
  const handler = loadHandler(context);
  const res = response();
  await handler({ query: {} }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.error, 'Impossible de charger les utilisateurs connectés.');
});
