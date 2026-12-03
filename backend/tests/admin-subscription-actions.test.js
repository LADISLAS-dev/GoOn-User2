const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const CompanySubscription = require('../models/CompanySubscription');
const AccountSubscription = require('../models/AccountSubscription');
const assistance = require('../services/adminAssistanceService');
const auditService = require('../services/auditLogService');
const AuditLog = require('../models/AuditLog');
const Company = require('../models/company');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const { normalizeGraceInput, activeGrace, effectiveSubscription } = require('../services/subscriptionGraceService');

test('grace periods require an existing plan, bounded duration and an administrative reason', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const grace = normalizeGraceInput({ plan: 'growth', days: 7, reason: 'Assistance commerciale' }, now);
  assert.equal(grace.endsAt.toISOString(), '2026-12-10T12:00:00.000Z');
  for (const change of [{ plan: 'unlimited' }, { days: 0 }, { days: 91 }, { days: 1.5 }, { reason: 'short' }]) {
    assert.throws(() => normalizeGraceInput({ plan: 'growth', days: 7, reason: 'Valid reason', ...change }, now), { status: 400 });
  }
});

test('grace opens the chosen plan without changing billing and expires exactly at its end', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const subscription = { status: 'inactive', plan: null, stripeSubscriptionId: 'sub_preserved', trialUsedAt: 'original', gracePeriod: normalizeGraceInput({ plan: 'business', days: 3, reason: 'Accès temporaire accordé' }, now) };
  const effective = effectiveSubscription(subscription, now);
  assert.equal(effective.status, 'trialing');
  assert.equal(effective.plan, 'business');
  assert.equal(effective.complimentaryAccess, true);
  assert.equal(effective.stripeSubscriptionId, 'sub_preserved');
  assert.equal(effective.trialUsedAt, 'original');
  assert.equal(subscription.status, 'inactive');
  assert.equal(activeGrace(subscription, new Date(subscription.gracePeriod.endsAt)), null);
  assert.equal(effectiveSubscription(subscription, new Date(subscription.gracePeriod.endsAt)).status, 'inactive');
  subscription.gracePeriod.revokedAt = now;
  assert.equal(effectiveSubscription(subscription, now).status, 'inactive');
});

test('a grace period does not replace an existing active paid subscription', () => {
  const now = new Date();
  const subscription = { status: 'active', plan: 'business', gracePeriod: normalizeGraceInput({ plan: 'starter', days: 3, reason: 'Accès temporaire accordé' }, now) };
  assert.equal(effectiveSubscription(subscription, now), subscription);
});

const targetId = '507f1f77bcf86cd799439011';
const actorId = '507f1f77bcf86cd799439012';

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

function adminGraceRoute(context, method, routePath) {
  const file = require.resolve('../routes/adminRoutes');
  delete require.cache[file];
  context.after(() => delete require.cache[file]);
  const router = require(file);
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method]).route.stack.at(-1).handle;
}

test('grace grants only modify the separate grace record and audit the selected plan and expiry', async (context) => {
  context.mock.method(User, 'findOne', (filter) => ({ select: async () => ({ _id: filter.firebaseUid ? actorId : targetId }) }));
  context.mock.method(AccountSubscription, 'findOne', () => ({ lean: async () => ({ status: 'cancelled', stripeSubscriptionId: 'sub_preserved' }) }));
  let write;
  context.mock.method(AccountSubscription, 'findOneAndUpdate', async (filter, update, options) => { write = { filter, update, options }; return { userId: targetId }; });
  const events = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });
  const handler = adminGraceRoute(context, 'post', '/subscriptions/grace');
  const res = response();
  await handler({ user: { uid: 'admin' }, body: { email: 'existing@example.test', plan: 'growth', days: 7, reason: 'Assistance commerciale' } }, res);
  assert.equal(res.body.success, true);
  assert.deepEqual(Object.keys(write.update.$set), ['gracePeriod']);
  assert.equal(write.update.$set.gracePeriod.plan, 'growth');
  assert.equal(write.update.$set.gracePeriod.grantedBy, actorId);
  assert.equal(write.options.upsert, false);
  assert.deepEqual(write.filter.status, { $nin: ['active', 'trialing'] });
  assert.deepEqual(events.map((event) => event.action), ['subscription.grace_grant_attempt', 'subscription.grace_grant']);
  for (const event of events) {
    const record = auditService.buildAuditLogRecord({}, event);
    await new AuditLog(record).validate();
    assert.match(record.newValue, /^growth:/);
    assert.deepEqual(record.changedFields, ['gracePeriod']);
  }
});

test('grace grant fails closed without an audit record and cannot change an active paid subscription', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: targetId }) }));
  let status = 'inactive';
  context.mock.method(AccountSubscription, 'findOne', () => ({ lean: async () => ({ status }) }));
  const mutate = context.mock.method(AccountSubscription, 'findOneAndUpdate', async () => { throw new Error('must not change account'); });
  context.mock.method(auditService, 'logAuditEvent', async () => false);
  const handler = adminGraceRoute(context, 'post', '/subscriptions/grace');
  const req = { user: { uid: 'admin' }, body: { email: 'user@example.test', plan: 'business', days: 7, reason: 'Assistance commerciale' } };
  const blocked = response();
  await handler(req, blocked);
  assert.equal(blocked.statusCode, 503);
  status = 'active';
  const paid = response();
  await handler(req, paid);
  assert.equal(paid.statusCode, 409);
  const invalid = response();
  await handler({ ...req, body: { ...req.body, days: 100 } }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(mutate.mock.callCount(), 0);
});

test('grace revocation only timestamps the grant and requires an audit and reason', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  let audited = false;
  context.mock.method(auditService, 'logAuditEvent', async () => audited);
  const mutate = context.mock.method(AccountSubscription, 'updateOne', async () => ({ matchedCount: 1 }));
  const handler = adminGraceRoute(context, 'delete', '/subscriptions/grace/:userId');
  const req = { user: { uid: 'admin' }, params: { userId: targetId }, body: { reason: 'Accès révoqué à la demande' } };
  const blocked = response();
  await handler(req, blocked);
  assert.equal(blocked.statusCode, 503);
  assert.equal(mutate.mock.callCount(), 0);
  audited = true;
  const res = response();
  await handler(req, res);
  assert.equal(res.body.success, true);
  assert.deepEqual(Object.keys(mutate.mock.calls[0].arguments[1].$set), ['gracePeriod.revokedAt']);
  assert.equal(mutate.mock.calls[0].arguments[0].userId, targetId);
});

test('grace endpoints remain behind Super Admin authorization', () => {
  const router = require('../routes/adminRoutes');
  const guard = router.stack.findIndex((layer) => layer.handle === superAdminMiddleware);
  assert.ok(guard >= 0);
  for (const routePath of ['/subscriptions/grace', '/subscriptions/grace/:userId']) {
    const index = router.stack.findIndex((layer) => layer.route?.path === routePath);
    assert.ok(index > guard);
  }
});

test('account grace grants the correct company modules and disappears after expiry', async (context) => {
  context.mock.method(CompanySubscription, 'findOne', () => ({ lean: async () => null }));
  context.mock.method(Company, 'findById', () => ({ select() { return this; }, lean: async () => ({ ownerId: targetId }) }));
  const grace = normalizeGraceInput({ plan: 'growth', days: 1, reason: 'Assistance commerciale' }, new Date(Date.now() - 1000));
  context.mock.method(AccountSubscription, 'findOne', () => ({ lean: async () => ({ status: 'inactive', gracePeriod: grace }) }));
  const { getCompanyEntitlements, isModuleAllowed } = require('../services/subscriptionEntitlementsService');
  const active = await getCompanyEntitlements(targetId);
  assert.equal(active.active, true);
  assert.equal(active.plan, 'growth');
  assert.equal(isModuleAllowed(active, 'inventory'), true);
  assert.equal(isModuleAllowed(active, 'invoices'), false);
  grace.endsAt = new Date(Date.now() - 1);
  assert.equal((await getCompanyEntitlements(targetId)).active, false);
});

test('account endpoint exposes temporary access without provider identifiers or internal grant reasons', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: targetId }) }));
  const grace = normalizeGraceInput({ plan: 'starter', days: 1, reason: 'Internal reason not public' }, new Date(Date.now() - 1000));
  context.mock.method(AccountSubscription, 'findOne', () => ({ lean: async () => ({ status: 'inactive', stripeSubscriptionId: 'sub_secret', gracePeriod: grace }) }));
  const { router } = require('../routes/subscriptionRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/account/me').route.stack.at(-1).handle;
  const res = response();
  await handler({ user: { uid: 'owner' } }, res);
  assert.equal(res.body.data.status, 'trialing');
  assert.equal(res.body.data.complimentaryAccess, true);
  assert.equal(res.body.data.plan, 'starter');
  assert.equal(JSON.stringify(res.body).includes('sub_secret'), false);
  assert.equal(JSON.stringify(res.body).includes('Internal reason'), false);
});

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
    gracePeriod: normalizeGraceInput({ plan: 'business', days: 7, reason: 'Grace before paid subscription' }, new Date(Date.now() - 1000)),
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
  assert.equal(res.body.data.find((item) => item.targetType === 'user').graceActive, false);
  assert.equal(res.body.data.find((item) => item.targetType === 'user').effectivePlan, 'starter');
  assert.equal(JSON.stringify(res.body).includes('sub_company_secret'), false);
  assert.equal(JSON.stringify(res.body).includes('sub_user_secret'), false);
});
