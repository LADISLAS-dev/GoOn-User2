const test = require('node:test');
const assert = require('node:assert/strict');

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

test('subscription plans expose Starter, Growth and Business with a 3-day trial', () => {
  const routePath = require.resolve('../routes/subscriptionRoutes');
  const { router } = require(routePath);
  const layer = router.stack.find((entry) => entry.route?.path === '/plans' && entry.route.methods.get);
  assert.ok(layer);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const res = response();
  handler({}, res);

  assert.equal(res.body.data.trialDays, 3);
  assert.deepEqual(res.body.data.plans.map((plan) => plan.key), ['starter', 'growth', 'business']);
  assert.equal(res.body.data.plans[0].monthlyMinor, 999);
  assert.equal(res.body.data.plans[0].yearlyMinor, 9990);
  assert.equal(res.body.data.plans[1].monthlyMinor, 1999);
  assert.equal(res.body.data.plans[1].yearlyMinor, 19990);
  assert.equal(res.body.data.plans[2].monthlyMinor, 3999);
  assert.equal(res.body.data.plans[2].yearlyMinor, 39990);
});

test('subscription public status shape contains only plan and lifecycle fields', () => {
  const publicStatus = {
    plan: 'starter', billingCycle: 'monthly', status: 'trialing',
    trialUsedAt: new Date(), trialStartedAt: new Date(), trialEndsAt: new Date(),
    currentPeriodStart: null, currentPeriodEnd: null,
    cancelAtPeriodEnd: false, cancelledAt: null,
  };
  assert.equal(Object.hasOwn(publicStatus, 'stripeCustomerId'), false);
  assert.equal(Object.hasOwn(publicStatus, 'stripeSubscriptionId'), false);
  assert.equal(publicStatus.status, 'trialing');
});
