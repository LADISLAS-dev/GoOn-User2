const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const CompanySubscription = require('../models/CompanySubscription');
const AccountSubscription = require('../models/AccountSubscription');
const assistance = require('../services/adminAssistanceService');

const targetId = '507f1f77bcf86cd799439011';
const actorId = '507f1f77bcf86cd799439012';

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

test('subscription cancellation refuses an invalid assistance session before Stripe or database mutation', async (context) => {
  const previousStripeKey = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = 'test-key';
  context.after(() => {
    if (previousStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = previousStripeKey;
    delete require.cache[require.resolve('../routes/adminRoutes')];
  });
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(assistance, 'findActiveAssistanceSession', async () => null);
  const findCompanySubscription = context.mock.method(CompanySubscription, 'findOne', () => { throw new Error('must not fetch or update a subscription'); });
  const findAccountSubscription = context.mock.method(AccountSubscription, 'findOne', () => { throw new Error('must not fetch or update a subscription'); });
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/subscriptions/:targetType/:targetId/:action').route;
  const handler = route.stack.at(-1).handle;
  const res = response();
  await handler({
    params: { targetType: 'company', targetId, action: 'cancel' },
    body: {},
    user: { uid: 'admin-firebase-uid' },
    get: () => 'expired-session',
  }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(findCompanySubscription.mock.callCount(), 0);
  assert.equal(findAccountSubscription.mock.callCount(), 0);
});

test('subscription listing omits Stripe identifiers for both target types', async (context) => {
  const query = (document) => ({
    select() { return this; },
    populate() { return this; },
    sort() { return this; },
    limit() { return this; },
    lean: async () => [document],
  });
  context.mock.method(CompanySubscription, 'find', () => query({
    _id: 'company-subscription-id',
    companyId: { _id: targetId, name: 'Boutique GoOn' },
    ownerId: { name: 'Owner', email: 'owner@example.test' },
    plan: 'growth', status: 'active', stripeSubscriptionId: 'sub_company_secret',
  }));
  context.mock.method(AccountSubscription, 'find', () => query({
    _id: 'account-subscription-id',
    userId: { _id: actorId, name: 'Customer', email: 'customer@example.test' },
    plan: 'starter', status: 'active', stripeSubscriptionId: 'sub_user_secret',
  }));
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  context.after(() => delete require.cache[routePath]);
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/subscriptions' && layer.route.methods.get).route;
  const handler = route.stack.at(-1).handle;
  const res = response();
  await handler({}, res);

  assert.equal(res.body.data.length, 2);
  assert.deepEqual(res.body.data.map((item) => item.stripeManaged), [true, true]);
  assert.equal(JSON.stringify(res.body).includes('sub_company_secret'), false);
  assert.equal(JSON.stringify(res.body).includes('sub_user_secret'), false);
});
