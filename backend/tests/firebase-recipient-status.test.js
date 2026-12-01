const test = require('node:test');
const assert = require('node:assert/strict');
const { getFirebaseRecipientStatuses } = require('../services/firebaseRecipientStatusService');

test('local projectId-only Firebase can use stored recipients after invalid-credential', async () => {
  const result = await getFirebaseRecipientStatuses({
    async getUsers() { throw Object.assign(new Error('Invalid credential'), { code: 'app/invalid-credential' }); },
  }, ['uid-1', 'uid-2', 'uid-1'], { allowUnverifiedLocal: true });

  assert.deepEqual(result, {
    users: [{ uid: 'uid-1', disabled: false }, { uid: 'uid-2', disabled: false }],
    notFoundUids: [],
    verificationSkipped: true,
  });
});

test('production Firebase credential errors remain strict', async () => {
  await assert.rejects(getFirebaseRecipientStatuses({
    async getUsers() { throw Object.assign(new Error('Invalid credential'), { code: 'app/invalid-credential' }); },
  }, ['uid-1'], { allowUnverifiedLocal: false }), /Invalid credential/);
});

test('valid Firebase account status remains authoritative', async () => {
  const result = await getFirebaseRecipientStatuses({
    async getUsers() { return { users: [{ uid: 'uid-1', disabled: false }], notFound: [{ uid: 'uid-2' }] }; },
  }, ['uid-1', 'uid-2']);
  assert.deepEqual(result, {
    users: [{ uid: 'uid-1', disabled: false }],
    notFoundUids: ['uid-2'],
    verificationSkipped: false,
  });
});