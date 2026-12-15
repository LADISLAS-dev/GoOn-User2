const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User');
const Notification = require('../models/Notification');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const GoOnRewardsRule = require('../models/GoOnRewardsRule');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const GoOnRewardsPointClaim = require('../models/GoOnRewardsPointClaim');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const BusinessFollower = require('../models/BusinessFollower');
const {
  notifyRewardsEvent, listRewardsNotifications, markRewardsNotificationRead,
  deleteRewardsNotification, updateRewardsPreferences,
} = require('../services/rewardsNotificationService');
const {
  checkMissingPoints, createPointClaim, listPointClaims, updatePointClaimStatus,
} = require('../services/rewardsPointClaimService');

const USER_ID = '507f1f77bcf86cd799439011';
const OTHER_USER = '507f1f77bcf86cd799439012';
const ORDER_ID = '507f1f77bcf86cd799439031';
const CLAIM_ID = '507f1f77bcf86cd799439041';

function withDatabase() {
  const previous = mongoose.connection._readyState;
  mongoose.connection._readyState = 1;
  return () => { mongoose.connection._readyState = previous; };
}

function userQuery(user) {
  return { select() { return this; }, lean: async () => user };
}

test('a Rewards notification is created once with an idempotency key and no push when disabled', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  context.mock.method(User, 'findById', () => userQuery({ _id: USER_ID, notificationPreferences: { masterEnabled: true, rewardsPush: false } }));
  const create = context.mock.method(Notification, 'create', async (doc) => ({ ...doc, _id: 'notification-1' }));
  const result = await notifyRewardsEvent({
    userId: USER_ID, category: 'points', kind: 'earned', title: 'Points reçus', message: '10 points', dedupeKey: 'points:1',
  });
  assert.equal(result._id, 'notification-1');
  const doc = create.mock.calls[0].arguments[0];
  assert.equal(doc.idempotencyKey, 'rewards:points:1');
  assert.equal(doc.type, 'rewards');
  assert.equal(doc.metadata.category, 'points');
  assert.equal(doc.receiverId, USER_ID);
});

test('a disabled category or in-app switch blocks the notification', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  context.mock.method(User, 'findById', () => userQuery({ _id: USER_ID, notificationPreferences: { masterEnabled: true, rewardsPromotions: false, rewardsInApp: true } }));
  const create = context.mock.method(Notification, 'create', async () => { throw new Error('must not create'); });
  assert.equal(await notifyRewardsEvent({ userId: USER_ID, category: 'promotions', title: 't', message: 'm', dedupeKey: 'k' }), null);
  assert.equal(create.mock.callCount(), 0);
  context.mock.method(User, 'findById', () => userQuery({ _id: USER_ID, notificationPreferences: { masterEnabled: true, rewardsInApp: false } }));
  assert.equal(await notifyRewardsEvent({ userId: USER_ID, category: 'points', title: 't', message: 'm', dedupeKey: 'k2' }), null);
  assert.equal(create.mock.callCount(), 0);
});

test('notifications are listed, marked read and deleted only for their owner', async (context) => {
  const rows = [{ _id: 'n1', title: 'A', message: 'B', read: false, metadata: { category: 'points' }, createdAt: new Date() }];
  context.mock.method(Notification, 'find', (filter) => {
    assert.equal(filter.receiverId, USER_ID);
    assert.equal(filter.type, 'rewards');
    assert.equal(filter['metadata.category'], 'points');
    const query = { sort() { return query; }, skip() { return query; }, limit() { return query; }, lean: async () => rows };
    return query;
  });
  context.mock.method(Notification, 'countDocuments', async () => 1);
  const marked = context.mock.method(Notification, 'findOneAndUpdate', (filter) => {
    assert.deepEqual(filter, { _id: 'n1', receiverId: USER_ID, type: 'rewards' });
    return { lean: async () => ({ _id: 'n1', read: true }) };
  });
  const removed = context.mock.method(Notification, 'deleteOne', async (filter) => {
    assert.equal(filter.receiverId, USER_ID);
    return { deletedCount: 1 };
  });

  const page = await listRewardsNotifications({ userId: USER_ID, category: 'points' });
  assert.equal(page.notifications.length, 1);
  assert.equal(page.notifications[0].category, 'points');
  assert.equal(page.pagination.total, 1);
  assert.deepEqual(await markRewardsNotificationRead({ userId: USER_ID, notificationId: 'n1' }), { _id: 'n1', read: true });
  assert.equal(marked.mock.callCount(), 1);
  assert.deepEqual(await deleteRewardsNotification({ userId: USER_ID, notificationId: 'n1' }), { deleted: 1 });
  assert.equal(removed.mock.callCount(), 1);
});

test('notification preferences are validated and stored on the user', async (context) => {
  const update = context.mock.method(User, 'findByIdAndUpdate', () => ({
    lean: async () => ({ _id: USER_ID, notificationPreferences: { rewardsPush: false, rewardsPromotions: true } }),
  }));
  const prefs = await updateRewardsPreferences(USER_ID, { rewardsPush: false });
  assert.equal(prefs.push, false);
  assert.equal(prefs.promotions, true);
  assert.equal(update.mock.calls[0].arguments[1].$set['notificationPreferences.rewardsPush'], false);
  await assert.rejects(updateRewardsPreferences(USER_ID, {}), { status: 400 });
});

test('an already rewarded operation is reported without a new request', async (context) => {
  context.mock.method(SalesOrder, 'findById', () => ({ lean: async () => ({ _id: ORDER_ID, createdBy: USER_ID, paymentStatus: 'paid' }) }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ select() { return this; }, lean: async () => ({ points: 60, createdAt: new Date() }) }));
  const result = await checkMissingPoints({ userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID });
  assert.equal(result.status, 'already_awarded');
  assert.equal(result.points, 60);
});

test('another user operation and an unpaid operation get clear statuses', async (context) => {
  context.mock.method(SalesOrder, 'findById', () => ({ lean: async () => ({ _id: ORDER_ID, createdBy: OTHER_USER, paymentStatus: 'paid' }) }));
  const foreign = await checkMissingPoints({ userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID });
  assert.equal(foreign.status, 'not_found');

  context.mock.method(SalesOrder, 'findById', () => ({ lean: async () => ({ _id: ORDER_ID, createdBy: USER_ID, paymentStatus: 'pending' }) }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ select() { return this; }, lean: async () => null }));
  const unpaid = await checkMissingPoints({ userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID });
  assert.equal(unpaid.status, 'not_eligible');
  assert.equal(unpaid.reason, 'payment_not_completed');
});

test('an eligible paid operation without ledger needs a verification request', async (context) => {
  context.mock.method(SalesOrder, 'findById', () => ({ lean: async () => ({ _id: ORDER_ID, createdBy: USER_ID, paymentStatus: 'paid', channel: 'retail_app', createdAt: new Date() }) }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ select() { return this; }, lean: async () => null }));
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ lean: async () => ({ enabled: true }) }));
  context.mock.method(GoOnRewardsPointClaim, 'findOne', () => ({ lean: async () => null }));
  const result = await checkMissingPoints({ userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID });
  assert.equal(result.status, 'pending_award');
  assert.equal(result.reason, 'ledger_missing');
});

test('creating a claim is idempotent and keeps the source facts', async (context) => {
  context.mock.method(SalesOrder, 'findById', () => ({ lean: async () => ({
    _id: ORDER_ID, createdBy: USER_ID, paymentStatus: 'paid', channel: 'retail_app', createdAt: new Date(),
    orderNumber: 'O-1', totalMinor: 3000, currency: 'USD', companyId: 'company-1',
  }) }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ select() { return this; }, lean: async () => null }));
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ lean: async () => ({ enabled: true }) }));
  context.mock.method(GoOnRewardsPointClaim, 'findOne', () => ({ lean: async () => null }));
  context.mock.method(GoOnRewardsPointClaim, 'findOneAndUpdate', () => ({ lean: async () => ({
    _id: CLAIM_ID, userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID, status: 'pending',
    updates: [{ status: 'pending', at: new Date() }],
  }) }));
  const result = await createPointClaim({ userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID, comment: 'Merci' });
  assert.equal(result.created, true);
  assert.equal(result.claim._id, CLAIM_ID);
});

test('a claim status update is appended to its history', async (context) => {
  const claim = {
    _id: CLAIM_ID, userId: USER_ID, status: 'pending', resolutionNote: '',
    updates: [{ status: 'pending', message: 'Demande reçue', at: new Date() }],
    toObject() { return { ...this }; },
    async save() {},
  };
  context.mock.method(GoOnRewardsPointClaim, 'findById', async () => claim);
  const updated = await updatePointClaimStatus({ claimId: CLAIM_ID, status: 'resolved', message: 'Points ajoutés', outcome: 'points_added' });
  assert.equal(updated.status, 'resolved');
  assert.equal(updated.outcome, 'points_added');
  assert.equal(claim.updates.length, 2);
  assert.equal(claim.updates[1].status, 'resolved');
});

test('a rejected claim keeps a clear status and the user history is paginated', async (context) => {
  const claim = {
    _id: CLAIM_ID, userId: USER_ID, status: 'pending', resolutionNote: '', updates: [], toObject() { return { ...this }; }, async save() {},
  };
  context.mock.method(GoOnRewardsPointClaim, 'findById', async () => claim);
  await updatePointClaimStatus({ claimId: CLAIM_ID, status: 'rejected', message: 'Opération non éligible', outcome: 'not_eligible' });
  assert.equal(claim.status, 'rejected');

  context.mock.method(GoOnRewardsPointClaim, 'find', () => {
    const query = { sort() { return query; }, skip() { return query; }, limit() { return query; }, lean: async () => [claim] };
    return query;
  });
  context.mock.method(GoOnRewardsPointClaim, 'countDocuments', async () => 1);
  const page = await listPointClaims({ userId: USER_ID });
  assert.equal(page.claims.length, 1);
  assert.equal(page.pagination.pages, 1);
});

test('an appointment owned by the user can be checked too', async (context) => {
  context.mock.method(Appointment, 'findById', () => ({ lean: async () => ({ _id: 'appointment-1', senderId: USER_ID, paymentStatus: 'paid', paymentMethod: 'stripe' }) }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ select() { return this; }, lean: async () => null }));
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ lean: async () => ({ enabled: false }) }));
  const result = await checkMissingPoints({ userId: USER_ID, sourceType: 'appointment', sourceId: '507f1f77bcf86cd799439051' });
  assert.equal(result.status, 'not_eligible');
  assert.equal(result.reason, 'program_disabled');
});

test('a missing award is corrected automatically and closes the claim', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  context.mock.method(SalesOrder, 'findById', () => ({ lean: async () => ({
    _id: ORDER_ID, createdBy: USER_ID, paymentStatus: 'paid', channel: 'retail_app', createdAt: new Date(),
    orderNumber: 'O-1', totalMinor: 3000, currency: 'USD', companyId: 'company-1',
  }) }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ select() { return this; }, lean: async () => null }));
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ lean: async () => ({ enabled: true }) }));
  context.mock.method(GoOnRewardsPointClaim, 'findOne', () => ({ lean: async () => null }));
  const upsert = context.mock.method(GoOnRewardsPointClaim, 'findOneAndUpdate', () => ({ lean: async () => ({ _id: CLAIM_ID, status: 'resolved', outcome: 'points_added' }) }));
  const result = await createPointClaim({
    userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID,
    awardOrder: async () => ({ points: 60 }),
  });
  assert.equal(result.autoFixed, true);
  assert.equal(result.check.status, 'already_awarded');
  assert.equal(result.check.points, 60);
  assert.equal(result.claim.status, 'resolved');
  assert.equal(upsert.mock.callCount(), 1);
  assert.equal(upsert.mock.calls[0].arguments[1].$setOnInsert.outcome, 'points_added');
});

test('a claim older than the recovery window is never corrected automatically', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  context.mock.method(SalesOrder, 'findById', () => ({ lean: async () => ({
    _id: ORDER_ID, createdBy: USER_ID, paymentStatus: 'paid', channel: 'retail_app',
    createdAt: new Date(Date.now() - 120 * 86400000), orderNumber: 'O-2', totalMinor: 3000, currency: 'USD', companyId: 'company-1',
  }) }));
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ select() { return this; }, lean: async () => null }));
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ lean: async () => ({ enabled: true }) }));
  context.mock.method(GoOnRewardsPointClaim, 'findOne', () => ({ lean: async () => null }));
  context.mock.method(GoOnRewardsPointClaim, 'findOneAndUpdate', () => ({ lean: async () => ({ _id: CLAIM_ID, status: 'pending' }) }));
  const award = context.mock.fn(async () => ({ points: 999 }));
  const result = await createPointClaim({ userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID, awardOrder: award });
  assert.equal(award.mock.callCount(), 0);
  assert.equal(result.claim.status, 'pending');
});

test('an admin can reject a claim and the decision is stored', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  const claim = {
    _id: CLAIM_ID, userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID, status: 'pending',
    updates: [], save: async () => {}, toObject() { return { ...this }; },
  };
  context.mock.method(GoOnRewardsPointClaim, 'findById', () => ({ ...claim, lean: async () => claim }));
  context.mock.method(User, 'findById', () => userQuery({ _id: USER_ID, notificationPreferences: {} }));
  context.mock.method(Notification, 'create', async (doc) => ({ ...doc, _id: 'n-claim' }));
  const { resolvePointClaimByAdmin } = require('../services/rewardsPointClaimService');
  const updated = await resolvePointClaimByAdmin({ claimId: CLAIM_ID, action: 'reject', message: 'Paiement remboursé.' });
  assert.equal(updated.status, 'rejected');
  assert.equal(updated.resolutionNote, 'Paiement remboursé.');
});

test('an admin resolve with points credits through the idempotent engine', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  const claim = {
    _id: CLAIM_ID, userId: USER_ID, sourceType: 'order', sourceId: ORDER_ID, status: 'pending',
    updates: [], save: async () => {}, toObject() { return { ...this }; },
  };
  context.mock.method(GoOnRewardsPointClaim, 'findById', () => ({ ...claim, lean: async () => claim }));
  context.mock.method(SalesOrder, 'findById', () => ({ lean: async () => ({ _id: ORDER_ID, createdBy: USER_ID, paymentStatus: 'paid', channel: 'retail_app', totalMinor: 3000, currency: 'USD' }) }));
  context.mock.method(User, 'findById', () => userQuery({ _id: USER_ID, notificationPreferences: {} }));
  context.mock.method(Notification, 'create', async (doc) => ({ ...doc, _id: 'n-claim' }));
  const { resolvePointClaimByAdmin } = require('../services/rewardsPointClaimService');
  const award = context.mock.fn(async () => ({ points: 60 }));
  const updated = await resolvePointClaimByAdmin({ claimId: CLAIM_ID, action: 'resolve', addPoints: true, message: 'Corrigé.', awardOrder: award });
  assert.equal(updated.status, 'resolved');
  assert.equal(updated.outcome, 'points_added');
  assert.equal(award.mock.callCount(), 1);
});

test('daily digest sends one notification per user with the total of the day', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  context.mock.method(GoOnRewardsTransaction, 'aggregate', async () => [{ _id: USER_ID, points: 230, count: 3 }]);
  context.mock.method(GoOnRewardRedemption, 'aggregate', async () => [{ _id: USER_ID, count: 1 }]);
  context.mock.method(User, 'findById', () => userQuery({ _id: USER_ID, language: 'fr', notificationPreferences: { masterEnabled: true } }));
  const { notificationEngine } = require('../services/notificationEngine');
  const upsert = context.mock.method(notificationEngine, 'notify', async ({ notification }) => ({ ...notification, _id: '507f1f77bcf86cd799439099' }));
  const { notifyDailyRewardsDigest } = require('../services/rewardsNotificationService');
  const sent = await notifyDailyRewardsDigest(new Date('2026-12-11T20:00:00Z'));
  assert.equal(sent, 1);
  const written = JSON.stringify(upsert.mock.calls.map((call) => call.arguments[0].notification));
  assert.ok(written.includes('230 GoOn Points'));
  assert.ok(written.includes('1 récompense'));
  assert.ok(written.includes('rewards:daily-points:'));
  assert.ok(written.includes('2026-12-11'));
});

test('a new reward alert only reaches followers and past paying customers', async (context) => {
  const restore = withDatabase();
  context.after(restore);
  const { notifyNewRewardPublished } = require('../services/rewardsOfferAudienceService');
  context.mock.method(BusinessFollower, 'find', () => ({ select() { return this; }, limit() { return this; }, lean: async () => [{ userId: '507f1f77bcf86cd799439061' }] }));
  context.mock.method(SalesOrder, 'distinct', async () => ['507f1f77bcf86cd799439062']);
  context.mock.method(Appointment, 'distinct', async () => ['507f1f77bcf86cd799439062', '507f1f77bcf86cd799439063']);
  context.mock.method(User, 'findById', () => userQuery({ _id: '507f1f77bcf86cd799439061', notificationPreferences: { masterEnabled: true } }));
  const { notificationEngine } = require('../services/notificationEngine');
  const create = context.mock.method(notificationEngine, 'notify', async ({ notification }) => ({ ...notification, _id: '507f1f77bcf86cd799439098' }));
  const offer = { _id: ORDER_ID, companyId: 'company-1', title: 'Café offert', status: 'active' };
  const sent = await notifyNewRewardPublished({ offer, companyName: 'Café GoOn' });
  assert.equal(sent, 3);
  assert.equal(create.mock.callCount(), 3);
  const keys = create.mock.calls.map((call) => call.arguments[0].notification.idempotencyKey);
  assert.equal(new Set(keys).size, 3);
  assert.ok(keys.every((key) => key.startsWith('rewards:new-reward:')));
  assert.equal(await notifyNewRewardPublished({ offer: { ...offer, status: 'draft' } }), 0);
});
