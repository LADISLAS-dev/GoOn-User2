const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const { cancelRewardRedemption } = require('../services/goOnRewardOfferService');

const USER_ID = '507f1f77bcf86cd799439011';
const REDEMPTION_ID = '507f1f77bcf86cd799439021';
const OFFER_ID = '507f1f77bcf86cd799439031';

const sessionMock = () => ({ withTransaction: async (callback) => callback(), endSession: async () => {} });

test('a user cancels an unused reservation and the points return in one transaction', async (context) => {
  const session = sessionMock();
  context.mock.method(mongoose, 'startSession', async () => session);
  const closure = context.mock.method(GoOnRewardRedemption, 'findOneAndUpdate', () => ({
    pointsSpent: 50, offerId: OFFER_ID, _id: REDEMPTION_ID, status: 'cancelled',
  }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 120 }));
  const stock = context.mock.method(GoOnRewardOffer, 'updateOne', async () => ({ matchedCount: 1, modifiedCount: 1 }));
  const ledger = context.mock.method(GoOnRewardsTransaction, 'create', async () => [{}]);

  const result = await cancelRewardRedemption({ userId: USER_ID, redemptionId: REDEMPTION_ID });
  assert.deepEqual(result, { redemptionId: REDEMPTION_ID, status: 'cancelled', pointsReturned: 50, availablePoints: 120 });
  assert.equal(closure.mock.calls[0].arguments[0].status, 'reserved');
  assert.equal(closure.mock.calls[0].arguments[0].userId, USER_ID);
  assert.ok(closure.mock.calls[0].arguments[0].expiresAt.$gt instanceof Date);
  assert.equal(stock.mock.calls[0].arguments[1].$inc.reservedQuantity, -1);
  const entry = ledger.mock.calls[0].arguments[0][0];
  assert.equal(entry.type, 'reverse');
  assert.equal(entry.points, 50);
  assert.equal(entry.idempotencyKey, `reward-cancel:${REDEMPTION_ID}`);
});

test('an expired or already used reservation cannot be cancelled', async (context) => {
  context.mock.method(mongoose, 'startSession', async () => sessionMock());
  context.mock.method(GoOnRewardRedemption, 'findOneAndUpdate', async () => null);
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 120 }));
  await assert.rejects(cancelRewardRedemption({ userId: USER_ID, redemptionId: REDEMPTION_ID }), { status: 409 });
  assert.equal(account.mock.callCount(), 0);
});

test('an invalid reservation id is refused before any write', async () => {
  await assert.rejects(cancelRewardRedemption({ userId: USER_ID, redemptionId: 'nope' }), { status: 404 });
});
