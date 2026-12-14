const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const GoOnRewardsRule = require('../models/GoOnRewardsRule');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const SalesOrder = require('../models/SalesOrder');
const User = require('../models/User');
const auditService = require('../services/auditLogService');
const {
  adjustGoOnPoints,
  reverseGoOnRewardsTransaction,
  reverseGoOnPointsForSource,
  awardGoOnPointsForEvent,
  awardGoOnPointsForPaidOrder,
  awardGoOnPointsForPaidOrderSafely,
  reconcileCancelledOrderRewards,
  normalizeAdjustment,
} = require('../services/goOnRewardsService');
const { releaseAllExpiredRewardRedemptions } = require('../services/goOnRewardOfferService');
const { updatePlatformLimits } = require('../services/goOnRewardsRuleService');

const USER_ID = '507f1f77bcf86cd799439011';
const ACTOR_ID = '507f1f77bcf86cd799439012';
const TX_ID = '507f1f77bcf86cd799439013';
const ORDER_ID = '507f1f77bcf86cd799439014';

const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
const sessionMock = () => ({ withTransaction: async (callback) => callback(), endSession: async () => {} });

function adminRoute(method, routePath) {
  const file = require.resolve('../routes/adminRoutes');
  delete require.cache[file];
  const router = require(file);
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method]).route.stack.at(-1).handle;
}

test('admin adjustment credits points with balance before and after and a ledger entry', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => null }));
  context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 150 }));
  const created = context.mock.method(GoOnRewardsTransaction, 'create', async () => [{ _id: 'tx-adjust-1' }]);

  const result = await adjustGoOnPoints({ userId: USER_ID, points: 50, reason: 'Geste commercial validé', actorId: ACTOR_ID, requestId: 'adjust-request-1' });
  assert.deepEqual(result, {
    transactionId: 'tx-adjust-1',
    availableBefore: 100,
    availableAfter: 150,
    points: 50,
    direction: 'credit',
    duplicate: false,
  });
  const entry = created.mock.calls[0].arguments[0][0];
  assert.equal(entry.type, 'adjust');
  assert.equal(entry.direction, 'credit');
  assert.equal(entry.points, 50);
  assert.equal(entry.sourceType, 'admin');
  assert.equal(entry.sourceId, ACTOR_ID);
  assert.equal(entry.description, 'Geste commercial validé');
  assert.equal(entry.idempotencyKey, 'admin-adjust:adjust-request-1');
  await new GoOnRewardsTransaction({ ...entry, userId: USER_ID, accountId: USER_ID }).validate();
});

test('admin adjustment debits points and refuses a debit above the current balance', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => null }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async (filter) => {
    if (!filter.availablePoints) return { _id: 'account-1', availablePoints: 40 };
    return filter.availablePoints.$gte > 40 ? null : { _id: 'account-1', availablePoints: 40 };
  });
  const created = context.mock.method(GoOnRewardsTransaction, 'create', async () => [{ _id: 'tx-adjust-2' }]);

  const result = await adjustGoOnPoints({ userId: USER_ID, points: -30, reason: 'Correction après fraude', actorId: ACTOR_ID });
  assert.equal(result.availableBefore, 70);
  assert.equal(result.availableAfter, 40);
  assert.equal(result.direction, 'debit');
  assert.equal(created.mock.calls[0].arguments[0][0].direction, 'debit');

  await assert.rejects(
    adjustGoOnPoints({ userId: USER_ID, points: -500, reason: 'Correction après fraude', actorId: ACTOR_ID }),
    { status: 409 },
  );
  assert.equal(account.mock.callCount(), 2);
});

test('an adjustment requires a meaningful reason and does not touch the wallet without one', async (context) => {
  assert.throws(() => normalizeAdjustment({ userId: USER_ID, points: 10, reason: '' }), { status: 400 });
  assert.throws(() => normalizeAdjustment({ userId: USER_ID, points: 10, reason: 'court' }), { status: 400 });
  assert.throws(() => normalizeAdjustment({ userId: USER_ID, points: 0, reason: 'Motif suffisant' }), { status: 400 });
  const write = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', () => { throw new Error('must not write'); });
  await assert.rejects(adjustGoOnPoints({ userId: USER_ID, points: 10, reason: '' }), { status: 400 });
  assert.equal(write.mock.callCount(), 0);
});

test('an unauthorised admin account cannot adjust points', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => null }));
  const write = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', () => { throw new Error('must not write'); });
  const handler = adminRoute('post', '/rewards/users/:userId/adjust');
  const res = response();
  await handler({ params: { userId: USER_ID }, body: { points: 10, reason: 'Motif suffisant' }, get: () => '' }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(write.mock.callCount(), 0);
});

test('Super Admin adjustment is audited before and after the write', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: ACTOR_ID }) }));
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => null }));
  context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 10 }));
  context.mock.method(GoOnRewardsTransaction, 'create', async () => [{ _id: 'tx-adjust-3' }]);
  const events = [];
  context.mock.method(auditService, 'logAuditEvent', async (_req, event) => { events.push(event); return true; });
  const handler = adminRoute('post', '/rewards/users/:userId/adjust');
  const res = response();
  await handler({ params: { userId: USER_ID }, body: { points: 10, reason: 'Geste commercial validé' }, user: { uid: 'admin' }, get: () => '' }, res);
  assert.equal(res.statusCode, 201);
  assert.deepEqual(events.map((event) => event.action), ['rewards.points.adjust_attempt', 'rewards.points.adjust']);
  assert.equal(events[1].previousValue, 'available=0');
  assert.equal(events[1].newValue, 'available=10');
  assert.equal(events[1].reason, 'Geste commercial validé');
});

test('a transaction is reversed by a linked counter-entry, never by deletion', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  const original = { _id: TX_ID, userId: USER_ID, type: 'earn', points: 80, direction: null, reversalOf: null, sourceType: 'paid_order' };
  context.mock.method(GoOnRewardsTransaction, 'findById', () => ({ session: async () => original }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => null }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async (filter) => {
    assert.equal(filter.availablePoints.$gte, 80);
    assert.equal(filter.lifetimeEarnedPoints.$gte, 80);
    return { _id: 'account-1', availablePoints: 20 };
  });
  const created = context.mock.method(GoOnRewardsTransaction, 'create', async () => [{ _id: 'tx-reverse-1' }]);

  const result = await reverseGoOnRewardsTransaction({ transactionId: TX_ID, reason: 'Attribution frauduleuse', actorId: ACTOR_ID });
  assert.equal(result.points, 80);
  assert.equal(result.availableAfter, 20);
  assert.equal(account.mock.callCount(), 1);
  const entry = created.mock.calls[0].arguments[0][0];
  assert.equal(entry.type, 'reverse');
  assert.equal(String(entry.reversalOf), TX_ID);
  assert.equal(entry.sourceType, 'admin');
  assert.equal(entry.description, 'Attribution frauduleuse');
  assert.equal(entry.idempotencyKey, `admin-reverse:${TX_ID}`);
});

test('the same transaction cannot be reversed twice', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  const original = { _id: TX_ID, userId: USER_ID, type: 'earn', points: 80, direction: null, reversalOf: null };
  context.mock.method(GoOnRewardsTransaction, 'findById', () => ({ session: async () => original }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => ({ _id: 'tx-reverse-existing' }) }));
  const write = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', () => { throw new Error('must not debit twice'); });

  await assert.rejects(reverseGoOnRewardsTransaction({ transactionId: TX_ID, reason: 'Annulation en double', actorId: ACTOR_ID }), { status: 409 });
  assert.equal(write.mock.callCount(), 0);
});

test('a cancelled order reverses its earned points once and retries are no-ops', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  let reversed = false;
  const original = { _id: TX_ID, userId: USER_ID, type: 'earn', points: 80, direction: null, reversalOf: null, sourceType: 'paid_order' };
  context.mock.method(GoOnRewardsTransaction, 'findOne', (filter) => {
    if (filter.reversalOf) return { session() { return this; }, lean: async () => (reversed ? { _id: 'tx-reverse-1' } : null) };
    return { session() { return this; }, lean: async () => ({ _id: TX_ID }) };
  });
  context.mock.method(GoOnRewardsTransaction, 'findById', () => ({ session: async () => original }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 20 }));
  context.mock.method(GoOnRewardsTransaction, 'create', async () => { reversed = true; return [{ _id: 'tx-reverse-1' }]; });

  assert.equal(await reverseGoOnPointsForSource({ sourceType: 'paid_order', sourceId: ORDER_ID, reason: 'Commande annulée : reprise des points gagnés.' }), 80);
  assert.equal(await reverseGoOnPointsForSource({ sourceType: 'paid_order', sourceId: ORDER_ID, reason: 'Commande annulée : reprise des points gagnés.' }), 0);
  assert.equal(account.mock.callCount(), 1);
});

test('the daily cap limits an award to the remaining allowance', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({
    session() { return this; },
    lean: async () => ({ enabled: true, pointsPerMajorUnit: 1, maxPointsPerOrder: 10000, dailyPointsLimitPerUser: 100 }),
  }));
  context.mock.method(GoOnRewardsTransaction, 'aggregate', async () => [{ points: 80 }]);
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => null }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 120 }));
  const created = context.mock.method(GoOnRewardsTransaction, 'create', async () => [{}]);

  const order = { _id: ORDER_ID, createdBy: USER_ID, channel: 'retail_app', paymentStatus: 'paid', totalMinor: 5000, tipMinor: 0, deliveryFeeMinor: 0, currency: 'USD' };
  assert.equal(await awardGoOnPointsForPaidOrder(order, { session: sessionMock() }), 20);
  assert.equal(account.mock.callCount(), 1);
  assert.equal(created.mock.calls[0].arguments[0][0].points, 20);
});

test('a repeated event rule never awards twice', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({
    session() { return this; },
    lean: async () => ({ key: 'signup', enabled: true, fixedPoints: 100 }),
  }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => ({ _id: 'tx-existing' }) }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', () => { throw new Error('must not credit twice'); });

  assert.equal(await awardGoOnPointsForEvent({ userId: USER_ID, key: 'signup', sourceId: 'account-1' }), 0);
  assert.equal(account.mock.callCount(), 0);
});

test('expired reservations are released for every user and released only once', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  const now = new Date('2026-12-11T12:00:00Z');
  let alreadyReleased = false;
  const row = { _id: 'redemption-1', offerId: 'offer-1', companyId: 'company-1', userId: USER_ID, pointsSpent: 250 };
  context.mock.method(GoOnRewardRedemption, 'find', () => ({
    select() { return this; },
    limit() { return this; },
    lean: async () => [row],
  }));
  context.mock.method(GoOnRewardRedemption, 'findOneAndUpdate', async () => (alreadyReleased ? null : { ...row, status: 'expired' }));
  context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 250 }));
  const inventory = context.mock.method(GoOnRewardOffer, 'updateOne', async () => ({ modifiedCount: 1 }));
  const ledger = context.mock.method(GoOnRewardsTransaction, 'create', async () => { alreadyReleased = true; return [{}]; });

  assert.equal(await releaseAllExpiredRewardRedemptions(now), 1);
  assert.equal(await releaseAllExpiredRewardRedemptions(now), 0);
  assert.equal(ledger.mock.callCount(), 1);
  assert.equal(inventory.mock.callCount(), 1);
});

test('a Rewards failure never throws out of a payment callback', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  context.mock.method(GoOnRewardsRule, 'findOne', () => { throw new Error('rewards database unavailable'); });
  const order = { _id: ORDER_ID, createdBy: USER_ID, channel: 'retail_app', paymentStatus: 'paid', totalMinor: 5000, currency: 'USD' };
  assert.equal(await awardGoOnPointsForPaidOrderSafely(order), 0);
});

test('a duplicate ledger key is a no-op, not a payment failure', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({
    session() { return this; },
    lean: async () => ({ enabled: true, pointsPerMajorUnit: 1, maxPointsPerOrder: 10000, dailyPointsLimitPerUser: 0 }),
  }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => null }));
  context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 50 }));
  context.mock.method(GoOnRewardsTransaction, 'create', async () => { throw Object.assign(new Error('duplicate key'), { code: 11000 }); });
  const order = { _id: ORDER_ID, createdBy: USER_ID, channel: 'retail_app', paymentStatus: 'paid', totalMinor: 5000, currency: 'USD' };
  assert.equal(await awardGoOnPointsForPaidOrderSafely(order), 0);
});

test('cancelled orders found by the maintenance retry are reversed once', async (context) => {
  let findCall = 0;
  context.mock.method(GoOnRewardsTransaction, 'find', () => {
    findCall += 1;
    return {
      select() { return this; },
      limit() { return this; },
      lean: async () => (findCall === 1 ? [{ _id: TX_ID, sourceId: ORDER_ID }] : []),
    };
  });
  context.mock.method(GoOnRewardsTransaction, 'findOne', (filter) => ({
    session() { return this; },
    lean: async () => (filter.type === 'earn' ? { _id: TX_ID } : null),
  }));
  context.mock.method(SalesOrder, 'find', () => ({ select() { return this; }, lean: async () => [{ _id: ORDER_ID, status: 'cancelled' }] }));
  const reverse = context.mock.method(GoOnRewardsTransaction, 'findById', () => ({ session: async () => ({ _id: TX_ID, userId: USER_ID, type: 'earn', points: 80, reversalOf: null }) }));
  const session = sessionMock();
  context.mock.method(mongoose, 'startSession', async () => session);
  context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 20 }));
  context.mock.method(GoOnRewardsTransaction, 'create', async () => [{}]);
  assert.equal(await reconcileCancelledOrderRewards(), 1);
  assert.equal(reverse.mock.callCount(), 1);
});

test('every new Rewards admin action is accepted by the audit journal', () => {
  const AuditLog = require('../models/AuditLog');
  for (const [action, entityType] of [
    ['rewards.points.adjust_attempt', 'rewards_account'],
    ['rewards.points.adjust', 'rewards_account'],
    ['rewards.transaction.reverse_attempt', 'rewards_transaction'],
    ['rewards.transaction.reverse', 'rewards_transaction'],
    ['rewards.limits.update_attempt', 'rewards_rule'],
    ['rewards.limits.update', 'rewards_rule'],
    ['rewards.suspicious_award', 'rewards_transaction'],
    ['rewards.daily_limit_reached', 'rewards_account'],
    ['rewards.suspicious_award.update_attempt', 'rewards_rule'],
    ['rewards.suspicious_award.update', 'rewards_rule'],
    ['rewards.recovery.run_attempt', 'rewards_recovery'],
    ['rewards.recovery.run', 'rewards_recovery'],
  ]) {
    const record = auditService.buildAuditLogRecord({}, {
      scope: 'platform', actorId: ACTOR_ID, action, entityType, entityId: USER_ID,
      changedFields: ['availablePoints', 'dailyPointsLimitPerUser'], previousValue: 'available=1', newValue: 'available=2',
    });
    assert.equal(record.action, action);
    assert.equal(record.entityType, entityType);
    assert.deepEqual(record.changedFields, ['availablePoints', 'dailyPointsLimitPerUser']);
    if (action === 'rewards.suspicious_award' || action === 'rewards.daily_limit_reached') {
      assert.equal(record.previousValue, undefined);
    } else {
      assert.equal(record.previousValue, 'available=1');
      assert.equal(record.newValue, 'available=2');
    }
    assert.ok(new AuditLog(record));
  }
});

test('platform daily limit is validated and stored on the paid-order rule', async (context) => {
  await assert.rejects(updatePlatformLimits({ dailyPointsLimitPerUser: -1 }), { status: 400 });
  await assert.rejects(updatePlatformLimits({ dailyPointsLimitPerUser: 1.5 }), { status: 400 });
  const update = context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => ({ lean: async () => ({ dailyPointsLimitPerUser: 500 }) }));
  assert.deepEqual(await updatePlatformLimits({ dailyPointsLimitPerUser: 500, updatedBy: ACTOR_ID }), { dailyPointsLimitPerUser: 500 });
  assert.equal(update.mock.calls[0].arguments[1].$set.dailyPointsLimitPerUser, 500);
  assert.equal(update.mock.calls[0].arguments[1].$setOnInsert.key, 'paid_order');
});
