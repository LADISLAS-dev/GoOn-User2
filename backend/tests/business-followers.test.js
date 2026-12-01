const test = require('node:test');
const assert = require('node:assert/strict');
const BusinessFollower = require('../models/BusinessFollower');
const Company = require('../models/company');
const User = require('../models/User');
const { businessEventEngine } = require('../services/businessEventEngine');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.lean = () => promise;
  return promise;
}

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

test('business follow is idempotent, hides follower identities, and emits lifecycle events', async (context) => {
  const company = { _id: '507f1f77bcf86cd799439011', ownerId: '507f191e810c19729de860ec', setupStatus: 'ready' };
  const userId = '507f191e810c19729de860ed';
  let relation = null;
  const events = [];
  context.mock.method(Company, 'findById', () => query(company));
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(BusinessFollower, 'exists', async () => Boolean(relation));
  context.mock.method(BusinessFollower, 'countDocuments', async () => Number(Boolean(relation)));
  context.mock.method(BusinessFollower, 'findOne', () => query(relation));
  context.mock.method(BusinessFollower, 'findOneAndUpdate', (filter, update) => {
    if (!relation) return query(null);
    relation = { ...relation, ...update.$set };
    return query(relation);
  });
  context.mock.method(BusinessFollower, 'create', async (values) => { relation = { _id: 'follow-1', notificationsEnabled: true, ...values }; return relation; });
  context.mock.method(BusinessFollower, 'findOneAndDelete', async () => { const previous = relation; relation = null; return previous; });
  context.mock.method(businessEventEngine, 'publish', async (event) => { events.push(event); return event; });

  const router = require('../routes/companyRoutes');
  const getRoute = router.stack.find((layer) => layer.route?.path === '/:id/follow-status' && layer.route.methods.get).route;
  const patchNotificationsRoute = router.stack.find((layer) => layer.route?.path === '/:id/follow-notifications' && layer.route.methods.patch).route;
  const putRoute = router.stack.find((layer) => layer.route?.path === '/:id/follow' && layer.route.methods.put).route;
  const deleteRoute = router.stack.find((layer) => layer.route?.path === '/:id/follow' && layer.route.methods.delete).route;
  const handler = (route) => route.stack[route.stack.length - 1].handle;
  const request = { user: { uid: 'user-firebase' }, params: { id: company._id } };

  const initial = response();
  await handler(getRoute)(request, initial);
  assert.deepEqual(initial.body, { success: true, following: false, followerCount: 0, notificationsEnabled: false });

  const followed = response();
  await handler(putRoute)(request, followed);
  assert.deepEqual(followed.body, { success: true, following: true, followerCount: 1, notificationsEnabled: true });
  const followedAgain = response();
  await handler(putRoute)(request, followedAgain);
  assert.equal(events.filter((event) => event.eventType === 'USER_FOLLOWED_BUSINESS').length, 1);

  const muted = response();
  await handler(patchNotificationsRoute)({ ...request, body: { enabled: false } }, muted);
  assert.deepEqual(muted.body, { success: true, following: true, notificationsEnabled: false });

  const unfollowed = response();
  await handler(deleteRoute)(request, unfollowed);
  assert.deepEqual(unfollowed.body, { success: true, following: false, followerCount: 0 });
  assert.deepEqual(events.map((event) => event.eventType), ['USER_FOLLOWED_BUSINESS', 'USER_MUTED_BUSINESS', 'USER_UNFOLLOWED_BUSINESS']);
});
