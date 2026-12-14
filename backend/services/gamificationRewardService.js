'use strict';

const mongoose = require('mongoose');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');

const MAX_GRANT = 10000;
const SOURCE_TYPES = new Set(['gamification_badge', 'gamification_mission', 'gamification_streak', 'gamification_challenge']);

async function defaultRunTransaction(operation) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await operation(session); });
    return result;
  } finally {
    await session.endSession();
  }
}

function createGamificationRewardService({
  accounts = GoOnRewardsAccount,
  transactions = GoOnRewardsTransaction,
  runTransaction = defaultRunTransaction,
} = {}) {
  /**
   * Credits real GoOn Points for a gamification reward.
   * The idempotency key makes retries (and double syncs) harmless.
   */
  async function grant({ userId, points, sourceType, sourceId, description = '' } = {}) {
    const amount = Math.round(Number(points));
    if (!userId || !SOURCE_TYPES.has(sourceType) || !sourceId) return { granted: 0, duplicate: false };
    if (!Number.isSafeInteger(amount) || amount < 1) return { granted: 0, duplicate: false };
    if (amount > MAX_GRANT) throw new Error('Le bonus de gamification est trop élevé.');
    const idempotencyKey = `gamification:${sourceType}:${userId}:${String(sourceId)}`.slice(0, 180);
    try {
      return await runTransaction(async (session) => {
        const existing = await transactions.findOne({ idempotencyKey }).session(session || null).lean();
        if (existing) return { granted: 0, duplicate: true };
        const account = await accounts.findOneAndUpdate(
          { userId },
          { $inc: { availablePoints: amount, lifetimeEarnedPoints: amount }, $setOnInsert: { userId } },
          { upsert: true, new: true, session: session || undefined },
        );
        await transactions.create([{
          userId, accountId: account._id, type: 'earn', points: amount,
          balanceAfter: account.availablePoints, sourceType, sourceId: String(sourceId),
          idempotencyKey,
          description: String(description || 'Bonus GoOn').slice(0, 200),
        }], { session: session || undefined });
        return { granted: amount, duplicate: false, balanceAfter: account.availablePoints };
      });
    } catch (error) {
      if (error?.code === 11000) return { granted: 0, duplicate: true };
      throw error;
    }
  }

  return { grant };
}

const gamificationRewardService = createGamificationRewardService();

module.exports = { createGamificationRewardService, gamificationRewardService, MAX_GRANT };
