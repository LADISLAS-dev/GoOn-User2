const crypto = require('node:crypto');
const mongoose = require('mongoose');
const GoOnRewardAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const { notifyRewardsEvent } = require('./rewardsNotificationService');
const { publishIntegrationEventSafe } = require('./integrationEventService');

const MAX_POINTS_COST = 10000000;
const RESERVATION_MINUTES = 30;

function validationError(message, status = 400) { return Object.assign(new Error(message), { status }); }

function normalizeOffer(input = {}, { allowPartial = false } = {}) {
  const output = {};
  if (!allowPartial || Object.hasOwn(input, 'title')) {
    output.title = String(input.title || '').trim();
    if (output.title.length < 2 || output.title.length > 120) throw validationError('Le titre doit contenir de 2 à 120 caractères.');
  }
  if (!allowPartial || Object.hasOwn(input, 'description')) {
    output.description = String(input.description || '').trim();
    if (output.description.length > 1000) throw validationError('La description dépasse 1 000 caractères.');
  }
  if (!allowPartial || Object.hasOwn(input, 'pointsCost')) {
    output.pointsCost = Number(input.pointsCost);
    if (!Number.isSafeInteger(output.pointsCost) || output.pointsCost < 1 || output.pointsCost > MAX_POINTS_COST) throw validationError('Le coût doit être compris entre 1 et 10 000 000 points.');
  }
  if (!allowPartial || Object.hasOwn(input, 'quantityLimit')) {
    output.quantityLimit = input.quantityLimit == null || input.quantityLimit === '' ? null : Number(input.quantityLimit);
    if (output.quantityLimit != null && (!Number.isSafeInteger(output.quantityLimit) || output.quantityLimit < 1 || output.quantityLimit > 1000000)) throw validationError('La quantité doit être comprise entre 1 et 1 000 000.');
  }
  if (!allowPartial || Object.hasOwn(input, 'status')) {
    output.status = String(input.status || 'draft').trim().toLowerCase();
    if (!['draft', 'active', 'archived'].includes(output.status)) throw validationError('Statut de récompense invalide.');
    if (output.status === 'active' && input.quantityLimit != null && input.quantityLimit !== '' && Number(input.quantityLimit) < 1) throw validationError('Le stock doit être positif pour publier la récompense.');
  }
  if (!allowPartial || Object.hasOwn(input, 'startsAt')) output.startsAt = input.startsAt ? new Date(input.startsAt) : null;
  if (!allowPartial || Object.hasOwn(input, 'expiresAt')) output.expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  for (const field of ['startsAt', 'expiresAt']) if (Object.hasOwn(output, field) && output[field] && !Number.isFinite(output[field].getTime())) throw validationError('La période de la récompense est invalide.');
  const start = output.startsAt ?? input.startsAt;
  const end = output.expiresAt ?? input.expiresAt;
  if (start && end && new Date(start) >= new Date(end)) throw validationError('La date d’expiration doit être postérieure à la date de début.');
  if (!allowPartial || Object.hasOwn(input, 'conditions')) {
    output.conditions = String(input.conditions || '').trim();
    if (output.conditions.length > 500) throw validationError('Les conditions dépassent 500 caractères.');
  }
  return output;
}

function isOfferAvailable(offer, now = new Date()) {
  return offer?.status === 'active'
    && (!offer.startsAt || new Date(offer.startsAt) <= now)
    && (!offer.expiresAt || new Date(offer.expiresAt) > now)
    && (offer.quantityLimit == null || Number(offer.redeemedQuantity || 0) + Number(offer.reservedQuantity || 0) < offer.quantityLimit);
}

async function releaseRedemptionRow(row, now) {
  const session = await mongoose.startSession();
  try {
    let released = false;
    await session.withTransaction(async () => {
      const redemption = await GoOnRewardRedemption.findOneAndUpdate(
        { _id: row._id, status: 'reserved', expiresAt: { $lte: now } },
        { $set: { status: 'expired' }, $unset: { activeRedemptionKey: 1 } }, { new: true, session },
      );
      if (!redemption) return;
      const account = await GoOnRewardAccount.findOneAndUpdate(
        { userId: redemption.userId || row.userId, lifetimeSpentPoints: { $gte: redemption.pointsSpent } },
        { $inc: { availablePoints: redemption.pointsSpent, lifetimeSpentPoints: -redemption.pointsSpent } },
        { new: true, session },
      );
      if (!account) throw new Error('GoOn Rewards account invariant failed during reservation release.');
      await GoOnRewardOffer.updateOne({ _id: redemption.offerId, reservedQuantity: { $gt: 0 } }, { $inc: { reservedQuantity: -1 } }, { session });
      await GoOnRewardsTransaction.create([{
        userId: redemption.userId || row.userId, accountId: account._id, type: 'reverse', points: redemption.pointsSpent,
        balanceAfter: account.availablePoints, sourceType: 'reward', sourceId: String(redemption._id),
        idempotencyKey: `reward-expiry:${redemption._id}`, description: 'Expired reward reservation returned points',
      }], { session });
      released = true;
    });
    if (released) {
      await notifyRewardsEvent({
        userId: row.userId, category: 'rewards', kind: 'expired',
        title: 'Récompense expirée', message: 'Ta réservation a expiré. Les points sont de retour sur ton solde.',
        dedupeKey: `reward-expired:${row._id}`,
        metadata: { redemptionId: String(row._id) },
      });
    }
    return released;
  } finally { await session.endSession(); }
}

async function releaseExpiredRewardRedemptions(userId, now = new Date()) {
  const expired = await GoOnRewardRedemption.find({ userId, status: 'reserved', expiresAt: { $lte: now } }).select('_id offerId companyId userId pointsSpent').limit(50).lean();
  let released = 0;
  for (const row of expired) {
    if (await releaseRedemptionRow(row, now)) released += 1;
  }
  return released;
}

/** Releases expired reservations of every user. Used by the scheduled maintenance job. */
async function releaseAllExpiredRewardRedemptions(now = new Date(), { limit = 100 } = {}) {
  const expired = await GoOnRewardRedemption.find({ status: 'reserved', expiresAt: { $lte: now } }).select('_id offerId companyId userId pointsSpent').limit(limit).lean();
  let released = 0;
  for (const row of expired) {
    if (await releaseRedemptionRow(row, now)) released += 1;
  }
  return released;
}

async function reserveReward({ offerId, userId, idempotencyKey, now = new Date() }) {
  if (!mongoose.Types.ObjectId.isValid(offerId)) throw validationError('Récompense introuvable.', 404);
  if (!/^[a-zA-Z0-9_-]{12,100}$/.test(String(idempotencyKey || ''))) throw validationError('Clé de réservation invalide.');
  await releaseExpiredRewardRedemptions(userId, now);
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const existing = await GoOnRewardRedemption.findOne({ userId, redemptionRequestId: idempotencyKey }).session(session);
      if (existing) {
        if (String(existing.offerId) !== String(offerId)) throw validationError('Cette clé correspond à une autre récompense.', 409);
        if (existing.status !== 'reserved' || existing.expiresAt <= now) throw validationError('Cette réservation a déjà été utilisée ou expirée.', 409);
        result = { redemptionId: String(existing._id), status: existing.status, pointsSpent: existing.pointsSpent, expiresAt: existing.expiresAt, redemptionCode: null };
        return;
      }
      const offer = await GoOnRewardOffer.findOneAndUpdate({
        _id: offerId,
        status: 'active',
        $and: [
          { $or: [{ startsAt: null }, { startsAt: { $exists: false } }, { startsAt: { $lte: now } }] },
          { $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
          { $or: [
            { quantityLimit: null }, { quantityLimit: { $exists: false } },
            { $expr: { $gt: ['$quantityLimit', { $add: [{ $ifNull: ['$reservedQuantity', 0] }, { $ifNull: ['$redeemedQuantity', 0] }] }] } },
          ] },
        ],
      }, { $inc: { reservedQuantity: 1 } }, { new: true, session });
      if (!offer) throw validationError('Cette récompense n’est plus disponible.', 409);
      const activeReservation = await GoOnRewardRedemption.exists({ offerId: offer._id, userId, status: 'reserved', expiresAt: { $gt: now } }).session(session);
      if (activeReservation) throw validationError('Cette récompense est déjà réservée sur ce compte.', 409);
      const account = await GoOnRewardAccount.findOneAndUpdate(
        { userId, availablePoints: { $gte: offer.pointsCost } },
        { $inc: { availablePoints: -offer.pointsCost, lifetimeSpentPoints: offer.pointsCost } },
        { new: true, session },
      );
      if (!account) throw validationError('Solde GoOn Points insuffisant.', 409);
      const token = crypto.randomBytes(24).toString('base64url');
      const expiresAt = new Date(now.getTime() + RESERVATION_MINUTES * 60000);
      const [redemption] = await GoOnRewardRedemption.create([{
        offerId: offer._id, companyId: offer.companyId, userId, status: 'reserved',
        pointsSpent: offer.pointsCost, redemptionCodeHash: crypto.createHash('sha256').update(token).digest('hex'), redemptionCode: token,
        redemptionRequestId: idempotencyKey, activeRedemptionKey: `${offer._id}:${userId}`, expiresAt,
      }], { session });
      await GoOnRewardsTransaction.create([{
        userId, accountId: account._id, type: 'spend', points: offer.pointsCost,
        balanceAfter: account.availablePoints, sourceType: 'reward', sourceId: String(redemption._id),
        idempotencyKey: `reward-spend:${redemption._id}`, description: `Reserved reward: ${offer.title}`,
      }], { session });
      result = { redemptionId: String(redemption._id), status: redemption.status, pointsSpent: offer.pointsCost, expiresAt, redemptionCode: token };
    });
  } finally { await session.endSession(); }
  if (result?.redemptionCode) {
    await notifyRewardsEvent({
      userId,
      category: 'rewards', kind: 'reserved',
      title: 'Récompense réservée', message: 'Ta récompense est réservée. Présente le code au commerce avant expiration.',
      deepLink: 'GoOnRewardDetail',
      dedupeKey: `reward-reserved:${result.redemptionId}`,
      metadata: { redemptionId: result.redemptionId, offerId: String(offerId) },
    });
  }
  return result;
}

/** The user cancels an unused reservation. Points and stock return in one transaction. */
async function cancelRewardRedemption({ userId, redemptionId, now = new Date() }) {
  if (!mongoose.Types.ObjectId.isValid(redemptionId)) throw validationError('Réservation introuvable.', 404);
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const redemption = await GoOnRewardRedemption.findOneAndUpdate(
        { _id: redemptionId, userId, status: 'reserved', expiresAt: { $gt: now } },
        { $set: { status: 'cancelled' }, $unset: { activeRedemptionKey: 1 } },
        { new: true, session },
      );
      if (!redemption) throw validationError('Cette réservation ne peut plus être annulée.', 409);
      const account = await GoOnRewardAccount.findOneAndUpdate(
        { userId, lifetimeSpentPoints: { $gte: redemption.pointsSpent } },
        { $inc: { availablePoints: redemption.pointsSpent, lifetimeSpentPoints: -redemption.pointsSpent } },
        { new: true, session },
      );
      if (!account) throw new Error('GoOn Rewards account invariant failed during cancellation.');
      await GoOnRewardOffer.updateOne({ _id: redemption.offerId, reservedQuantity: { $gt: 0 } }, { $inc: { reservedQuantity: -1 } }, { session });
      await GoOnRewardsTransaction.create([{
        userId, accountId: account._id, type: 'reverse', points: redemption.pointsSpent,
        balanceAfter: account.availablePoints, sourceType: 'reward', sourceId: String(redemption._id),
        idempotencyKey: `reward-cancel:${redemption._id}`, description: 'Cancelled reward reservation returned points',
      }], { session });
      result = { redemptionId: String(redemption._id), status: 'cancelled', pointsReturned: redemption.pointsSpent, availablePoints: account.availablePoints };
    });
  } finally { await session.endSession(); }
  return result;
}

async function confirmRewardRedemption({ companyId, firebaseUid, redemptionCode, now = new Date() }) {
  const code = String(redemptionCode || '').trim();
  if (!/^[A-Za-z0-9_-]{24,64}$/.test(code)) throw validationError('Code de récompense invalide.');
  const hash = crypto.createHash('sha256').update(code).digest('hex');
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const User = require('../models/User');
      const operator = await User.findOne({ firebaseUid }).select('_id').session(session);
      if (!operator) throw validationError('Utilisateur authentifié introuvable.', 401);
      const redemption = await GoOnRewardRedemption.findOneAndUpdate(
        { companyId, redemptionCodeHash: hash, status: 'reserved', expiresAt: { $gt: now } },
        { $set: { status: 'redeemed', confirmedBy: operator._id, confirmedAt: now }, $unset: { activeRedemptionKey: 1 } },
        { new: true, session },
      );
      if (!redemption) throw validationError('Code expiré, invalide ou déjà utilisé.', 409);
      const inventory = await GoOnRewardOffer.updateOne({ _id: redemption.offerId, reservedQuantity: { $gt: 0 } }, { $inc: { reservedQuantity: -1, redeemedQuantity: 1 } }, { session });
      if (!inventory.modifiedCount) throw validationError('La réservation de cette récompense est expirée.', 409);
      result = { redemptionId: String(redemption._id), offerId: String(redemption.offerId), status: redemption.status, confirmedAt: redemption.confirmedAt, userId: redemption.userId };
    });
  } finally { await session.endSession(); }
  if (result?.userId) {
    await notifyRewardsEvent({
      userId: result.userId, category: 'rewards', kind: 'used',
      title: 'Récompense utilisée', message: 'Ta récompense a été validée par le commerce. Profite bien !',
      dedupeKey: `reward-used:${result.redemptionId}`,
      metadata: { redemptionId: result.redemptionId },
    });
    void publishIntegrationEventSafe({
      companyId,
      eventType: 'reward.redeemed',
      idempotencyKey: `reward.redeemed:${result.redemptionId}`,
      source: 'rewards',
      data: {
        redemption_id: result.redemptionId, offer_id: result.offerId,
        user_id: String(result.userId), redeemed_at: result.confirmedAt,
      },
    });
  }
  return result;
}

module.exports = { MAX_POINTS_COST, RESERVATION_MINUTES, normalizeOffer, isOfferAvailable, releaseExpiredRewardRedemptions, releaseAllExpiredRewardRedemptions, reserveReward, confirmRewardRedemption, cancelRewardRedemption };
