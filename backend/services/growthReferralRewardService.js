'use strict';

const mongoose = require('mongoose');
const GrowthReferral = require('../models/GrowthReferral');
const GrowthReferralCode = require('../models/GrowthReferralCode');
const ReferralWallet = require('../models/ReferralWallet');
const ReferralWalletTransaction = require('../models/ReferralWalletTransaction');
const ReferralPayout = require('../models/ReferralPayout');
const ReferralPayoutRequest = require('../models/ReferralPayoutRequest');
const User = require('../models/User');
const { getReferralSettings } = require('./referralSettingsService');
const { executeReferralPayout, getAutoPayoutProviders } = require('./referralPayoutProviderService');
const {
  notifyReferralInviteeUsed,
  notifyReferralPayoutCancelled,
  notifyReferralPayoutPaid,
  notifyReferralPayoutRequestDecision,
  notifyReferralReward,
} = require('./referralNotificationService');

const REFERRAL_REWARD_MINOR = 500;
const REFERRAL_CURRENCY = 'USD';
const MAX_ADJUST_MINOR = 100000000;
const MIN_REASON_LENGTH = 8;
const MAX_REASON_LENGTH = 500;
const PAYOUT_METHODS = ['paypal', 'stripe', 'bank_transfer', 'mobile_money', 'cash', 'other'];
const ACTIVITY_THROTTLE_MS = 5 * 60 * 1000;
const ACTIVITY_MAP_LIMIT = 5000;
const activityTouched = new Map();

function referralError(message, status = 400, code = '') {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

function isValidObjectId(value) {
  return mongoose.Types.ObjectId.isValid(String(value || ''));
}

function normalizeCountryCode(value) {
  const raw = String(value || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(raw) ? raw : '';
}

function countryNameFor(code) {
  const normalized = normalizeCountryCode(code);
  if (!normalized) return '';
  try {
    return new Intl.DisplayNames(['fr'], { type: 'region' }).of(normalized) || normalized;
  } catch (_) {
    return normalized;
  }
}

function normalizeTimezone(value) {
  const raw = String(value || '').trim();
  return /^[A-Za-z0-9_+\-/]{1,64}$/.test(raw) ? raw.slice(0, 64) : '';
}

function normalizeReason(value) {
  const reason = String(value || '').trim();
  if (reason.length < MIN_REASON_LENGTH || reason.length > MAX_REASON_LENGTH) {
    throw referralError('Indique un motif de 8 à 500 caractères.', 400);
  }
  return reason;
}

function normalizeAmountMinor(value, { allowNegative = false, label = 'montant' } = {}) {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > MAX_ADJUST_MINOR) {
    throw referralError(`Indique un ${label} entier, différent de zéro et limité à 1 000 000 $.`, 400);
  }
  if (!allowNegative && amount < 0) throw referralError(`Le ${label} doit être positif.`, 400);
  return amount;
}

function normalizePayoutMethod(value) {
  const method = String(value || '').trim().toLowerCase();
  if (!PAYOUT_METHODS.includes(method)) {
    throw referralError('Méthode de paiement invalide.', 400);
  }
  return method;
}

function normalizePayoutDestination(value) {
  const destination = String(value || '').trim();
  if (destination.length < 2 || destination.length > 300) {
    throw referralError('Indique la destination du paiement (2 à 300 caractères).', 400);
  }
  return destination;
}

function normalizeOptionalText(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

async function ensureReferralWallet(userId, session = null) {
  const query = ReferralWallet.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId, currency: REFERRAL_CURRENCY } },
    { upsert: true, new: true }
  );
  if (session) query.session(session);
  return query;
}

async function creditReferralReward({
  referralId,
  actorId = null,
  now = new Date(),
  amountMinor = null,
  currency = REFERRAL_CURRENCY,
  description = '',
} = {}) {
  if (!isValidObjectId(referralId)) throw referralError('Parrainage invalide.', 400);
  const safeCurrency = String(currency || REFERRAL_CURRENCY).trim().toUpperCase().slice(0, 3) || REFERRAL_CURRENCY;
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const referral = await GrowthReferral.findById(referralId).session(session);
      if (!referral) throw referralError('Parrainage introuvable.', 404);
      if (referral.status === 'rejected') throw referralError('Ce parrainage a été refusé.', 409);
      const requestedMinor = Number(amountMinor);
      const storedMinor = Number(referral.rewardAmountMinor);
      const rewardMinor = Number.isSafeInteger(requestedMinor) && requestedMinor > 0
        ? requestedMinor
        : (Number.isSafeInteger(storedMinor) && storedMinor > 0 ? storedMinor : REFERRAL_REWARD_MINOR);
      if (referral.status === 'rewarded' && referral.walletTransactionId) {
        result = {
          referralId: String(referral._id),
          status: 'rewarded',
          credited: false,
          alreadyCredited: true,
          amountMinor: Number(referral.rewardAmountMinor || rewardMinor),
          currency: referral.currency || safeCurrency,
          walletBalanceMinor: null,
        };
        return;
      }

      const ledgerKey = `referral-reward:${String(referral._id)}`;
      const existing = await ReferralWalletTransaction.findOne({ idempotencyKey: ledgerKey }).session(session).lean();
      if (existing) {
        referral.status = 'rewarded';
        referral.rewardedAt = referral.rewardedAt || existing.createdAt || now;
        referral.qualifiedAt = referral.qualifiedAt || now;
        referral.rewardAmountMinor = Number(existing.amountMinor || rewardMinor);
        referral.currency = existing.currency || safeCurrency;
        referral.walletTransactionId = existing._id;
        await referral.save({ session });
        result = {
          referralId: String(referral._id),
          status: 'rewarded',
          credited: false,
          alreadyCredited: true,
          amountMinor: Number(existing.amountMinor || rewardMinor),
          currency: existing.currency || safeCurrency,
          walletBalanceMinor: null,
          transactionId: String(existing._id),
        };
        return;
      }

      const wallet = await ReferralWallet.findOneAndUpdate(
        { userId: referral.inviterId },
        {
          $inc: { availableMinor: rewardMinor, lifetimeEarnedMinor: rewardMinor },
          $set: { lastMovementAt: now, currency: safeCurrency },
          $setOnInsert: { userId: referral.inviterId },
        },
        { upsert: true, new: true, session }
      );
      const [transaction] = await ReferralWalletTransaction.create([{
        userId: referral.inviterId,
        walletId: wallet._id,
        type: 'credit',
        amountMinor: rewardMinor,
        balanceAfterMinor: wallet.availableMinor,
        currency: safeCurrency,
        sourceType: 'referral_reward',
        sourceId: String(referral._id),
        idempotencyKey: ledgerKey,
        referralId: referral._id,
        description: description || `Récompense de parrainage (${(rewardMinor / 100).toFixed(2)} $)`,
        createdBy: actorId || null,
        metadata: { code: referral.code, inviteeUserId: String(referral.inviteeUserId) },
      }], { session });

      referral.status = 'rewarded';
      referral.qualifiedAt = referral.qualifiedAt || now;
      referral.rewardedAt = now;
      referral.rewardAmountMinor = rewardMinor;
      referral.currency = safeCurrency;
      referral.walletTransactionId = transaction._id;
      referral.metadata = {
        ...(referral.metadata && typeof referral.metadata === 'object' ? referral.metadata : {}),
        ...(actorId ? { approvedBy: String(actorId) } : {}),
      };
      await referral.save({ session });

      result = {
        referralId: String(referral._id),
        status: 'rewarded',
        credited: true,
        alreadyCredited: false,
        amountMinor: rewardMinor,
        currency: safeCurrency,
        walletBalanceMinor: Number(wallet.availableMinor || 0),
        transactionId: String(transaction._id),
        inviterId: String(referral.inviterId),
      };
    });
  } finally {
    await session.endSession();
  }
  if (result?.credited) {
    await notifyReferralReward({
      inviterId: result.inviterId,
      referralId: result.referralId,
      amountMinor: result.amountMinor,
    }).catch(() => null);
  }
  return result;
}

async function approveReferral({ referralId, actorId = null, now = new Date() } = {}) {
  if (!isValidObjectId(referralId)) throw referralError('Parrainage invalide.', 400);
  const referral = await GrowthReferral.findById(referralId).lean();
  if (!referral) throw referralError('Parrainage introuvable.', 404);
  if (referral.status === 'rejected') throw referralError('Ce parrainage a été refusé.', 409);
  return creditReferralReward({ referralId, actorId, now });
}

async function rejectReferral({ referralId, reason, actorId = null, now = new Date() } = {}) {
  if (!isValidObjectId(referralId)) throw referralError('Parrainage invalide.', 400);
  const safeReason = normalizeReason(reason);
  const updated = await GrowthReferral.findOneAndUpdate(
    { _id: referralId, status: { $in: ['pending', 'qualified'] } },
    {
      $set: {
        status: 'rejected',
        rejectedAt: now,
        rejectionReason: safeReason,
        'metadata.rejectedBy': actorId ? String(actorId) : '',
      },
    },
    { new: true }
  ).lean();
  if (!updated) {
    const existing = await GrowthReferral.findById(referralId).select('status').lean();
    if (!existing) throw referralError('Parrainage introuvable.', 404);
    throw referralError('Un parrainage déjà récompensé ne peut pas être refusé.', 409);
  }
  return updated;
}

async function adjustReferralWallet({
  userId,
  amountMinor,
  reason,
  actorId = null,
  requestId = '',
  now = new Date(),
} = {}) {
  if (!isValidObjectId(userId)) throw referralError('Identifiant utilisateur invalide.', 400);
  const amount = normalizeAmountMinor(amountMinor, { allowNegative: true, label: 'montant' });
  const safeReason = normalizeReason(reason);
  const user = await User.findById(userId).select('_id name email').lean();
  if (!user) throw referralError('Compte utilisateur introuvable.', 404);

  const credit = amount > 0;
  const absolute = Math.abs(amount);
  const ledgerKey = `referral-adjust:${String(requestId || new mongoose.Types.ObjectId())}`;
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const existing = await ReferralWalletTransaction.findOne({ idempotencyKey: ledgerKey }).session(session).lean();
      if (existing) {
        result = {
          transactionId: String(existing._id),
          userId: String(existing.userId),
          direction: existing.type,
          amountMinor: existing.amountMinor,
          balanceAfterMinor: existing.balanceAfterMinor,
          currency: existing.currency || REFERRAL_CURRENCY,
          alreadyApplied: true,
        };
        return;
      }

      let wallet;
      if (credit) {
        wallet = await ReferralWallet.findOneAndUpdate(
          { userId },
          {
            $inc: { availableMinor: absolute },
            $set: { lastMovementAt: now },
            $setOnInsert: { userId, currency: REFERRAL_CURRENCY },
          },
          { upsert: true, new: true, session }
        );
      } else {
        wallet = await ReferralWallet.findOneAndUpdate(
          { userId, availableMinor: { $gte: absolute } },
          { $inc: { availableMinor: -absolute }, $set: { lastMovementAt: now } },
          { new: true, session }
        );
        if (!wallet) throw referralError('Solde de parrainage insuffisant pour ce débit.', 409);
      }

      const [transaction] = await ReferralWalletTransaction.create([{
        userId,
        walletId: wallet._id,
        type: credit ? 'credit' : 'debit',
        amountMinor: absolute,
        balanceAfterMinor: wallet.availableMinor,
        currency: wallet.currency || REFERRAL_CURRENCY,
        sourceType: 'admin_adjustment',
        sourceId: String(requestId || wallet._id),
        idempotencyKey: ledgerKey,
        description: safeReason,
        createdBy: actorId || null,
      }], { session });

      result = {
        transactionId: String(transaction._id),
        userId: String(userId),
        direction: credit ? 'credit' : 'debit',
        amountMinor: absolute,
        balanceBeforeMinor: credit ? Math.max(0, wallet.availableMinor - absolute) : wallet.availableMinor + absolute,
        balanceAfterMinor: wallet.availableMinor,
        currency: wallet.currency || REFERRAL_CURRENCY,
        alreadyApplied: false,
      };
    });
  } finally {
    await session.endSession();
  }
  return result;
}

async function createReferralPayout({
  userId,
  amountMinor,
  method,
  destination,
  reference = '',
  note = '',
  markPaid = true,
  actorId = null,
  requestId = '',
  source = 'admin',
  payoutRequestId = null,
  now = new Date(),
} = {}) {
  if (!isValidObjectId(userId)) throw referralError('Identifiant utilisateur invalide.', 400);
  const amount = normalizeAmountMinor(amountMinor, { label: 'montant' });
  const safeMethod = normalizePayoutMethod(method);
  const safeDestination = normalizePayoutDestination(destination);
  const safeReference = normalizeOptionalText(reference, 160);
  const safeNote = normalizeOptionalText(note, 500);
  const paidNow = markPaid !== false;

  const user = await User.findById(userId).select('_id name email').lean();
  if (!user) throw referralError('Compte utilisateur introuvable.', 404);

  const ledgerKey = `referral-payout:${String(requestId || new mongoose.Types.ObjectId())}`;
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const existing = await ReferralPayout.findOne({ idempotencyKey: ledgerKey }).session(session).lean();
      if (existing) {
        const wallet = await ReferralWallet.findOne({ userId: existing.userId }).session(session).lean();
        result = {
          payout: existing,
          alreadyCreated: true,
          walletBalanceMinor: Number(wallet?.availableMinor || 0),
        };
        return;
      }

      const payoutId = new mongoose.Types.ObjectId();
      const wallet = await ReferralWallet.findOneAndUpdate(
        { userId, availableMinor: { $gte: amount } },
        {
          $inc: {
            availableMinor: -amount,
            ...(paidNow ? { lifetimePaidMinor: amount } : {}),
          },
          $set: { lastMovementAt: now },
        },
        { new: true, session }
      );
      if (!wallet) throw referralError('Solde de parrainage insuffisant pour ce paiement.', 409);

      const [debit] = await ReferralWalletTransaction.create([{
        userId,
        walletId: wallet._id,
        type: 'debit',
        amountMinor: amount,
        balanceAfterMinor: wallet.availableMinor,
        currency: wallet.currency || REFERRAL_CURRENCY,
        sourceType: 'payout',
        sourceId: String(payoutId),
        idempotencyKey: `payout-debit:${String(payoutId)}`,
        description: `Paiement de parrainage (${safeMethod})${safeReference ? ` · ${safeReference}` : ''}`,
        createdBy: actorId || null,
        metadata: { method: safeMethod, destination: safeDestination, reference: safeReference },
      }], { session });

      const [payout] = await ReferralPayout.create([{
        _id: payoutId,
        userId,
        walletId: wallet._id,
        amountMinor: amount,
        currency: wallet.currency || REFERRAL_CURRENCY,
        method: safeMethod,
        destination: safeDestination,
        reference: safeReference,
        note: safeNote,
        status: paidNow ? 'paid' : 'pending',
        source: source === 'request' ? 'request' : 'admin',
        payoutRequestId: payoutRequestId || null,
        provider: 'manual',
        idempotencyKey: ledgerKey,
        paidAt: paidNow ? now : null,
        paidBy: paidNow ? (actorId || null) : null,
        transactionId: debit._id,
        createdBy: actorId,
      }], { session });

      result = {
        payout: payout.toObject ? payout.toObject() : payout,
        alreadyCreated: false,
        walletBalanceMinor: wallet.availableMinor,
        transactionId: String(debit._id),
      };
    });
  } finally {
    await session.endSession();
  }
  if (result && !result.alreadyCreated && paidNow && result.payout) {
    await notifyReferralPayoutPaid({
      userId: result.payout.userId || userId,
      payoutId: result.payout._id,
      amountMinor: amount,
      method: safeMethod,
    }).catch(() => null);
  }
  return result;
}

async function markReferralPayoutPaid({ payoutId, actorId = null, now = new Date() } = {}) {
  if (!isValidObjectId(payoutId)) throw referralError('Paiement invalide.', 400);
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const payout = await ReferralPayout.findById(payoutId).session(session);
      if (!payout) throw referralError('Paiement introuvable.', 404);
      if (payout.status === 'paid') {
        result = { payout: payout.toObject(), alreadyPaid: true };
        return;
      }
      if (payout.status === 'cancelled') throw referralError('Un paiement annulé ne peut pas être marqué payé.', 409);
      const wallet = await ReferralWallet.findOneAndUpdate(
        { _id: payout.walletId },
        { $inc: { lifetimePaidMinor: payout.amountMinor }, $set: { lastMovementAt: now } },
        { new: true, session }
      );
      payout.status = 'paid';
      payout.paidAt = now;
      payout.paidBy = actorId || null;
      await payout.save({ session });
      result = { payout: payout.toObject(), alreadyPaid: false, walletBalanceMinor: Number(wallet?.availableMinor || 0) };
    });
  } finally {
    await session.endSession();
  }
  if (result && !result.alreadyPaid && result.payout) {
    const paidPayout = result.payout;
    if (paidPayout.payoutRequestId) {
      await ReferralPayoutRequest.updateOne(
        { _id: paidPayout.payoutRequestId, status: { $in: ['pending', 'approved'] } },
        { $set: { status: 'paid' } },
      ).catch(() => null);
    }
    await notifyReferralPayoutPaid({
      userId: paidPayout.userId,
      payoutId: paidPayout._id,
      amountMinor: paidPayout.amountMinor,
      method: paidPayout.method,
    }).catch(() => null);
  }
  return result;
}

async function cancelReferralPayout({ payoutId, reason, actorId = null, now = new Date() } = {}) {
  if (!isValidObjectId(payoutId)) throw referralError('Paiement invalide.', 400);
  const safeReason = normalizeReason(reason);
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const payout = await ReferralPayout.findById(payoutId).session(session);
      if (!payout) throw referralError('Paiement introuvable.', 404);
      if (payout.status === 'cancelled') {
        result = { payout: payout.toObject(), alreadyCancelled: true };
        return;
      }
      if (payout.status === 'paid') throw referralError('Un paiement déjà payé ne peut pas être annulé.', 409);

      const wallet = await ReferralWallet.findOneAndUpdate(
        { _id: payout.walletId },
        { $inc: { availableMinor: payout.amountMinor }, $set: { lastMovementAt: now } },
        { new: true, session }
      );
      const [refund] = await ReferralWalletTransaction.create([{
        userId: payout.userId,
        walletId: payout.walletId,
        type: 'credit',
        amountMinor: payout.amountMinor,
        balanceAfterMinor: wallet ? wallet.availableMinor : payout.amountMinor,
        currency: payout.currency || REFERRAL_CURRENCY,
        sourceType: 'payout_refund',
        sourceId: String(payout._id),
        idempotencyKey: `payout-refund:${String(payout._id)}`,
        description: `Annulation du paiement de parrainage : ${safeReason}`,
        createdBy: actorId || null,
      }], { session });

      payout.status = 'cancelled';
      payout.cancelledAt = now;
      payout.cancelledBy = actorId || null;
      payout.cancelReason = safeReason;
      payout.refundTransactionId = refund._id;
      await payout.save({ session });
      result = { payout: payout.toObject(), alreadyCancelled: false, walletBalanceMinor: Number(wallet?.availableMinor || 0) };
    });
  } finally {
    await session.endSession();
  }
  if (result && !result.alreadyCancelled && result.payout) {
    const cancelledPayout = result.payout;
    if (cancelledPayout.payoutRequestId) {
      await ReferralPayoutRequest.updateOne(
        { _id: cancelledPayout.payoutRequestId, status: { $in: ['pending', 'approved'] } },
        { $set: { status: 'cancelled', rejectionReason: safeReason } },
      ).catch(() => null);
    }
    await notifyReferralPayoutCancelled({
      userId: cancelledPayout.userId,
      payoutId: cancelledPayout._id,
      amountMinor: cancelledPayout.amountMinor,
    }).catch(() => null);
  }
  return result;
}

async function getReferralWalletSummary(userId) {
  if (!isValidObjectId(userId)) return { availableMinor: 0, lifetimeEarnedMinor: 0, lifetimePaidMinor: 0, currency: REFERRAL_CURRENCY };
  const wallet = await ReferralWallet.findOne({ userId }).lean();
  return {
    availableMinor: Number(wallet?.availableMinor || 0),
    lifetimeEarnedMinor: Number(wallet?.lifetimeEarnedMinor || 0),
    lifetimePaidMinor: Number(wallet?.lifetimePaidMinor || 0),
    currency: wallet?.currency || REFERRAL_CURRENCY,
    lastMovementAt: wallet?.lastMovementAt || null,
  };
}

async function recordInviteeActivity(userId, path = '') {
  if (!isValidObjectId(userId)) return;
  const key = String(userId);
  const nowMs = Date.now();
  const last = activityTouched.get(key);
  if (last && nowMs - last < ACTIVITY_THROTTLE_MS) return;
  if (activityTouched.size >= ACTIVITY_MAP_LIMIT) activityTouched.clear();
  activityTouched.set(key, nowMs);

  const at = new Date(nowMs);
  const firstUseReferrals = await GrowthReferral.find({ inviteeUserId: userId, inviteeFirstUsedAt: null })
    .select('_id inviterId status')
    .lean();
  if (firstUseReferrals.length) {
    await GrowthReferral.updateMany(
      { inviteeUserId: userId, inviteeFirstUsedAt: null },
      {
        $set: { inviteeFirstUsedAt: at, inviteeLastUsedAt: at },
        $inc: { inviteeUsageCount: 1 },
      }
    );
    await Promise.all(firstUseReferrals
      .filter((item) => item.status !== 'rejected')
      .map((item) => notifyReferralInviteeUsed({
        inviterId: item.inviterId,
        referralId: item._id,
      }).catch(() => null)));
  }
  await GrowthReferral.updateMany(
    { inviteeUserId: userId, inviteeFirstUsedAt: { $ne: null, $lt: at } },
    {
      $set: { inviteeLastUsedAt: at },
      $inc: { inviteeUsageCount: 1 },
    }
  );

  // A clean, verified referral becomes payable automatically once the invitee uses the app.
  const qualifiedReferrals = await GrowthReferral.find({
    inviteeUserId: userId,
    status: 'qualified',
    inviteeFirstUsedAt: { $ne: null },
  }).select('_id').lean();
  for (const item of qualifiedReferrals) {
    try {
      await creditReferralReward({
        referralId: item._id,
        description: 'Récompense de parrainage (filleul actif)',
      });
    } catch (_) {
      // Keep the referral qualified; a super admin can credit it from the backfill action.
    }
  }
}

function publicUser(user) {
  if (!user) return null;
  const countryCode = normalizeCountryCode(user.country);
  return {
    _id: user._id,
    name: user.name || '',
    email: user.email || '',
    country: countryCode,
    countryName: countryNameFor(countryCode),
    timezone: user.timezone || '',
    lastActiveAt: user.lastActiveAt || null,
    createdAt: user.createdAt || null,
  };
}

function buildReferralView(referral, usersById) {
  const inviter = usersById.get(String(referral.inviterId)) || null;
  const invitee = usersById.get(String(referral.inviteeUserId)) || null;
  const countryCode = normalizeCountryCode(referral.countryCode || (invitee && invitee.country));
  return {
    ...referral,
    countryCode,
    countryName: referral.countryName || countryNameFor(countryCode),
    timezone: referral.timezone || (invitee && invitee.timezone) || '',
    rewardAmountMinor: Number(referral.rewardAmountMinor ?? REFERRAL_REWARD_MINOR),
    currency: referral.currency || REFERRAL_CURRENCY,
    inviter: publicUser(inviter),
    invitee: publicUser(invitee),
    inviteeConnected: Boolean(invitee?.lastActiveAt),
    inviteeUsedApp: Boolean(referral.inviteeFirstUsedAt || Number(referral.inviteeUsageCount || 0) > 0),
    inviteeFirstUsedAt: referral.inviteeFirstUsedAt || null,
    inviteeLastUsedAt: referral.inviteeLastUsedAt || null,
    inviteeUsageCount: Number(referral.inviteeUsageCount || 0),
  };
}

async function fetchUsersMap(ids) {
  const list = [...new Set([...ids].filter(Boolean).map(String))];
  if (!list.length) return new Map();
  const docs = await User.find({ _id: { $in: list } })
    .select('_id name email phone country timezone lastActiveAt createdAt lastDeviceIdHash lastIpHash')
    .lean();
  return new Map(docs.map((user) => [String(user._id), user]));
}

async function getAdminReferralOverview({ limit = 1000 } = {}) {
  const safeLimit = Math.min(2000, Math.max(1, Number(limit) || 1000));
  const [codes, referralDocs, walletDocs, payoutDocs, transactionDocs, payoutRequestDocs, settings] = await Promise.all([
    GrowthReferralCode.find({}).sort({ createdAt: -1 }).limit(500).lean(),
    GrowthReferral.find({}).sort({ createdAt: -1 }).limit(safeLimit).lean(),
    ReferralWallet.find({}).sort({ availableMinor: -1, updatedAt: -1 }).limit(safeLimit).lean(),
    ReferralPayout.find({}).sort({ createdAt: -1 }).limit(500).lean(),
    ReferralWalletTransaction.find({}).sort({ createdAt: -1 }).limit(500).lean(),
    ReferralPayoutRequest.find({}).sort({ createdAt: -1 }).limit(500).lean(),
    getReferralSettings(),
  ]);

  const userIds = new Set();
  for (const referral of referralDocs) {
    if (referral.inviterId) userIds.add(String(referral.inviterId));
    if (referral.inviteeUserId) userIds.add(String(referral.inviteeUserId));
  }
  for (const wallet of walletDocs) if (wallet.userId) userIds.add(String(wallet.userId));
  for (const payout of payoutDocs) if (payout.userId) userIds.add(String(payout.userId));
  for (const tx of transactionDocs) if (tx.userId) userIds.add(String(tx.userId));
  for (const request of payoutRequestDocs) if (request.userId) userIds.add(String(request.userId));

  const usersById = await fetchUsersMap(userIds);
  const referrals = referralDocs.map((referral) => buildReferralView(referral, usersById));

  const referralCountsByInviter = new Map();
  for (const referral of referrals) {
    const id = String(referral.inviterId);
    referralCountsByInviter.set(id, (referralCountsByInviter.get(id) || 0) + 1);
  }

  const wallets = walletDocs.map((wallet) => ({
    ...wallet,
    user: publicUser(usersById.get(String(wallet.userId)) || null),
    referralCount: referralCountsByInviter.get(String(wallet.userId)) || 0,
  }));

  const payouts = payoutDocs.map((payout) => ({
    ...payout,
    user: publicUser(usersById.get(String(payout.userId)) || null),
  }));

  const transactions = transactionDocs.map((tx) => ({
    ...tx,
    user: publicUser(usersById.get(String(tx.userId)) || null),
  }));

  const payoutRequests = payoutRequestDocs.map((request) => ({
    ...request,
    user: publicUser(usersById.get(String(request.userId)) || null),
  }));

  const rewardedReferrals = referrals.filter((item) => item.status === 'rewarded');
  const pendingReferrals = referrals.filter((item) => item.status === 'pending');
  const totalRewardMinor = rewardedReferrals.reduce((sum, item) => sum + Number(item.rewardAmountMinor || 0), 0);
  const totalWalletAvailableMinor = walletDocs.reduce((sum, wallet) => sum + Number(wallet.availableMinor || 0), 0);
  const totalWalletPaidMinor = walletDocs.reduce((sum, wallet) => sum + Number(wallet.lifetimePaidMinor || 0), 0);
  const totalWalletEarnedMinor = walletDocs.reduce((sum, wallet) => sum + Number(wallet.lifetimeEarnedMinor || 0), 0);
  const usersWithBalance = walletDocs.filter((wallet) => Number(wallet.availableMinor || 0) > 0).length;

  return {
    codes,
    referrals,
    wallets,
    payouts,
    payoutRequests,
    transactions,
    settings,
    autoPayout: {
      enabled: settings.autoPayoutEnabled,
      providers: getAutoPayoutProviders(),
    },
    rewardAmountMinor: settings.rewardAmountMinor,
    minPayoutMinor: settings.minPayoutMinor,
    currency: settings.currency || REFERRAL_CURRENCY,
    summary: {
      totalReferrals: referrals.length,
      pendingReferrals: pendingReferrals.length,
      rewardedReferrals: rewardedReferrals.length,
      usedReferrals: referrals.filter((item) => item.inviteeUsedApp).length,
      connectedReferrals: referrals.filter((item) => item.inviteeConnected).length,
      totalRewardMinor,
      totalWalletEarnedMinor,
      totalWalletAvailableMinor,
      totalWalletPaidMinor,
      totalPayouts: payouts.length,
      pendingPayoutRequests: payoutRequests.filter((item) => item.status === 'pending').length,
      usersWithBalance,
    },
  };
}

async function getReferralPayoutOptions(userId) {
  if (!isValidObjectId(userId)) {
    throw referralError('Identifiant utilisateur invalide.', 400);
  }
  const [wallet, settings, payoutRequests, payouts] = await Promise.all([
    getReferralWalletSummary(userId),
    getReferralSettings(),
    ReferralPayoutRequest.find({ userId }).sort({ createdAt: -1 }).limit(50).lean(),
    ReferralPayout.find({ userId }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  return {
    wallet,
    minPayoutMinor: settings.minPayoutMinor,
    rewardAmountMinor: settings.rewardAmountMinor,
    currency: wallet.currency || settings.currency || REFERRAL_CURRENCY,
    payoutRequests,
    payouts,
  };
}

async function createReferralPayoutRequest({ userId, amountMinor, method, destination, note = '', now = new Date() } = {}) {
  if (!isValidObjectId(userId)) throw referralError('Identifiant utilisateur invalide.', 400);
  const amount = normalizeAmountMinor(amountMinor, { label: 'montant' });
  const settings = await getReferralSettings();
  if (amount < settings.minPayoutMinor) {
    throw referralError(`Le montant minimum de retrait est de ${(settings.minPayoutMinor / 100).toFixed(2)} $.`, 400);
  }
  const safeMethod = normalizePayoutMethod(method);
  const safeDestination = normalizePayoutDestination(destination);
  const safeNote = normalizeOptionalText(note, 300);
  const user = await User.findById(userId).select('_id').lean();
  if (!user) throw referralError('Compte utilisateur introuvable.', 404);
  const wallet = await getReferralWalletSummary(userId);
  if (wallet.availableMinor < amount) throw referralError('Solde de parrainage insuffisant pour ce retrait.', 409);
  const pending = await ReferralPayoutRequest.findOne({ userId, status: 'pending' }).select('_id').lean();
  if (pending) throw referralError('Une demande de paiement est déjà en attente de traitement.', 409);
  const request = await ReferralPayoutRequest.create({
    userId,
    amountMinor: amount,
    currency: wallet.currency || settings.currency || REFERRAL_CURRENCY,
    method: safeMethod,
    destination: safeDestination,
    note: safeNote,
    status: 'pending',
    createdAt: now,
  });
  return request.toObject ? request.toObject() : request;
}

async function cancelReferralPayoutRequest({ requestId, userId = null, now = new Date() } = {}) {
  if (!isValidObjectId(requestId)) throw referralError('Demande de paiement invalide.', 400);
  const filter = { _id: requestId, status: 'pending' };
  if (userId) filter.userId = userId;
  const request = await ReferralPayoutRequest.findOneAndUpdate(
    filter,
    { $set: { status: 'cancelled', cancelledAt: now } },
    { new: true },
  ).lean();
  if (!request) {
    const existing = await ReferralPayoutRequest.findById(requestId).select('status').lean();
    if (!existing) throw referralError('Demande de paiement introuvable.', 404);
    throw referralError('Cette demande de paiement ne peut plus être annulée.', 409);
  }
  return request;
}

async function approveReferralPayoutRequest({ requestId, actorId = null, markPaid = false, now = new Date() } = {}) {
  if (!isValidObjectId(requestId)) throw referralError('Demande de paiement invalide.', 400);
  const request = await ReferralPayoutRequest.findOneAndUpdate(
    { _id: requestId, status: 'pending' },
    { $set: { status: 'approved', reviewedBy: actorId || null, reviewedAt: now } },
    { new: true },
  );
  if (!request) {
    const existing = await ReferralPayoutRequest.findById(requestId).lean();
    if (!existing) throw referralError('Demande de paiement introuvable.', 404);
    if (existing.payoutId) {
      const payout = await ReferralPayout.findById(existing.payoutId).lean();
      return { request: existing, payout, alreadyApproved: true, autoPayout: null };
    }
    throw referralError('Cette demande de paiement a déjà été traitée.', 409);
  }

  let result;
  try {
    result = await createReferralPayout({
      userId: request.userId,
      amountMinor: request.amountMinor,
      method: request.method,
      destination: request.destination,
      note: request.note || 'Demande de paiement de parrainage',
      markPaid: Boolean(markPaid),
      actorId,
      source: 'request',
      payoutRequestId: request._id,
      now,
    });
  } catch (error) {
    await ReferralPayoutRequest.updateOne(
      { _id: request._id, status: 'approved', payoutId: null },
      { $set: { status: 'pending', reviewedBy: null, reviewedAt: null } },
    ).catch(() => null);
    throw error;
  }

  await ReferralPayoutRequest.updateOne(
    { _id: request._id },
    { $set: { payoutId: result.payout?._id || null } },
  ).catch(() => null);

  let autoPayout = null;
  if (!markPaid && result.payout && result.payout.status === 'pending') {
    autoPayout = await attemptAutomaticReferralPayout({ payoutId: result.payout._id, actorId, now });
    if (autoPayout?.status === 'paid' && autoPayout.payout) {
      result = { ...result, payout: autoPayout.payout };
    }
  }

  const updatedRequest = await ReferralPayoutRequest.findById(request._id).lean();
  await notifyReferralPayoutRequestDecision({
    userId: request.userId,
    requestId: request._id,
    approved: true,
    amountMinor: request.amountMinor,
  }).catch(() => null);

  return { request: updatedRequest || (request.toObject ? request.toObject() : request), payout: result.payout, autoPayout };
}

async function rejectReferralPayoutRequest({ requestId, reason, actorId = null, now = new Date() } = {}) {
  if (!isValidObjectId(requestId)) throw referralError('Demande de paiement invalide.', 400);
  const safeReason = normalizeReason(reason);
  const request = await ReferralPayoutRequest.findOneAndUpdate(
    { _id: requestId, status: 'pending' },
    { $set: { status: 'rejected', reviewedBy: actorId || null, reviewedAt: now, rejectionReason: safeReason } },
    { new: true },
  ).lean();
  if (!request) {
    const existing = await ReferralPayoutRequest.findById(requestId).select('status').lean();
    if (!existing) throw referralError('Demande de paiement introuvable.', 404);
    throw referralError('Cette demande de paiement a déjà été traitée.', 409);
  }
  await notifyReferralPayoutRequestDecision({
    userId: request.userId,
    requestId: request._id,
    approved: false,
    amountMinor: request.amountMinor,
    reason: safeReason,
  }).catch(() => null);
  return request;
}

async function attemptAutomaticReferralPayout({ payoutId, actorId = null, now = new Date() } = {}) {
  if (!isValidObjectId(payoutId)) throw referralError('Paiement invalide.', 400);
  const settings = await getReferralSettings();
  if (!settings.autoPayoutEnabled) return { attempted: false, status: 'disabled', reason: 'Paiement automatique désactivé dans les réglages.' };
  const payout = await ReferralPayout.findById(payoutId).lean();
  if (!payout) throw referralError('Paiement introuvable.', 404);
  if (payout.status !== 'pending') return { attempted: false, status: payout.status, reason: 'Ce paiement n’est plus en attente.' };
  if (!['paypal', 'stripe'].includes(payout.method)) {
    return { attempted: false, status: 'unsupported', reason: 'Ce moyen de paiement n’est pas disponible en automatique.' };
  }
  const providers = getAutoPayoutProviders();
  if (!providers[payout.method]) {
    const errorMessage = payout.method === 'paypal'
      ? 'PayPal Payouts n’est pas configuré sur le serveur.'
      : 'Stripe n’est pas configuré sur le serveur.';
    await ReferralPayout.updateOne(
      { _id: payout._id, status: 'pending' },
      { $set: { autoPayoutAttemptedAt: now, autoPayoutError: errorMessage } },
    ).catch(() => null);
    return { attempted: false, status: 'failed', error: errorMessage };
  }
  try {
    const providerResult = await executeReferralPayout({
      method: payout.method,
      destination: payout.destination,
      amountMinor: payout.amountMinor,
      currency: payout.currency || REFERRAL_CURRENCY,
      payoutId: payout._id,
      note: payout.note,
    });
    await ReferralPayout.updateOne(
      { _id: payout._id },
      {
        $set: {
          provider: providerResult.provider,
          providerPayoutId: providerResult.providerPayoutId,
          providerStatus: providerResult.providerStatus || '',
          autoPayoutError: '',
          autoPayoutAttemptedAt: now,
        },
      },
    );
    const marked = await markReferralPayoutPaid({ payoutId: payout._id, actorId, now });
    return {
      attempted: true,
      status: 'paid',
      provider: providerResult.provider,
      providerPayoutId: providerResult.providerPayoutId,
      providerStatus: providerResult.providerStatus || '',
      payout: marked.payout,
    };
  } catch (error) {
    const message = String(error?.message || 'Paiement automatique impossible.').slice(0, 500);
    await ReferralPayout.updateOne(
      { _id: payout._id, status: 'pending' },
      { $set: { autoPayoutAttemptedAt: now, autoPayoutError: message } },
    ).catch(() => null);
    return { attempted: true, status: 'failed', error: message };
  }
}

async function getAdminReferralDetails({ userId, limit = 500 } = {}) {
  if (!isValidObjectId(userId)) throw referralError('Identifiant utilisateur invalide.', 400);
  const safeLimit = Math.min(1000, Math.max(1, Number(limit) || 500));
  const userDoc = await User.findById(userId)
    .select('_id name email phone country timezone lastActiveAt createdAt lastDeviceIdHash lastIpHash')
    .lean();
  if (!userDoc) throw referralError('Compte utilisateur introuvable.', 404);
  const [codes, inviterDocs, inviteeDocs, wallet, transactions, payouts, payoutRequests, settings] = await Promise.all([
    GrowthReferralCode.find({ ownerId: userId }).sort({ createdAt: -1 }).limit(100).lean(),
    GrowthReferral.find({ inviterId: userId }).sort({ createdAt: -1 }).limit(safeLimit).lean(),
    GrowthReferral.find({ inviteeUserId: userId }).sort({ createdAt: -1 }).limit(100).lean(),
    getReferralWalletSummary(userId),
    ReferralWalletTransaction.find({ userId }).sort({ createdAt: -1 }).limit(200).lean(),
    ReferralPayout.find({ userId }).sort({ createdAt: -1 }).limit(200).lean(),
    ReferralPayoutRequest.find({ userId }).sort({ createdAt: -1 }).limit(100).lean(),
    getReferralSettings(),
  ]);
  const ids = new Set([String(userId)]);
  for (const referral of [...inviterDocs, ...inviteeDocs]) {
    ids.add(String(referral.inviterId));
    ids.add(String(referral.inviteeUserId));
  }
  const usersById = await fetchUsersMap(ids);
  const referrals = inviterDocs.map((referral) => buildReferralView(referral, usersById));
  const inviteeReferrals = inviteeDocs.map((referral) => buildReferralView(referral, usersById));
  const baseUser = publicUser(usersById.get(String(userId)) || userDoc);
  return {
    user: {
      ...baseUser,
      phone: userDoc.phone || '',
      lastDeviceIdHash: userDoc.lastDeviceIdHash || '',
      lastIpHash: userDoc.lastIpHash || '',
    },
    wallet,
    codes,
    referrals,
    inviteeReferrals,
    transactions,
    payouts,
    payoutRequests,
    settings,
    autoPayout: { enabled: settings.autoPayoutEnabled, providers: getAutoPayoutProviders() },
    stats: {
      totalReferrals: referrals.length,
      rewardedReferrals: referrals.filter((item) => item.status === 'rewarded').length,
      pendingReferrals: referrals.filter((item) => item.status === 'pending').length,
      connectedReferrals: referrals.filter((item) => item.inviteeConnected).length,
      usedReferrals: referrals.filter((item) => item.inviteeUsedApp).length,
      totalEarnedMinor: referrals
        .filter((item) => item.status === 'rewarded')
        .reduce((sum, item) => sum + Number(item.rewardAmountMinor || 0), 0),
    },
  };
}

async function backfillQualifiedReferrals({ actorId = null, limit = 500 } = {}) {
  const safeLimit = Math.min(1000, Math.max(1, Number(limit) || 500));
  const rows = await GrowthReferral.find({
    status: 'qualified',
    $or: [
      { inviteeFirstUsedAt: { $ne: null } },
      { 'metadata.rewardTrigger': { $ne: 'invitee_first_use' } },
    ],
  })
    .sort({ createdAt: 1 })
    .limit(safeLimit)
    .select('_id')
    .lean();
  let credited = 0;
  let alreadyCredited = 0;
  let failed = 0;
  const failures = [];
  for (const row of rows) {
    try {
      const result = await creditReferralReward({ referralId: row._id, actorId });
      if (result?.credited) credited += 1;
      else if (result?.alreadyCredited) alreadyCredited += 1;
    } catch (error) {
      failed += 1;
      if (failures.length < 10) failures.push({ referralId: String(row._id), error: error?.message || 'Erreur inconnue' });
    }
  }
  return { processed: rows.length, credited, alreadyCredited, failed, failures };
}

function csvCell(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function isoDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function csvMoney(minor) {
  return (Number(minor || 0) / 100).toFixed(2);
}

async function exportReferralCsv({ type = 'referrals' } = {}) {
  const normalized = String(type || 'referrals').trim().toLowerCase();
  const dateStamp = new Date().toISOString().slice(0, 10);
  let headers = [];
  let rows = [];
  let label = 'parrainages';

  if (normalized === 'payouts') {
    label = 'paiements';
    const docs = await ReferralPayout.find({}).sort({ createdAt: -1 }).limit(5000).lean();
    const usersById = await fetchUsersMap(docs.map((doc) => doc.userId));
    headers = ['Date', 'Utilisateur', 'Email', 'Montant $', 'Devise', 'Méthode', 'Destination', 'Référence', 'Statut', 'Payé le', 'Source', 'Fournisseur', 'ID fournisseur', 'Note', 'Erreur paiement auto'];
    rows = docs.map((doc) => {
      const user = usersById.get(String(doc.userId)) || {};
      return [isoDate(doc.createdAt), user.name || '', user.email || '', csvMoney(doc.amountMinor), doc.currency || 'USD', doc.method || '', doc.destination || '', doc.reference || '', doc.status || '', isoDate(doc.paidAt), doc.source || 'admin', doc.provider || 'manual', doc.providerPayoutId || '', doc.note || '', doc.autoPayoutError || ''];
    });
  } else if (normalized === 'requests') {
    label = 'demandes-paiement';
    const docs = await ReferralPayoutRequest.find({}).sort({ createdAt: -1 }).limit(5000).lean();
    const usersById = await fetchUsersMap(docs.map((doc) => doc.userId));
    headers = ['Date', 'Utilisateur', 'Email', 'Montant $', 'Devise', 'Méthode', 'Destination', 'Statut', 'Traité le', 'Motif refus', 'ID paiement'];
    rows = docs.map((doc) => {
      const user = usersById.get(String(doc.userId)) || {};
      return [isoDate(doc.createdAt), user.name || '', user.email || '', csvMoney(doc.amountMinor), doc.currency || 'USD', doc.method || '', doc.destination || '', doc.status || '', isoDate(doc.reviewedAt), doc.rejectionReason || '', doc.payoutId ? String(doc.payoutId) : ''];
    });
  } else if (normalized === 'transactions') {
    label = 'mouvements';
    const docs = await ReferralWalletTransaction.find({}).sort({ createdAt: -1 }).limit(5000).lean();
    const usersById = await fetchUsersMap(docs.map((doc) => doc.userId));
    headers = ['Date', 'Utilisateur', 'Email', 'Type', 'Montant $', 'Devise', 'Solde après $', 'Source', 'Description'];
    rows = docs.map((doc) => {
      const user = usersById.get(String(doc.userId)) || {};
      return [isoDate(doc.createdAt), user.name || '', user.email || '', doc.type || '', csvMoney(doc.amountMinor), doc.currency || 'USD', csvMoney(doc.balanceAfterMinor), doc.sourceType || '', doc.description || ''];
    });
  } else {
    const docs = await GrowthReferral.find({}).sort({ createdAt: -1 }).limit(5000).lean();
    const ids = [];
    for (const doc of docs) {
      ids.push(doc.inviterId, doc.inviteeUserId);
    }
    const usersById = await fetchUsersMap(ids);
    headers = ['Date', 'Heure', 'Parrain', 'Email parrain', 'Filleul', 'Email filleul', 'Code', 'Pays', 'Fuseau', 'Connecté', 'Dernière activité', 'A utilisé app', 'Première utilisation', 'Activités', 'Récompense $', 'Devise', 'Statut', 'Alertes fraude', 'IP', 'Empreinte appareil'];
    rows = docs.map((doc) => {
      const view = buildReferralView(doc, usersById);
      return [
        isoDate(doc.createdAt),
        doc.createdAt ? new Date(doc.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '',
        view.inviter?.name || '', view.inviter?.email || '', view.invitee?.name || '', view.invitee?.email || '',
        doc.code || '', view.countryName || view.countryCode || '', view.timezone || '',
        view.inviteeConnected ? 'Oui' : 'Non', isoDate(view.invitee?.lastActiveAt),
        view.inviteeUsedApp ? 'Oui' : 'Non', isoDate(view.inviteeFirstUsedAt), view.inviteeUsageCount,
        csvMoney(view.rewardAmountMinor), view.currency || 'USD', view.status || '',
        (doc.fraudFlags || []).join(' | '), doc.metadata?.ip || '', doc.deviceIdHash || doc.metadata?.deviceIdHash || '',
      ];
    });
  }

  const csv = [headers.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\r\n');
  return { filename: `goon-${label}-${dateStamp}.csv`, csv };
}

module.exports = {
  MAX_ADJUST_MINOR,
  MIN_REASON_LENGTH,
  PAYOUT_METHODS,
  REFERRAL_CURRENCY,
  REFERRAL_REWARD_MINOR,
  adjustReferralWallet,
  approveReferral,
  approveReferralPayoutRequest,
  attemptAutomaticReferralPayout,
  backfillQualifiedReferrals,
  cancelReferralPayout,
  cancelReferralPayoutRequest,
  countryNameFor,
  createReferralPayout,
  createReferralPayoutRequest,
  creditReferralReward,
  ensureReferralWallet,
  exportReferralCsv,
  getAdminReferralDetails,
  getAdminReferralOverview,
  getReferralPayoutOptions,
  getReferralWalletSummary,
  isValidObjectId,
  markReferralPayoutPaid,
  normalizeAmountMinor,
  normalizeCountryCode,
  normalizePayoutDestination,
  normalizePayoutMethod,
  normalizeReason,
  normalizeTimezone,
  recordInviteeActivity,
  rejectReferral,
  rejectReferralPayoutRequest,
};
