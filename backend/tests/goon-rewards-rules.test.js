const test = require('node:test');
const assert = require('node:assert/strict');
const GoOnRewardsRule = require('../models/GoOnRewardsRule');
const User = require('../models/User');
const auditService = require('../services/auditLogService');
const AuditLog = require('../models/AuditLog');
const rules = require('../services/goOnRewardsRuleService');

const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });

function adminRoute(method, routePath) {
  const file = require.resolve('../routes/adminRoutes');
  delete require.cache[file];
  const router = require(file);
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method]).route.stack.at(-1).handle;
}

test('reward rule model accepts the five event keys and rejects unknown or invalid values', async () => {
  assert.deepEqual(GoOnRewardsRule.RULE_KEYS, ['paid_order', 'signup', 'profile_complete', 'visit_confirmed', 'review', 'referral']);
  assert.deepEqual(GoOnRewardsRule.EVENT_RULE_KEYS, ['signup', 'profile_complete', 'visit_confirmed', 'review', 'referral']);
  for (const key of GoOnRewardsRule.EVENT_RULE_KEYS) {
    const rule = new GoOnRewardsRule({ key, enabled: true, fixedPoints: 25 });
    await rule.validate();
    assert.equal(rule.fixedPoints, 25);
  }
  await assert.rejects(new GoOnRewardsRule({ key: 'unknown_rule', fixedPoints: 10 }).validate(), /not a valid enum value/);
  await assert.rejects(new GoOnRewardsRule({ key: 'signup', fixedPoints: -1 }).validate(), /less than minimum allowed value/);
});

test('event rules expose the proposed amounts before the first save', () => {
  assert.deepEqual(rules.defaultRuleFor('signup'), { key: 'signup', enabled: false, fixedPoints: 100, updatedAt: null });
  assert.equal(rules.defaultRuleFor('profile_complete').fixedPoints, 50);
  assert.equal(rules.defaultRuleFor('visit_confirmed').fixedPoints, 150);
  assert.equal(rules.defaultRuleFor('review').fixedPoints, 50);
  assert.equal(rules.defaultRuleFor('referral').fixedPoints, 200);
  assert.equal(rules.defaultRuleFor('unknown_rule'), null);
  assert.equal(rules.presentRule('referral', null).fixedPoints, 200);
  assert.equal(rules.presentRule('referral', { enabled: true, fixedPoints: 300 }).fixedPoints, 300);
  assert.equal(rules.presentRule('signup', { enabled: true, fixedPoints: 0 }).fixedPoints, 0);
});

test('event rule updates reject missing, negative, decimal or oversized amounts', () => {
  const invalid = [
    null,
    {},
    { enabled: 'yes', fixedPoints: 10 },
    { enabled: true },
    { enabled: true, fixedPoints: -5 },
    { enabled: true, fixedPoints: 1.5 },
    { enabled: true, fixedPoints: 10000001 },
    { fixedPoints: 10 },
  ];
  for (const payload of invalid) {
    assert.throws(() => rules.normalizeEventRulePayload('signup', payload), { status: 400 });
  }
  // The paid-order rule keeps its own rate and cap, so it is not accepted here.
  assert.throws(() => rules.normalizeEventRulePayload('paid_order', { enabled: true, fixedPoints: 10 }), { status: 404 });
  assert.deepEqual(rules.normalizeEventRulePayload('review', { enabled: true, fixedPoints: 0 }), { enabled: true, fixedPoints: 0 });
});

test('admin lists every event rule with stored values merged over defaults', async (context) => {
  context.mock.method(GoOnRewardsRule, 'find', (query) => {
    assert.deepEqual(query, { key: { $in: GoOnRewardsRule.EVENT_RULE_KEYS } });
    return { lean: async () => [{ key: 'signup', enabled: true, fixedPoints: 250 }] };
  });
  const handler = adminRoute('get', '/rewards/rules/events');
  const res = response();
  await handler({}, res);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.length, 5);
  assert.deepEqual(res.body.data.map((rule) => rule.key), GoOnRewardsRule.EVENT_RULE_KEYS);
  const signup = res.body.data.find((rule) => rule.key === 'signup');
  assert.equal(signup.enabled, true);
  assert.equal(signup.fixedPoints, 250);
  assert.equal(res.body.data.find((rule) => rule.key === 'referral').fixedPoints, 200);
});

test('admin saves an event rule after audit and the paid-order rule keeps its own route', async (context) => {
  const actorId = '507f1f77bcf86cd799439011';
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ lean: async () => ({ key: 'signup', enabled: false, fixedPoints: 100 }) }));
  const saved = { key: 'signup', enabled: true, fixedPoints: 120, updatedAt: new Date('2026-12-11T00:00:00Z') };
  const update = context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => ({ lean: async () => saved }));
  const events = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });

  const paidOrderHandler = adminRoute('patch', '/rewards/rules/paid_order');
  const eventHandler = adminRoute('patch', '/rewards/rules/:key');
  assert.notEqual(paidOrderHandler, eventHandler);

  const res = response();
  await eventHandler({ user: { uid: 'admin' }, params: { key: 'signup' }, body: { enabled: true, fixedPoints: 120 } }, res);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.fixedPoints, 120);
  assert.deepEqual(events.map((event) => event.action), ['rewards.rule.update_attempt', 'rewards.rule.update']);
  assert.equal(events[1].entityId, 'signup');
  assert.equal(events[1].previousValue, 'enabled=0;points=100');
  assert.equal(events[1].newValue, 'enabled=1;points=120');
  assert.equal(update.mock.calls[0].arguments[1].$set.fixedPoints, 120);
  assert.equal(update.mock.calls[0].arguments[1].$set.enabled, true);
  assert.equal(String(update.mock.calls[0].arguments[1].$set.updatedBy), actorId);
  assert.equal(update.mock.calls[0].arguments[1].$setOnInsert.key, 'signup');
  const record = auditService.buildAuditLogRecord({}, events[1]);
  await new AuditLog(record).validate();
});

test('an invalid event rule is rejected before any admin lookup or write', async (context) => {
  const actor = context.mock.method(User, 'findOne', () => { throw new Error('invalid rule must not read the admin account'); });
  const write = context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => { throw new Error('invalid rule must not write'); });
  const handler = adminRoute('patch', '/rewards/rules/:key');
  const res = response();
  await handler({ user: { uid: 'admin' }, params: { key: 'signup' }, body: { enabled: true, fixedPoints: 2.5 } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(actor.mock.callCount(), 0);
  assert.equal(write.mock.callCount(), 0);
});

test('an event rule is not saved when the audit journal is unavailable', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: 'admin-1' }) }));
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ lean: async () => null }));
  const write = context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => { throw new Error('must not write without audit'); });
  context.mock.method(auditService, 'logAuditEvent', async () => false);
  const handler = adminRoute('patch', '/rewards/rules/:key');
  const res = response();
  await handler({ user: { uid: 'admin' }, params: { key: 'visit_confirmed' }, body: { enabled: true, fixedPoints: 150 } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(write.mock.callCount(), 0);
});

test('a rule outside the event list is refused', async () => {
  const handler = adminRoute('patch', '/rewards/rules/:key');
  const res = response();
  await handler({ user: { uid: 'admin' }, params: { key: 'paid_order' }, body: { enabled: true, fixedPoints: 10 } }, res);
  assert.equal(res.statusCode, 404);
});
