const test = require('node:test');
const assert = require('node:assert/strict');
const authMiddleware = require('../middleware/authMiddleware');
const router = require('../routes/mediaRoutes');

test('media upload creation, completion, and status routes require Firebase authentication', () => {
  const protectedRoutes = [
    { path: '/upload-intents', method: 'post' },
    { path: '/:assetId/complete', method: 'post' },
    { path: '/:assetId', method: 'get' },
  ];

  for (const expected of protectedRoutes) {
    const layer = router.stack.find((entry) => entry.route?.path === expected.path && entry.route.methods[expected.method]);
    assert.ok(layer, `Missing ${expected.method.toUpperCase()} ${expected.path}`);
    assert.equal(layer.route.stack[0].handle, authMiddleware, `${expected.method.toUpperCase()} ${expected.path} must authenticate first`);
  }
});

test('public delivery is a read-only route guarded by READY/public lookup in the service', () => {
  const layer = router.stack.find((entry) => entry.route?.path === '/:assetId/delivery' && entry.route.methods.get);
  assert.ok(layer);
  assert.equal(layer.route.stack.length, 1);
  assert.match(String(layer.route.stack[0].handle), /getPublicDelivery/);
});
