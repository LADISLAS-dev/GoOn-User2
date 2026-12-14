const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const { processUserDigest, digestTick } = require('../services/notificationDigestService');

function makeStore() {
  const user = {
    _id: 'receiver-1', language: 'en', expoPushToken: 'ExpoPushToken[receiver]',
    notificationPreferences: { masterEnabled: true, digestEnabled: true, digestIntervalHours: 4 },
  };
  const records = [{ _id: 'notification-1', receiverId: user._id, type: 'message', deliveryState: 'digest_queued', digestSentAt: null }];
  const query = (value) => {
    const promise = Promise.resolve(value);
    promise.select = () => promise;
    return promise;
  };
  const users = {
    findOneAndUpdate(filter, update) {
      const lease = user.notificationDigestLease;
      if (filter['notificationDigestLease.state']) {
        if (!lease || !['sending', 'recovering'].includes(lease.state) || lease.expiresAt > filter['notificationDigestLease.expiresAt'].$lte) return query(null);
        lease.token = update.$set['notificationDigestLease.token'];
        lease.state = 'recovering';
        lease.expiresAt = update.$set['notificationDigestLease.expiresAt'];
        return query(user);
      }
      if (!user.notificationPreferences.digestEnabled || !user.notificationPreferences.masterEnabled) return query(null);
      if (lease && !(lease.state === 'claimed' && lease.expiresAt <= filter.$or[2]['notificationDigestLease.expiresAt'].$lte)) return query(null);
      user.notificationDigestLease = { ...update.$set.notificationDigestLease };
      return query(user);
    },
    async updateOne(filter, update) {
      const lease = user.notificationDigestLease;
      if (!lease || lease.token !== filter['notificationDigestLease.token'] || lease.state !== filter['notificationDigestLease.state']) return { modifiedCount: 0 };
      if (filter['notificationDigestLease.expiresAt'] && lease.expiresAt <= filter['notificationDigestLease.expiresAt'].$gt) return { modifiedCount: 0 };
      if (update.$set?.['notificationDigestLease.state']) lease.state = update.$set['notificationDigestLease.state'];
      if (update.$set?.['notificationDigestLease.notificationIds']) lease.notificationIds = update.$set['notificationDigestLease.notificationIds'];
      if (update.$set?.['notificationPreferences.digestLastSentAt']) user.notificationPreferences.digestLastSentAt = update.$set['notificationPreferences.digestLastSentAt'];
      if (update.$unset?.notificationDigestLease !== undefined) delete user.notificationDigestLease;
      return { modifiedCount: 1 };
    },
  };
  const notifications = {
    find() {
      const chain = {
        select() { return chain; }, sort() { return chain; }, limit() { return chain; },
        async lean() { return records.filter((record) => record.deliveryState === 'digest_queued').map((record) => ({ ...record })); },
      };
      return chain;
    },
    async updateMany(filter, update) {
      for (const record of records) {
        if (filter._id.$in.includes(record._id) && record.deliveryState === filter.deliveryState) Object.assign(record, update.$set);
      }
    },
  };
  return { user, records, users, notifications };
}

test('only one digest is sent when two instances process the same user', async () => {
  const store = makeStore();
  let releasePush;
  let startedPush;
  const started = new Promise((resolve) => { startedPush = resolve; });
  let sends = 0;
  const sendPush = async () => {
    sends += 1;
    startedPush();
    return new Promise((resolve) => { releasePush = resolve; });
  };
  const first = processUserDigest(store.user, { ...store, sendPush });
  await started;
  await processUserDigest(store.user, { ...store, sendPush });
  assert.equal(sends, 1);
  releasePush({ success: true });
  await first;
  assert.equal(store.records[0].deliveryState, 'digest_sent');
  assert.equal(store.user.notificationDigestLease, undefined);
});

test('ambiguous digest delivery is not automatically resent', async () => {
  const store = makeStore();
  let sends = 0;
  const sendPush = async () => { sends += 1; return { success: false, results: [{ status: 'fulfilled', value: { uncertain: true } }] }; };
  await processUserDigest(store.user, { ...store, sendPush });
  await processUserDigest(store.user, { ...store, sendPush });
  assert.equal(sends, 1);
  assert.equal(store.records[0].deliveryState, 'digest_uncertain');
});

test('digest does not send notifications disabled after they were queued', async () => {
  const store = makeStore();
  store.user.notificationPreferences.allowMessages = false;
  let sends = 0;
  await processUserDigest(store.user, { ...store, sendPush: async () => { sends += 1; return { success: true }; } });
  assert.equal(sends, 0);
  assert.equal(store.records[0].deliveryState, 'failed');
  assert.match(store.records[0].errorMessage, /disabled by user preferences/);
});

test('an interrupted sending lease marks its batch uncertain before processing other work', async () => {
  const store = makeStore();
  store.user.notificationDigestLease = {
    token: 'old-lease', state: 'sending', expiresAt: new Date(0), notificationIds: ['notification-1'],
  };
  let sends = 0;
  await processUserDigest(store.user, { ...store, sendPush: async () => { sends += 1; return { success: true }; } });
  assert.equal(sends, 0);
  assert.equal(store.records[0].deliveryState, 'digest_uncertain');
  assert.equal(store.user.notificationDigestLease, undefined);
});

test('one user failure does not prevent other users from being processed', async (context) => {
  const users = [
    { _id: 'first', notificationPreferences: { masterEnabled: true, digestEnabled: true } },
    { _id: 'second', notificationPreferences: { masterEnabled: true, digestEnabled: true } },
  ];
  context.mock.method(User, 'find', () => ({ select() { return this; }, sort() { return this; }, limit() { return this; }, async lean() { return users; } }));
  const processed = [];
  context.mock.method(User, 'findOneAndUpdate', (filter) => {
    processed.push(filter._id);
    const result = filter._id === 'first' ? Promise.reject(new Error('database issue')) : Promise.resolve(null);
    result.select = () => result;
    return result;
  });
  context.mock.method(console, 'error', () => {});
  await digestTick();
  assert.ok(processed.includes('second'));
});