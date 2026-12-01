const test = require('node:test');
const assert = require('node:assert/strict');
const Banner = require('../models/Banner');
const User = require('../models/User');
const PublicationView = require('../models/PublicationView');

const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });

test('banner views count unique signed-in visitors and exclude the owner', async (context) => {
  const bannerId = '507f1f77bcf86cd799439011';
  let userId = 'visitor';
  let recorded = false;
  context.mock.method(User, 'findOne', async () => ({ _id: userId }));
  context.mock.method(Banner, 'findOne', () => ({ select() { return this; }, async lean() { return { _id: bannerId, ownerId: 'owner' }; } }));
  const update = context.mock.method(PublicationView, 'updateOne', async () => { const upsertedCount = recorded ? 0 : 1; recorded = true; return { upsertedCount }; });
  const router = require('../routes/bannerRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:id/view').route;
  const handler = route.stack[route.stack.length - 1].handle;
  const req = { user: { uid: 'user' }, params: { id: bannerId } };
  const first = response();
  await handler(req, first);
  const again = response();
  await handler(req, again);
  userId = 'owner';
  const own = response();
  await handler(req, own);
  assert.equal(first.body.counted, true);
  assert.equal(again.body.counted, false);
  assert.equal(own.body.counted, false);
  assert.equal(update.mock.callCount(), 2);
});

test('banner view totals are scoped to the current owner', async (context) => {
  const bannerId = '507f1f77bcf86cd799439011';
  const ownerId = '507f1f77bcf86cd799439012';
  context.mock.method(User, 'findOne', async () => ({ _id: ownerId }));
  let bannerFilter;
  context.mock.method(Banner, 'find', (filter) => { bannerFilter = filter; return { select() { return this; }, async lean() { return [{ _id: bannerId }]; } }; });
  let pipeline;
  context.mock.method(PublicationView, 'aggregate', async (input) => { pipeline = input; return [{ _id: bannerId, count: 4 }]; });
  const router = require('../routes/bannerRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/mine/view-counts').route;
  const handler = route.stack[route.stack.length - 1].handle;
  const res = response();
  await handler({ user: { uid: 'owner' } }, res);
  assert.deepEqual(bannerFilter, { ownerId });
  assert.equal(pipeline[0].$match.ownerId, ownerId);
  assert.equal(res.body.data[0].viewCount, 4);
});

test('deleting a banner removes its view records', async (context) => {
  const bannerId = '507f1f77bcf86cd799439011';
  const ownerId = '507f1f77bcf86cd799439012';
  context.mock.method(User, 'findOne', async () => ({ _id: ownerId }));
  context.mock.method(Banner, 'findById', async () => ({ _id: bannerId, ownerId }));
  const removeViews = context.mock.method(PublicationView, 'deleteMany', async () => ({}));
  context.mock.method(Banner, 'deleteOne', async () => ({}));
  const router = require('../routes/bannerRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:id' && layer.route.methods.delete).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const res = response();
  await handler({ user: { uid: 'owner' }, params: { id: bannerId } }, res);
  assert.equal(res.body.success, true);
  assert.deepEqual(removeViews.mock.calls[0].arguments[0], { kind: 'banner', publicationId: bannerId });
});