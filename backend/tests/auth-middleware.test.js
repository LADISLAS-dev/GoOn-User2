const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup({ verificationError, userRecord = {}, deletedMarker = null, env = {} } = {}) {
  const calls = [];
  const query = (value) => ({ select() { return this; }, lean: async () => value });
  const modules = {
    '../services/firebaseAdmin': { auth: () => ({ verifyIdToken: async (token, checkRevoked) => {
      calls.push({ token, checkRevoked });
      if (verificationError) throw verificationError;
      return { uid: 'verified-user', email: 'user@example.test' };
    } }) },
    '../models/User': { findOneAndUpdate: () => query(userRecord) },
    '../models/DeletedAccount': { findOne: () => query(deletedMarker) },
    '../services/growthReferralRewardService': { recordInviteeActivity: async () => null },
    crypto: require('node:crypto'),
  };
  const moduleUnderTest = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../middleware/authMiddleware.js'), 'utf8');
  vm.runInNewContext(source, {
    module: moduleUnderTest,
    exports: moduleUnderTest.exports,
    process: { env },
    console,
    require: (name) => {
      assert.ok(name in modules, `Unexpected dependency: ${name}`);
      return modules[name];
    },
  });
  const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let nextCalls = 0;
  return { middleware: moduleUnderTest.exports, calls, res, next: () => { nextCalls += 1; }, nextCalls: () => nextCalls };
}

for (const authorization of [undefined, '', 'Basic example', 'Bearer', 'Bearer one two', ['Bearer token']]) {
  test(`invalid authorization is rejected before token verification: ${JSON.stringify(authorization)}`, async () => {
    const context = setup();
    await context.middleware({ headers: { authorization } }, context.res, context.next);
    assert.equal(context.res.statusCode, 401);
    assert.equal(context.calls.length, 0);
    assert.equal(context.nextCalls(), 0);
  });
}

test('valid Bearer token is verified and identity comes from Firebase, not client fields', async () => {
  const context = setup();
  const req = { headers: { authorization: 'Bearer test-token' }, user: { uid: 'forged-user' }, body: { firebaseUid: 'forged-user', role: 'owner' } };
  await context.middleware(req, context.res, context.next);
  assert.deepEqual(context.calls, [{ token: 'test-token', checkRevoked: false }]);
  assert.equal(req.user.uid, 'verified-user');
  assert.equal(context.nextCalls(), 1);
});

test('Firebase token revocation checks can be enabled explicitly', async () => {
  const context = setup({ env: { FIREBASE_CHECK_REVOKED_TOKENS: 'true' } });
  await context.middleware({ headers: { authorization: 'Bearer test-token' } }, context.res, context.next);
  assert.deepEqual(context.calls, [{ token: 'test-token', checkRevoked: true }]);
  assert.equal(context.nextCalls(), 1);
});

for (const code of ['auth/id-token-revoked', 'auth/id-token-expired', 'auth/user-disabled', 'auth/argument-error']) {
  test(`Firebase authentication failure is denied without leaking internal details: ${code}`, async () => {
    const error = Object.assign(new Error('Internal Firebase diagnostic not for clients'), { code });
    const context = setup({ verificationError: error, env: { FIREBASE_CHECK_REVOKED_TOKENS: 'true' } });
    await context.middleware({ headers: { authorization: 'Bearer test-token' } }, context.res, context.next);
    assert.equal(context.res.statusCode, 401);
    assert.equal(context.res.body.error, 'Invalid token');
    assert.equal('details' in context.res.body, false);
    assert.equal(context.nextCalls(), 0);
  });
}

test('suspended account remains blocked even with a valid token', async () => {
  const context = setup({ userRecord: { adminAccessStatus: 'suspended' } });
  await context.middleware({ headers: { authorization: 'Bearer test-token' } }, context.res, context.next);
  assert.equal(context.res.statusCode, 403);
  assert.equal(context.res.body.code, 'ACCOUNT_SUSPENDED');
  assert.equal(context.nextCalls(), 0);
});

test('deleted account remains blocked even with a valid token', async () => {
  const context = setup({ deletedMarker: { firebaseDeletedAt: new Date() } });
  await context.middleware({ headers: { authorization: 'Bearer test-token' } }, context.res, context.next);
  assert.equal(context.res.statusCode, 403);
  assert.equal(context.res.body.code, 'ACCOUNT_DELETED');
  assert.equal(context.nextCalls(), 0);
});

for (const code of ['app/invalid-credential', 'auth/insufficient-permission', 'auth/internal-error', 'ECONNRESET']) {
  test(`verification infrastructure failures deny access without misclassifying the user: ${code}`, async () => {
    const error = Object.assign(new Error('Internal configuration information must not be exposed'), { code });
    const context = setup({ verificationError: error, env: { FIREBASE_CHECK_REVOKED_TOKENS: 'true' } });
    await context.middleware({ headers: { authorization: 'Bearer test-token' } }, context.res, context.next);
    assert.equal(context.res.statusCode, 503);
    assert.equal(context.res.body.error, 'Authentication temporarily unavailable');
    assert.equal('details' in context.res.body, false);
    assert.equal(context.nextCalls(), 0);
  });
}