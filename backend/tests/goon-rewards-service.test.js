const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateGlobalOrderPoints, awardGoOnPointsForPaidOrder, awardGoOnPointsForPaidAppointment } = require('../services/goOnRewardsService');
const GoOnRewardsRule = require('../models/GoOnRewardsRule');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const User = require('../models/User');
const auditService = require('../services/auditLogService');
const AuditLog = require('../models/AuditLog');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const Appointment = require('../models/Appointment');
const mongoose = require('mongoose');
const { recordCapturedAppointment } = require('../services/onlinePaymentService');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const LoyaltyTransaction = require('../models/LoyaltyTransaction');
const SalesOrder = require('../models/SalesOrder');
const rbac = require('../services/rbacService');

const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });

function rewardsAdminRoute(method, routePath) {
  const file = require.resolve('../routes/adminRoutes');
  delete require.cache[file];
  const router = require(file);
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method]).route.stack.at(-1).handle;
}

test('global paid-order points respect currency minor units, cap and invalid inputs', () => {
  assert.equal(calculateGlobalOrderPoints(2599, 'USD', 2, 1000), 51);
  assert.equal(calculateGlobalOrderPoints(2599, 'XOF', 2, 10000), 5198);
  assert.equal(calculateGlobalOrderPoints(10000000, 'USD', 100, 500), 500);
  assert.equal(calculateGlobalOrderPoints(0, 'USD', 1, 100), 0);
  assert.equal(calculateGlobalOrderPoints(100, 'USD', 0, 100), 0);
});

test('global points only award authenticated paid orders when the rule is enabled', async (context) => {
  let rule = { enabled: false, pointsPerMajorUnit: 2, maxPointsPerOrder: 1000 };
  const session = {};
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ session() { return this; }, lean: async () => rule }));
  const accountCall = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account', availablePoints: 52 }));
  let ledgerExists = false;
  const ledgerQuery = context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => ledgerExists ? { _id: 'transaction' } : null }));
  const transactionCall = context.mock.method(GoOnRewardsTransaction, 'create', async () => { ledgerExists = true; return [{}]; });
  const order = { _id: 'order-1', createdBy: 'user-1', channel: 'retail_app', paymentStatus: 'paid', totalMinor: 3000, tipMinor: 300, deliveryFeeMinor: 100, currency: 'USD' };
  assert.equal(await awardGoOnPointsForPaidOrder(order, { session }), 0);
  assert.equal(await awardGoOnPointsForPaidOrder({ ...order, paymentStatus: 'unpaid' }, { session }), 0);
  assert.equal(await awardGoOnPointsForPaidOrder({ ...order, createdBy: null }, { session }), 0);
  assert.equal(await awardGoOnPointsForPaidOrder({ ...order, channel: 'pro' }), 0);
  rule = { ...rule, enabled: true };
  await assert.rejects(awardGoOnPointsForPaidOrder(order), { code: 'REWARDS_TRANSACTION_REQUIRED' });
  assert.equal(await awardGoOnPointsForPaidOrder(order, { session }), 52);
  assert.equal(await awardGoOnPointsForPaidOrder(order, { session }), 0);
  assert.equal(accountCall.mock.callCount(), 1);
  assert.equal(ledgerQuery.mock.callCount(), 2);
  assert.equal(transactionCall.mock.calls[0].arguments[0][0].idempotencyKey, 'paid_order:order-1');
});

test('paid appointments award points once, only for a complete online payment and an enabled rule', async (context) => {
  let rule = { enabled: false, pointsPerMajorUnit: 2, maxPointsPerOrder: 50 };
  let recorded = false;
  const session = {};
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ session() { return this; }, lean: async () => rule }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => recorded ? {} : null }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account', availablePoints: 50 }));
  const transaction = context.mock.method(GoOnRewardsTransaction, 'create', async () => { recorded = true; return [{}]; });
  const appointment = { _id: 'appointment-1', senderId: 'customer-1', paymentMethod: 'stripe', paymentStatus: 'paid', totalMinor: 3000, paidMinor: 3000, currency: 'USD' };
  assert.equal(await awardGoOnPointsForPaidAppointment(appointment, { session }), 0);
  rule = { ...rule, enabled: true };
  assert.equal(await awardGoOnPointsForPaidAppointment({ ...appointment, paymentStatus: 'authorized' }, { session }), 0);
  assert.equal(await awardGoOnPointsForPaidAppointment({ ...appointment, paidMinor: 1000 }, { session }), 0);
  assert.equal(await awardGoOnPointsForPaidAppointment({ ...appointment, paymentMethod: '' }, { session }), 0);
  await assert.rejects(awardGoOnPointsForPaidAppointment(appointment), { code: 'REWARDS_TRANSACTION_REQUIRED' });
  assert.equal(await awardGoOnPointsForPaidAppointment(appointment, { session }), 50);
  assert.equal(await awardGoOnPointsForPaidAppointment(appointment, { session }), 0);
  assert.equal(account.mock.callCount(), 1);
  assert.equal(transaction.mock.calls[0].arguments[0][0].idempotencyKey, 'paid_appointment:appointment-1');
  assert.equal(transaction.mock.calls[0].arguments[0][0].userId, 'customer-1');
  await new GoOnRewardsTransaction({ ...transaction.mock.calls[0].arguments[0][0], userId: '507f1f77bcf86cd799439011', accountId: '507f1f77bcf86cd799439012' }).validate();
});

test('appointment capture records paid status and points together and rejects mismatched captures', async (context) => {
  const session = { withTransaction: async (operation) => operation(), endSession: async () => {} };
  context.mock.method(mongoose, 'startSession', async () => session);
  const appointment = { _id: 'appointment-1', companyId: 'company-1', senderId: 'customer-1', paymentMethod: 'stripe', paymentStatus: 'authorized', totalMinor: 1200, paidMinor: 0, currency: 'USD', stripePaymentIntentId: 'pi-1', save: async (options) => assert.equal(options.session, session) };
  context.mock.method(Appointment, 'findOne', () => ({ session: () => appointment }));
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ session() { return this; }, lean: async () => ({ enabled: true, pointsPerMajorUnit: 1, maxPointsPerOrder: 100 }) }));
  let ledgerExists = false;
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => (ledgerExists ? { _id: 'transaction' } : null) }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account', availablePoints: 12 }));
  context.mock.method(GoOnRewardsTransaction, 'create', async () => { ledgerExists = true; return [{}]; });
  const capture = { appointmentId: appointment._id, companyId: appointment.companyId, provider: 'stripe', transactionId: 'pi-1', amountMinor: 1200, currency: 'USD' };
  await assert.rejects(recordCapturedAppointment({ ...capture, amountMinor: 1100 }), { status: 409 });
  await assert.rejects(recordCapturedAppointment({ ...capture, transactionId: 'pi-other' }), { status: 409 });
  assert.equal(appointment.paymentStatus, 'authorized');
  assert.equal(account.mock.callCount(), 0);
  assert.equal(await recordCapturedAppointment(capture), appointment);
  assert.equal(appointment.paymentStatus, 'paid');
  assert.equal(appointment.paidMinor, 1200);
  assert.equal(account.mock.callCount(), 1);
  await recordCapturedAppointment(capture);
  assert.equal(account.mock.callCount(), 1);
});

test('Rewards overview is scoped to the signed-in user and returns an empty wallet without creating one', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: 'user-1' }) }));
  context.mock.method(GoOnRewardsAccount, 'findOne', () => ({ lean: async () => ({ availablePoints: 0, lifetimeEarnedPoints: 0, lifetimeSpentPoints: 0 }) }));
  context.mock.method(GoOnRewardsTransaction, 'aggregate', async (pipeline) => {
    if (pipeline[0].$match.type === 'expire') { assert.equal(pipeline[0].$match.userId, 'user-1'); return [{ points: 0 }]; }
    assert.deepEqual(pipeline[0].$match, { userId: 'user-1', type: 'earn', createdAt: pipeline[0].$match.createdAt });
    return [{ points: 15 }];
  });
  const transactions = { select() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => [{ _id: 'tx-1', userId: 'user-1' }] };
  context.mock.method(GoOnRewardsTransaction, 'find', (filter) => { assert.deepEqual(filter, { userId: 'user-1' }); return transactions; });
  const redemptions = { select() { return this; }, populate() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => [] };
  context.mock.method(GoOnRewardRedemption, 'find', (filter) => { assert.equal(filter.userId, 'user-1'); assert.equal(filter.status, 'reserved'); return redemptions; });
  const router = require('../routes/goOnRewardsRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/me').route.stack.at(-1).handle;
  const res = response();
  await handler({ user: { uid: 'firebase-user-1' } }, res);
  assert.equal(res.body.data.availablePoints, 0);
  assert.equal(res.body.data.earnedThisWeek, 15);
  assert.equal(res.body.data.lifetimeExpiredPoints, 0);
  assert.equal(res.body.data.transactions[0].userId, 'user-1');
  assert.deepEqual(res.body.data.activeRedemptions, []);
});

test('company loyalty summary includes only its paid order and appointment reward sources', async (context) => {
  const companyId = '507f1f77bcf86cd799439011';
  context.mock.method(rbac, 'resolveCompanyAccess', async () => ({ company: { _id: companyId, enabledModules: [{ key: 'loyalty', enabled: true }] } }));
  context.mock.method(LoyaltyAccount, 'find', () => ({ select() { return this; }, lean: async () => [] }));
  context.mock.method(LoyaltyTransaction, 'find', () => ({ populate() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => [] }));
  context.mock.method(SalesOrder, 'find', (query) => ({ select() { return this; }, lean: async () => { assert.equal(query.companyId, companyId); return [{ _id: 'order-1', orderNumber: 'O1' }]; } }));
  context.mock.method(Appointment, 'find', (query) => ({ select() { return this; }, lean: async () => { assert.equal(query.companyId, companyId); return [{ _id: 'appointment-1', date: '2026-01-01' }]; } }));
  context.mock.method(GoOnRewardsTransaction, 'find', (query) => {
    assert.deepEqual(query, { type: 'earn', $or: [{ sourceType: 'paid_order', sourceId: { $in: ['order-1'] } }, { sourceType: 'paid_appointment', sourceId: { $in: ['appointment-1'] } }] });
    return { populate() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => [
      { _id: 'tx-1', sourceType: 'paid_order', sourceId: 'order-1', points: 10, userId: { _id: 'user-1' } },
      { _id: 'tx-2', sourceType: 'paid_appointment', sourceId: 'appointment-1', points: 20, userId: { _id: 'user-1' } },
    ] };
  });
  const routePath = require.resolve('../routes/loyaltyRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/company/:companyId/summary').route.stack.at(-1).handle;
  const result = response();
  await handler({ user: { uid: 'user' }, params: { companyId } }, result);
  assert.equal(result.body.data.goOnRewards.earnedPoints, 30);
  assert.equal(result.body.data.goOnRewards.earnerCount, 1);
  assert.equal(result.body.data.goOnRewards.recentTransactions[0].order.orderNumber, 'O1');
  assert.equal(result.body.data.goOnRewards.recentTransactions[1].appointment._id, 'appointment-1');
  assert.equal(result.body.data.goOnRewards.recentTransactions[1].order, null);
});

test('Rewards history rejects malformed cursors and only queries the authenticated user', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: 'user-1' }) }));
  const router = require('../routes/goOnRewardsRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/history').route.stack.at(-1).handle;
  const invalid = response();
  await handler({ user: { uid: 'firebase-user-1' }, query: { before: 'bad-cursor' } }, invalid);
  assert.equal(invalid.statusCode, 400);
  const txQuery = { select() { return this; }, sort() { return this; }, limit(value) { this.limitValue = value; return this; }, lean: async () => [] };
  context.mock.method(GoOnRewardsTransaction, 'find', (filter) => { assert.equal(String(filter.userId), 'user-1'); return txQuery; });
  const valid = response();
  await handler({ user: { uid: 'firebase-user-1' }, query: { limit: '1000' } }, valid);
  assert.equal(txQuery.limitValue, 51);
  assert.deepEqual(valid.body.data, []);
});

test('Rewards rule defaults off and an invalid configuration never mutates it', async (context) => {
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ lean: async () => null }));
  const get = rewardsAdminRoute('get', '/rewards/rules');
  const response = globalThis.response || ((body) => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } }));
  const view = response();
  await get({}, view);
  assert.equal(view.body.data.enabled, false);
  assert.equal(view.body.data.key, 'paid_order');
  const actor = context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: 'admin-1' }) }));
  const write = context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => { throw new Error('invalid rule must not write'); });
  const patch = rewardsAdminRoute('patch', '/rewards/rules/paid_order');
  const invalid = response();
  await patch({ user: { uid: 'admin' }, body: { enabled: true, pointsPerMajorUnit: 0, maxPointsPerOrder: 100 } }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(actor.mock.callCount(), 0);
  assert.equal(write.mock.callCount(), 0);
});

test('admin analytics identifies the company for appointment rewards', async (context) => {
  const appointmentId = '507f1f77bcf86cd799439011';
  context.mock.method(GoOnRewardsAccount, 'find', () => ({ populate() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => [] }));
  context.mock.method(GoOnRewardsAccount, 'aggregate', async () => []);
  context.mock.method(GoOnRewardsTransaction, 'find', () => ({ populate() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => [{ _id: 'tx-1', sourceType: 'paid_appointment', sourceId: appointmentId, points: 10 }] }));
  context.mock.method(Appointment, 'find', (query) => ({ populate() { return this; }, select() { return this; }, lean: async () => {
    assert.deepEqual(query, { _id: { $in: [appointmentId] } });
    return [{ _id: appointmentId, companyId: { name: 'Example business' }, currency: 'USD', totalMinor: 1000 }];
  } }));
  const handler = rewardsAdminRoute('get', '/rewards/analytics');
  const result = response();
  await handler({}, result);
  assert.equal(result.body.data.transactions[0].appointment.company.name, 'Example business');
  assert.equal(result.body.data.transactions[0].order, null);
});

test('Super Admin can save a bounded Rewards rule only after audit is available', async (context) => {
  const actorId = '507f1f77bcf86cd799439011';
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ lean: async () => null }));
  const saved = { key: 'paid_order', enabled: true, pointsPerMajorUnit: 3, maxPointsPerOrder: 5000 };
  const update = context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => ({ lean: async () => saved }));
  const events = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });
  const patch = rewardsAdminRoute('patch', '/rewards/rules/paid_order');
  const res = response();
  await patch({ user: { uid: 'admin' }, body: saved }, res);
  assert.equal(res.body.data.pointsPerMajorUnit, 3);
  assert.deepEqual(events.map((event) => event.action), ['rewards.rule.update_attempt', 'rewards.rule.update']);
  const record = auditService.buildAuditLogRecord({}, events[1]);
  await new AuditLog(record).validate();
  assert.equal(record.newValue, 'enabled=1;rate=3;cap=5000');
  assert.equal(update.mock.calls[0].arguments[1].$set.enabled, true);
});
