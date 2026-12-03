const test = require('node:test');
const assert = require('node:assert/strict');
const Banner = require('../models/Banner');
const User = require('../models/User');
const PublicationView = require('../models/PublicationView');
const AuditLog = require('../models/AuditLog');
const auditService = require('../services/auditLogService');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');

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

test('admin banner routes are protected by Super Admin middleware', () => {
  const router = require('../routes/adminRoutes');
  const guard = router.stack.findIndex((layer) => layer.handle === superAdminMiddleware);
  for (const routePath of ['/banners', '/banners/:bannerId']) {
    const matches = router.stack.filter((layer) => layer.route?.path === routePath);
    assert.ok(matches.length > 0);
    assert.ok(matches.every((layer) => router.stack.indexOf(layer) > guard && guard >= 0));
  }
});

test('banner audit events are valid in the platform audit schema', async () => {
  for (const action of ['banner.create_attempt', 'banner.create', 'banner.update_attempt', 'banner.update', 'banner.delete_attempt', 'banner.delete']) {
    const record = auditService.buildAuditLogRecord({}, { scope: 'platform', action, entityType: 'banner', entityId: '507f1f77bcf86cd799439011' });
    await new AuditLog(record).validate();
  }
});

test('admin can modify another owner’s banner and records the action', async (context) => {
  const actorId = '507f1f77bcf86cd799439011';
  const bannerId = '507f1f77bcf86cd799439012';
  const banner = new Banner({ _id: bannerId, ownerId: '507f1f77bcf86cd799439013', title: 'Avant' });
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(Banner, 'findById', async () => banner);
  context.mock.method(banner, 'save', async () => banner);
  const actions = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { actions.push(event.action); return true; });
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  context.after(() => { delete require.cache[routePath]; });
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/banners/:bannerId' && layer.route.methods.patch).route.stack.at(-1).handle;
  const res = response();
  await handler({ user: { uid: 'admin' }, params: { bannerId }, body: { title: 'Après', ownerId: actorId } }, res);
  assert.equal(res.body.data.title, 'Après');
  assert.equal(String(banner.ownerId), '507f1f77bcf86cd799439013');
  assert.deepEqual(actions, ['banner.update_attempt', 'banner.update']);
});

test('admin banner changes fail closed when audit is unavailable', async (context) => {
  const actorId = '507f1f77bcf86cd799439011';
  const bannerId = '507f1f77bcf86cd799439012';
  const banner = new Banner({ _id: bannerId, ownerId: actorId, title: 'Avant' });
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(Banner, 'findById', async () => banner);
  const save = context.mock.method(banner, 'save', async () => banner);
  context.mock.method(auditService, 'logAuditEvent', async () => false);
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  context.after(() => { delete require.cache[routePath]; });
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/banners/:bannerId' && layer.route.methods.patch).route.stack.at(-1).handle;
  const res = response();
  await handler({ user: { uid: 'admin' }, params: { bannerId }, body: { title: 'Après' } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(save.mock.callCount(), 0);
});

test('admin can create a banner and cannot assign a different owner', async (context) => {
  const actorId = '507f1f77bcf86cd799439011';
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(Banner.prototype, 'save', async function () { return this; });
  const actions = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { actions.push(event.action); return true; });
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  context.after(() => { delete require.cache[routePath]; });
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/banners' && layer.route.methods.post).route.stack.at(-1).handle;
  const res = response();
  await handler({ user: { uid: 'admin' }, params: {}, body: { title: 'Nouvelle publicité', ownerId: '507f1f77bcf86cd799439012', sortOrder: 2 } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(String(res.body.data.ownerId), actorId);
  assert.equal(res.body.data.sortOrder, 2);
  assert.deepEqual(actions, ['banner.create_attempt', 'banner.create']);
});

test('public banner listing sorts legacy banners with default order before limiting results', async (context) => {
  let pipeline;
  context.mock.method(Banner, 'aggregate', async (value) => { pipeline = value; return []; });
  context.mock.method(Banner, 'populate', async () => []);
  const router = require('../routes/bannerRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/' && layer.route.methods.get).route.stack.at(-1).handle;
  const res = response();
  await handler({}, res);
  assert.deepEqual(pipeline[1], { $addFields: { sortOrder: { $ifNull: ['$sortOrder', 0] } } });
  assert.equal(pipeline[2].$sort.sortOrder, 1);
  assert.deepEqual(res.body.banners, []);
});

test('admin can delete another owner’s banner and its view counts', async (context) => {
  const actorId = '507f1f77bcf86cd799439011';
  const bannerId = '507f1f77bcf86cd799439012';
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(Banner, 'findById', async () => ({ _id: bannerId, ownerId: 'other-owner' }));
  const removeBanner = context.mock.method(Banner, 'deleteOne', async () => ({}));
  const removeViews = context.mock.method(PublicationView, 'deleteMany', async () => ({}));
  const actions = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { actions.push(event.action); return true; });
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  context.after(() => { delete require.cache[routePath]; });
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/banners/:bannerId' && layer.route.methods.delete).route.stack.at(-1).handle;
  const res = response();
  await handler({ user: { uid: 'admin' }, params: { bannerId } }, res);
  assert.equal(res.body.success, true);
  assert.equal(removeBanner.mock.callCount(), 1);
  assert.deepEqual(removeViews.mock.calls[0].arguments[0], { kind: 'banner', publicationId: bannerId });
  assert.deepEqual(actions, ['banner.delete_attempt', 'banner.delete']);
});