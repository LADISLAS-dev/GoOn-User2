const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User');
const DeletedAccount = require('../models/DeletedAccount');
const MediaAsset = require('../models/MediaAsset');
const router = require('../routes/userRoutes');

function query(value) {
  return { select() { return this; }, lean: async () => value };
}

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

test('profile update rejects a media asset that is not READY and owned by the authenticated user', async (context) => {
  const userId = new mongoose.Types.ObjectId();
  const assetId = new mongoose.Types.ObjectId();
  const user = { _id: userId, name: 'User', email: 'user@example.test', save: async () => { throw new Error('Must not save an invalid asset reference'); } };
  context.mock.method(DeletedAccount, 'findOne', () => query(null));
  context.mock.method(User, 'findOne', async (filter) => filter.firebaseUid === 'verified-firebase-uid' ? user : null);
  let mediaQuery;
  context.mock.method(MediaAsset, 'findOne', (filter) => { mediaQuery = filter; return query(null); });

  const layer = router.stack.find((entry) => entry.route?.path === '/profile' && entry.route.methods.patch);
  assert.ok(layer);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const res = response();
  await handler({
    user: { uid: 'verified-firebase-uid', email: 'user@example.test' },
    body: { name: 'User', email: 'user@example.test', avatarMediaAssetId: String(assetId) },
  }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(mediaQuery._id, String(assetId));
  assert.equal(String(mediaQuery.ownerId), String(userId));
  assert.equal(String(mediaQuery.uploadedBy), String(userId));
  assert.equal(mediaQuery.status, 'READY');
  assert.equal(mediaQuery.visibility, 'public');
});
