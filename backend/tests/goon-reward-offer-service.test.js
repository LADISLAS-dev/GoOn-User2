const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { normalizeOffer, isOfferAvailable, RESERVATION_MINUTES, MAX_POINTS_COST, reserveReward } = require('../services/goOnRewardOfferService');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');

test('reward offer input normalizes limits and rejects invalid points, quantity and dates', () => {
  const normalized = normalizeOffer({ title: 'Coffee', description: 'One drink', pointsCost: '250', quantityLimit: '', status: 'active', startsAt: '', expiresAt: '', conditions: 'Show the code in store' });
  assert.equal(normalized.pointsCost, 250);
  assert.equal(normalized.quantityLimit, null);
  assert.equal(normalized.status, 'active');
  for (const change of [{ pointsCost: 0 }, { pointsCost: MAX_POINTS_COST + 1 }, { pointsCost: 1.5 }, { quantityLimit: 0 }, { quantityLimit: 1000001 }, { title: '' }, { status: 'unknown' }]) {
    assert.throws(() => normalizeOffer({ title: 'Coffee', pointsCost: 250, quantityLimit: null, status: 'active', ...change }), { status: 400 });
  }
  assert.throws(() => normalizeOffer({ title: 'Coffee', pointsCost: 250, status: 'active', startsAt: '2026-12-10', expiresAt: '2026-12-09' }), { status: 400 });
});

test('reward offer availability respects status, dates and reserved inventory', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  assert.equal(isOfferAvailable({ status: 'active', startsAt: null, expiresAt: null, quantityLimit: 5, redeemedQuantity: 2, reservedQuantity: 2 }, now), true);
  assert.equal(isOfferAvailable({ status: 'active', quantityLimit: 5, redeemedQuantity: 3, reservedQuantity: 2 }, now), false);
  assert.equal(isOfferAvailable({ status: 'draft' }, now), false);
  assert.equal(isOfferAvailable({ status: 'active', startsAt: new Date('2026-12-08'), expiresAt: null }, now), false);
  assert.equal(isOfferAvailable({ status: 'active', startsAt: null, expiresAt: now }, now), false);
});

test('reward redemption codes have a bounded reservation period', () => {
  assert.equal(RESERVATION_MINUTES, 30);
  assert.ok(RESERVATION_MINUTES > 0 && RESERVATION_MINUTES <= 60);
});

test('idempotent reward replay preserves the reservation code and returns no plaintext replacement', async (context) => {
  const now = new Date('2026-12-07T12:00:00Z');
  const originalHash = 'original-code-hash';
  context.mock.method(GoOnRewardRedemption, 'find', () => ({ select() { return this; }, limit() { return this; }, lean: async () => [] }));
  context.mock.method(GoOnRewardRedemption, 'findOne', () => ({ session: async () => ({
    _id: '507f1f77bcf86cd799439011', offerId: '507f1f77bcf86cd799439012', status: 'reserved', expiresAt: new Date('2026-12-07T12:30:00Z'), pointsSpent: 250,
    redemptionCodeHash: originalHash,
  }) }));
  const session = { withTransaction: async (callback) => callback(), endSession: async () => {} };
  context.mock.method(mongoose, 'startSession', async () => session);

  const result = await reserveReward({
    offerId: '507f1f77bcf86cd799439012',
    userId: '507f1f77bcf86cd799439013',
    idempotencyKey: 'reservation-123',
    now,
  });

  assert.equal(result.redemptionCode, null);
  assert.equal(result.pointsSpent, 250);
});

test('idempotent reward replay rejects reuse for a different offer', async (context) => {
  const now = new Date('2026-12-07T12:00:00Z');
  context.mock.method(GoOnRewardRedemption, 'find', () => ({ select() { return this; }, limit() { return this; }, lean: async () => [] }));
  context.mock.method(GoOnRewardRedemption, 'findOne', () => ({ session: async () => ({
    _id: '507f1f77bcf86cd799439011', offerId: '507f1f77bcf86cd799439099', status: 'reserved', expiresAt: new Date('2026-12-07T12:30:00Z'), pointsSpent: 250,
  }) }));
  const session = { withTransaction: async (callback) => callback(), endSession: async () => {} };
  context.mock.method(mongoose, 'startSession', async () => session);

  await assert.rejects(reserveReward({
    offerId: '507f1f77bcf86cd799439012',
    userId: '507f1f77bcf86cd799439013',
    idempotencyKey: 'reservation-456',
    now,
  }), { status: 409 });
});
