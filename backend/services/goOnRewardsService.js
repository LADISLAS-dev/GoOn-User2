'use strict';

const mongoose = require('mongoose');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const GoOnRewardsRule = require('../models/GoOnRewardsRule');
const SalesOrder = require('../models/SalesOrder');
const { getMinorUnitScale } = require('./loyaltyService');
const { logAuditEvent } = require('./auditLogService');

const { EVENT_RULE_KEYS } = GoOnRewardsRule;

const MAX_MANUAL_POINTS = 10000000;
const MIN_REASON_LENGTH = 8;
const MAX_REASON_LENGTH = 500;
// Above this amount in one award, the entry is journaled for admin review. It is not blocked.
const SUSPICIOUS_POINTS = 50000;
const SYSTEM_REQUEST = { ip: '', get: () => '' };

function rewardsError(message, status) {
  return Object.assign(new Error(message), { status });
}

function normalizeReason(reason) {
  const value = String(reason || '').trim();
  if (value.length < MIN_REASON_LENGTH || value.length > MAX_REASON_LENGTH) {
    throw rewardsError('Indique un motif de 8 à 500 caractères.', 400);
  }
  return value;
}

function normalizeAdjustment({ userId, points, reason }) {
  if (!mongoose.Types.ObjectId.isValid(String(userId || ''))) throw rewardsError('Identifiant utilisateur invalide.', 400);
  const amount = Number(points);
  if (!Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > MAX_MANUAL_POINTS) {
    throw rewardsError('Indique un nombre de points entier, différent de zéro et limité à 10 000 000.', 400);
  }
  return { userId: String(userId), points: amount, reason: normalizeReason(reason) };
}

function startOfUtcDay(now = new Date()) {
  const date = new Date(now);
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

function calculateGlobalOrderPoints(amountMinor, currency, rate, cap) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return 0;
  if (!Number.isSafeInteger(rate) || rate < 1 || rate > 1000) return 0;
  if (!Number.isSafeInteger(cap) || cap < 1 || cap > 10000000) return 0;
  return Math.min(cap, Math.floor((amountMinor * rate) / getMinorUnitScale(currency)));
}

async function earnedPointsToday(userId) {
  const userFilter = mongoose.Types.ObjectId.isValid(String(userId))
    ? new mongoose.Types.ObjectId(String(userId))
    : userId;
  const rows = await GoOnRewardsTransaction.aggregate([
    { $match: { userId: userFilter, type: 'earn', createdAt: { $gte: startOfUtcDay() } } },
    { $group: { _id: null, points: { $sum: '$points' } } },
  ]);
  return Number(rows?.[0]?.points || 0);
}

/** Caps an award to the remaining daily allowance. 0 means no cap is configured. */
async function applyDailyLimit({ userId, points, dailyLimit }) {
  const limit = Number(dailyLimit || 0);
  if (!Number.isSafeInteger(limit) || limit <= 0) return points;
  const earned = await earnedPointsToday(userId);
  return Math.min(points, Math.max(0, limit - earned));
}

async function journalRewardsEvent(event) {
  try {
    await logAuditEvent(SYSTEM_REQUEST, { scope: 'platform', actorType: 'system', ...event });
  } catch (error) {
    console.warn('GoOn Rewards audit failed:', error?.message || error);
  }
}

/** One reward attempt, with a reason code for the recovery report. */
async function awardGoOnPointsOutcome({ userId, sourceType, sourceId, eligibleAmount, currency, description }, session) {
  if (!session) throw Object.assign(new Error('GoOn Rewards requires the payment transaction.'), { code: 'REWARDS_TRANSACTION_REQUIRED', status: 503 });
  const key = `${sourceType}:${String(sourceId)}`;
  const rule = await GoOnRewardsRule.findOne({ key: 'paid_order' }).session(session).lean();
  if (!rule?.enabled) return { points: 0, code: 'SOURCE_NOT_ELIGIBLE' };
  const existing = await GoOnRewardsTransaction.findOne({ idempotencyKey: key }).session(session).lean();
  if (existing) return { points: 0, code: 'ALREADY_REWARDED' };
  const basePoints = calculateGlobalOrderPoints(eligibleAmount, currency, Number(rule.pointsPerMajorUnit), Number(rule.maxPointsPerOrder));
  if (!basePoints) return { points: 0, code: 'SOURCE_NOT_ELIGIBLE' };
  const points = await applyDailyLimit({ userId, points: basePoints, dailyLimit: rule.dailyPointsLimitPerUser });
  if (points < 1) {
    await journalRewardsEvent({
      action: 'rewards.daily_limit_reached', entityType: 'rewards_account', entityId: String(userId),
      changedFields: ['availablePoints'], reason: `Plafond journalier atteint (${rule.dailyPointsLimitPerUser} points).`,
    });
    return { points: 0, code: 'DAILY_LIMIT_REACHED' };
  }
  const account = await GoOnRewardsAccount.findOneAndUpdate(
    { userId },
    { $inc: { availablePoints: points, lifetimeEarnedPoints: points }, $setOnInsert: { userId } },
    { upsert: true, new: true, session },
  );
  if (!account) throw Object.assign(new Error('GoOn Rewards account unavailable.'), { code: 'ACCOUNT_ERROR' });
  const [transaction] = await GoOnRewardsTransaction.create([{
    userId, accountId: account._id, type: 'earn', points,
    balanceAfter: account.availablePoints, sourceType, sourceId: String(sourceId),
    idempotencyKey: key, description,
  }], { session });
  // The alert threshold is configurable. It never blocks the award or the payment.
  const alertThreshold = Number(rule.suspiciousAwardThreshold ?? SUSPICIOUS_POINTS);
  const alertEnabled = rule.suspiciousAwardAlertEnabled !== false;
  if (alertEnabled && alertThreshold > 0 && points >= alertThreshold) {
    await journalRewardsEvent({
      action: 'rewards.suspicious_award', entityType: 'rewards_transaction', entityId: String(transaction?._id || key),
      changedFields: ['points'], reason: `Gain inhabituel de ${points} points (seuil ${alertThreshold}).`,
    });
  }
  return { points, code: null };
}

async function awardGoOnPoints(args, session) {
  return (await awardGoOnPointsOutcome(args, session)).points;
}

/** Maps a technical error to a stable, non-sensitive recovery code. */
function classifyRewardsError(error) {
  if (error?.code === 'ACCOUNT_ERROR') return 'ACCOUNT_ERROR';
  if (error?.code === 11000) return 'ALREADY_REWARDED';
  if (error?.code === 20 || error?.codeName === 'IllegalOperation' || error?.code === 'REWARDS_TRANSACTION_REQUIRED') return 'TRANSACTION_ERROR';
  if (error?.name === 'ValidationError' || error?.name === 'CastError' || error?.status === 400) return 'INVALID_SOURCE';
  if (error?.name === 'MongoServerError' || error?.name === 'MongoNetworkError') return 'DATABASE_ERROR';
  return 'UNKNOWN_ERROR';
}

/** Runs one award in its own transaction and returns a reason code instead of throwing. */
async function withRewardsOutcome(operation) {
  let session;
  try {
    session = await mongoose.startSession();
    let value = { points: 0, code: 'UNKNOWN_ERROR' };
    await session.withTransaction(async () => { value = await operation(session); });
    return value;
  } catch (error) {
    const code = classifyRewardsError(error);
    console.warn('GoOn Rewards award failed:', code, error?.message || error);
    return { points: 0, code };
  } finally {
    if (session) await session.endSession();
  }
}

async function awardGoOnPointsForPaidOrderResult(order) {
  if (!order?.createdBy || !['restaurant_app', 'retail_app'].includes(order.channel) || order.paymentStatus !== 'paid' || !order._id) {
    return { points: 0, code: 'SOURCE_NOT_ELIGIBLE' };
  }
  const eligibleAmount = Math.max(0, Number(order.totalMinor || 0) - Number(order.tipMinor || 0) - Number(order.deliveryFeeMinor || 0));
  // Points are reported once per day by the Rewards digest, not one notification per order.
  return withRewardsOutcome((session) => awardGoOnPointsOutcome({
    userId: order.createdBy, sourceType: 'paid_order', sourceId: order._id, eligibleAmount, currency: order.currency, description: 'GoOn Points for a paid order',
  }, session));
}

async function awardGoOnPointsForPaidAppointmentResult(appointment) {
  if (!appointment?._id || !appointment.senderId || !['stripe', 'paypal'].includes(appointment.paymentMethod)
    || appointment.paymentStatus !== 'paid' || !Number.isSafeInteger(appointment.totalMinor)
    || appointment.totalMinor < 1 || appointment.paidMinor !== appointment.totalMinor) {
    return { points: 0, code: 'SOURCE_NOT_ELIGIBLE' };
  }
  return withRewardsOutcome((session) => awardGoOnPointsOutcome({
    userId: appointment.senderId, sourceType: 'paid_appointment', sourceId: appointment._id, eligibleAmount: appointment.totalMinor, currency: appointment.currency, description: 'GoOn Points for a paid appointment',
  }, session));
}

async function awardGoOnPointsForPaidOrder(order, { session } = {}) {
  if (!order?.createdBy || !['restaurant_app', 'retail_app'].includes(order.channel) || order.paymentStatus !== 'paid' || !order._id) return 0;
  const eligibleAmount = Math.max(0, Number(order.totalMinor || 0) - Number(order.tipMinor || 0) - Number(order.deliveryFeeMinor || 0));
  return awardGoOnPoints({ userId: order.createdBy, sourceType: 'paid_order', sourceId: order._id, eligibleAmount, currency: order.currency, description: 'GoOn Points for a paid order' }, session);
}

async function awardGoOnPointsForPaidAppointment(appointment, { session } = {}) {
  if (!appointment?._id || !appointment.senderId || !['stripe', 'paypal'].includes(appointment.paymentMethod)
    || appointment.paymentStatus !== 'paid' || !Number.isSafeInteger(appointment.totalMinor)
    || appointment.totalMinor < 1 || appointment.paidMinor !== appointment.totalMinor) return 0;
  return awardGoOnPoints({ userId: appointment.senderId, sourceType: 'paid_appointment', sourceId: appointment._id, eligibleAmount: appointment.totalMinor, currency: appointment.currency, description: 'GoOn Points for a paid appointment' }, session);
}

/**
 * Runs one ledger operation in its own MongoDB transaction.
 * A Rewards failure must never fail a payment, so errors are logged and swallowed.
 * A duplicate idempotency key means the operation already happened: it is a no-op.
 */
async function withRewardsTransaction(operation) {
  let session;
  try {
    session = await mongoose.startSession();
    let result = 0;
    await session.withTransaction(async () => { result = await operation(session); });
    return result;
  } catch (error) {
    if (error?.code === 11000) return 0;
    console.warn('GoOn Rewards operation skipped:', error?.message || error);
    return 0;
  } finally {
    if (session) await session.endSession();
  }
}

async function awardGoOnPointsForPaidOrderSafely(order) {
  return (await awardGoOnPointsForPaidOrderResult(order)).points;
}

async function awardGoOnPointsForPaidAppointmentSafely(appointment) {
  return (await awardGoOnPointsForPaidAppointmentResult(appointment)).points;
}

/** Awards a fixed event rule once per source. Idempotent on `key:sourceId`. */
async function awardGoOnPointsForEvent({ userId, key, sourceId, description = '' }) {
  if (!EVENT_RULE_KEYS.includes(String(key)) || !userId || !sourceId) return 0;
  return withRewardsTransaction(async (session) => {
    const rule = await GoOnRewardsRule.findOne({ key }).session(session).lean();
    if (!rule?.enabled) return 0;
    const fixedPoints = Number(rule.fixedPoints || 0);
    if (!Number.isSafeInteger(fixedPoints) || fixedPoints < 1) return 0;
    const ledgerKey = `${key}:${String(sourceId)}`;
    const existing = await GoOnRewardsTransaction.findOne({ idempotencyKey: ledgerKey }).session(session).lean();
    if (existing) return 0;
    const limitRule = await GoOnRewardsRule.findOne({ key: 'paid_order' }).session(session).lean();
    const points = await applyDailyLimit({ userId, points: fixedPoints, dailyLimit: limitRule?.dailyPointsLimitPerUser });
    if (points < 1) return 0;
    const account = await GoOnRewardsAccount.findOneAndUpdate(
      { userId },
      { $inc: { availablePoints: points, lifetimeEarnedPoints: points }, $setOnInsert: { userId } },
      { upsert: true, new: true, session },
    );
    await GoOnRewardsTransaction.create([{
      userId, accountId: account._id, type: 'earn', points,
      balanceAfter: account.availablePoints, sourceType: key, sourceId: String(sourceId),
      idempotencyKey: ledgerKey, description: description || `GoOn Points for ${key}`,
    }], { session });
    return points;
  });
}

/** Manual admin adjustment. Always writes a ledger entry, never touches the balance alone. */
async function adjustGoOnPoints({ userId, points, reason, actorId = null, requestId = '' }) {
  const input = normalizeAdjustment({ userId, points, reason });
  const credit = input.points > 0;
  const amount = Math.abs(input.points);
  const ledgerKey = `admin-adjust:${String(requestId || new mongoose.Types.ObjectId())}`;
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const existing = await GoOnRewardsTransaction.findOne({ idempotencyKey: ledgerKey }).session(session).lean();
      if (existing) {
        result = {
          transactionId: String(existing._id),
          availableBefore: credit ? existing.balanceAfter - existing.points : existing.balanceAfter + existing.points,
          availableAfter: existing.balanceAfter,
          points: existing.points,
          direction: existing.direction,
          duplicate: true,
        };
        return;
      }
      const account = credit
        ? await GoOnRewardsAccount.findOneAndUpdate(
          { userId: input.userId },
          { $inc: { availablePoints: amount }, $setOnInsert: { userId: input.userId } },
          { upsert: true, new: true, session },
        )
        : await GoOnRewardsAccount.findOneAndUpdate(
          { userId: input.userId, availablePoints: { $gte: amount } },
          { $inc: { availablePoints: -amount } },
          { new: true, session },
        );
      if (!account) throw rewardsError('Le solde de l’utilisateur est insuffisant pour ce retrait.', 409);
      const [transaction] = await GoOnRewardsTransaction.create([{
        userId: input.userId, accountId: account._id, type: 'adjust',
        direction: credit ? 'credit' : 'debit', points: amount,
        balanceAfter: account.availablePoints, sourceType: 'admin',
        sourceId: String(actorId || 'system'), idempotencyKey: ledgerKey,
        description: input.reason,
      }], { session });
      result = {
        transactionId: String(transaction._id),
        availableBefore: credit ? account.availablePoints - amount : account.availablePoints + amount,
        availableAfter: account.availablePoints,
        points: amount,
        direction: credit ? 'credit' : 'debit',
        duplicate: false,
      };
    });
  } catch (error) {
    if (error?.code === 11000) throw rewardsError('Cet ajustement a déjà été enregistré.', 409);
    throw error;
  } finally {
    await session.endSession();
  }
  return result;
}

async function reverseTransactionWithSession({ transactionId, reason, actorId, keyPrefix }, session) {
  const original = await GoOnRewardsTransaction.findById(transactionId).session(session);
  if (!original) throw rewardsError('Transaction introuvable.', 404);
  const reversible = original.type === 'earn' || (original.type === 'adjust' && original.direction === 'credit');
  if (!reversible) throw rewardsError('Seuls les gains de points peuvent être annulés.', 409);
  if (original.reversalOf) throw rewardsError('Cette transaction est déjà une contre-écriture.', 409);
  const existing = await GoOnRewardsTransaction.findOne({ reversalOf: original._id }).session(session).lean();
  if (existing) throw rewardsError('Cette transaction a déjà été annulée.', 409);
  const points = Number(original.points || 0);
  if (!Number.isSafeInteger(points) || points < 1) throw rewardsError('Le montant de cette transaction est invalide.', 409);
  const filter = { userId: original.userId, availablePoints: { $gte: points } };
  const increments = { availablePoints: -points };
  if (original.type === 'earn') {
    filter.lifetimeEarnedPoints = { $gte: points };
    increments.lifetimeEarnedPoints = -points;
  }
  const account = await GoOnRewardsAccount.findOneAndUpdate(filter, { $inc: increments }, { new: true, session });
  if (!account) throw rewardsError('Le solde actuel ne permet pas cette annulation. Ajustez le solde d’abord.', 409);
  const [transaction] = await GoOnRewardsTransaction.create([{
    userId: original.userId, accountId: account._id, type: 'reverse', points,
    balanceAfter: account.availablePoints,
    sourceType: actorId ? 'admin' : original.sourceType,
    sourceId: String(original._id),
    idempotencyKey: `${keyPrefix}:${String(original._id)}`,
    reversalOf: original._id,
    description: String(reason).slice(0, 200),
  }], { session });
  return {
    transactionId: String(transaction._id),
    reversedTransactionId: String(original._id),
    points,
    availableAfter: account.availablePoints,
  };
}

async function reverseGoOnRewardsTransaction({ transactionId, reason, actorId }) {
  if (!mongoose.Types.ObjectId.isValid(String(transactionId || ''))) throw rewardsError('Identifiant de transaction invalide.', 400);
  const motive = normalizeReason(reason);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await reverseTransactionWithSession({ transactionId: String(transactionId), reason: motive, actorId, keyPrefix: 'admin-reverse' }, session);
    });
    return result;
  } catch (error) {
    if (error?.code === 11000) throw rewardsError('Cette transaction a déjà été annulée.', 409);
    throw error;
  } finally {
    await session.endSession();
  }
}

/** Reverses the points earned by one paid source (order, appointment). Never throws. */
async function reverseGoOnPointsForSource({ sourceType, sourceId, reason }) {
  try {
    const original = await GoOnRewardsTransaction.findOne({ type: 'earn', sourceType, sourceId: String(sourceId) }).lean();
    if (!original) return 0;
    const session = await mongoose.startSession();
    try {
      let points = 0;
      await session.withTransaction(async () => {
        const result = await reverseTransactionWithSession({ transactionId: String(original._id), reason, actorId: null, keyPrefix: 'auto-reverse' }, session);
        points = result.points;
      });
      return points;
    } finally {
      await session.endSession();
    }
  } catch (error) {
    if (error?.status === 409) return 0;
    console.warn('GoOn Rewards reversal skipped:', error?.message || error);
    return 0;
  }
}

async function reverseGoOnPointsForCancelledOrder(order) {
  if (!order?._id) return 0;
  return reverseGoOnPointsForSource({
    sourceType: 'paid_order',
    sourceId: order._id,
    reason: 'Commande annulée : reprise des points gagnés.',
  });
}

/** Retries reversals that failed after a cancellation. Bounded and idempotent. */
async function reconcileCancelledOrderRewards({ limit = 100, sinceDays = 30 } = {}) {
  const since = new Date(Date.now() - sinceDays * 86400000);
  const earned = await GoOnRewardsTransaction.find({ type: 'earn', sourceType: 'paid_order', createdAt: { $gte: since } })
    .select('_id sourceId').limit(limit).lean();
  if (!earned.length) return 0;
  const reversed = await GoOnRewardsTransaction.find({ reversalOf: { $in: earned.map((row) => row._id) } })
    .select('reversalOf').lean();
  const reversedIds = new Set(reversed.map((row) => String(row.reversalOf)));
  const pending = earned.filter((row) => !reversedIds.has(String(row._id)));
  if (!pending.length) return 0;
  const orderIds = pending.map((row) => row.sourceId).filter((id) => mongoose.Types.ObjectId.isValid(String(id)));
  if (!orderIds.length) return 0;
  const orders = await SalesOrder.find({ _id: { $in: orderIds } }).select('_id status').lean();
  const cancelled = new Set(orders.filter((order) => order.status === 'cancelled').map((order) => String(order._id)));
  let count = 0;
  for (const row of pending) {
    if (!cancelled.has(String(row.sourceId))) continue;
    const points = await reverseGoOnPointsForSource({
      sourceType: 'paid_order',
      sourceId: row.sourceId,
      reason: 'Commande annulée : reprise des points gagnés.',
    });
    if (points) count += 1;
  }
  return count;
}

module.exports = {
  MAX_MANUAL_POINTS,
  SUSPICIOUS_POINTS,
  calculateGlobalOrderPoints,
  normalizeReason,
  normalizeAdjustment,
  awardGoOnPointsForPaidOrder,
  awardGoOnPointsForPaidAppointment,
  awardGoOnPointsForPaidOrderSafely,
  awardGoOnPointsForPaidAppointmentSafely,
  awardGoOnPointsForPaidOrderResult,
  awardGoOnPointsForPaidAppointmentResult,
  classifyRewardsError,
  awardGoOnPointsForEvent,
  adjustGoOnPoints,
  reverseGoOnRewardsTransaction,
  reverseGoOnPointsForSource,
  reverseGoOnPointsForCancelledOrder,
  reconcileCancelledOrderRewards,
};
