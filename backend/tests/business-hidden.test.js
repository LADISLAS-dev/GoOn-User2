const test = require('node:test');
const assert = require('node:assert/strict');
const BusinessFollower = require('../models/BusinessFollower');
const UserHiddenBusiness = require('../models/UserHiddenBusiness');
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

test('business hide is idempotent and can be reversed without changing follow state', async (context) => {
  const companyId = '507f1f77bcf86cd799439011';
  const userId = '507f191e810c19729de860ed';
  let hidden = null;
  const events = [];
  context.mock.method(Company, 'findById', () => query({ _id: companyId, ownerId: '507f191e810c19729de860ec', setupStatus: 'ready' }));
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(UserHiddenBusiness, 'findOne', () => query(hidden));
  context.mock.method(UserHiddenBusiness, 'create', async (input) => { hidden = { _id: 'hidden-1', ...input }; return hidden; });
  context.mock.method(UserHiddenBusiness, 'findOneAndDelete', async () => { const previous = hidden; hidden = null; return previous; });
  context.mock.method(BusinessFollower, 'findOne', () => query(null));
  context.mock.method(BusinessFollower, 'countDocuments', async () => 0);
  context.mock.method(businessEventEngine, 'publish', async (event) => { events.push(event); return event; });

  const router = require('../routes/companyRoutes');
  const hideRoute = router.stack.find((layer) => layer.route?.path === '/:id/hide' && layer.route.methods.put).route;
  const unhideRoute = router.stack.find((layer) => layer.route?.path === '/:id/hide' && layer.route.methods.delete).route;
  const handler = (route) => route.stack[route.stack.length - 1].handle;
  const request = { user: { uid: 'user-firebase' }, params: { id: companyId } };

  const firstHide = response();
  await handler(hideRoute)(request, firstHide);
  const duplicateHide = response();
  await handler(hideRoute)(request, duplicateHide);
  assert.deepEqual(firstHide.body, { success: true, hidden: true });
  assert.deepEqual(duplicateHide.body, { success: true, hidden: true });
  assert.equal(events.filter((event) => event.eventType === 'USER_HID_BUSINESS').length, 1);

  const unhide = response();
  await handler(unhideRoute)(request, unhide);
  assert.deepEqual(unhide.body, { success: true, hidden: false });
  assert.equal(events.filter((event) => event.eventType === 'USER_UNHID_BUSINESS').length, 1);
  assert.equal(await BusinessFollower.findOne({ companyId, userId }), null);
});