const COUPON_STATUSES = new Set(['active', 'archived']);
const mongoose = require('mongoose');
const PromotionCoupon = require('../models/PromotionCoupon');
const SalesOrder = require('../models/SalesOrder');

function invalidCoupon(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function normalizePromotionCoupon(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidCoupon('Les informations du coupon sont invalides.');
  }
  const code = String(input.code || '').trim().toUpperCase()
    || String(input.title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
  const title = String(input.title || '').trim().slice(0, 100);
  const currency = String(input.currency || '').trim().toUpperCase();
  const discountPercent = Number(input.discountPercent);
  const minSubtotalMinor = Number(input.minSubtotalMinor || 0);
  const maxDiscountMinor = input.maxDiscountMinor == null || input.maxDiscountMinor === ''
    ? null
    : Number(input.maxDiscountMinor);
  const maxRedemptions = input.maxRedemptions == null || input.maxRedemptions === ''
    ? null
    : Number(input.maxRedemptions);
  const applicableProductIds = Array.isArray(input.applicableProductIds)
    ? [...new Set(input.applicableProductIds.map((id) => String(id || '').trim()).filter((id) => mongoose.Types.ObjectId.isValid(id)))]
    : [];
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) throw invalidCoupon('Le code doit contenir 3 à 32 lettres, chiffres, tirets ou underscores.');
  if (!title) throw invalidCoupon('Le nom de la promotion est obligatoire.');
  if (!/^[A-Z]{3}$/.test(currency)) throw invalidCoupon('La devise du coupon doit être précisée.');
  if (!Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > 90) {
    throw invalidCoupon('La remise doit être comprise entre 1 et 90 %.');
  }
  if (!Number.isSafeInteger(minSubtotalMinor) || minSubtotalMinor < 0 || minSubtotalMinor > 100000000000) {
    throw invalidCoupon('Le minimum d’achat est invalide.');
  }
  if (maxDiscountMinor !== null && (!Number.isSafeInteger(maxDiscountMinor) || maxDiscountMinor < 1)) {
    throw invalidCoupon('Le plafond de remise est invalide.');
  }
  if (maxRedemptions !== null && (!Number.isSafeInteger(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 10000000)) {
    throw invalidCoupon('La limite d’utilisation est invalide.');
  }

  let startsAt = input.startsAt ? new Date(input.startsAt) : null;
  let expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  if ((startsAt && !Number.isFinite(startsAt.getTime())) || (expiresAt && !Number.isFinite(expiresAt.getTime()))) {
    throw invalidCoupon('La période du coupon est invalide.');
  }
  if (startsAt) startsAt = new Date(Date.UTC(startsAt.getUTCFullYear(), startsAt.getUTCMonth(), startsAt.getUTCDate(), 0, 0, 0, 0));
  if (expiresAt) expiresAt = new Date(Date.UTC(expiresAt.getUTCFullYear(), expiresAt.getUTCMonth(), expiresAt.getUTCDate(), 23, 59, 59, 999));
  if (startsAt && expiresAt && startsAt >= expiresAt) throw invalidCoupon('La fin doit être postérieure au début.');

  const status = String(input.status || 'active').trim().toLowerCase();
  if (!COUPON_STATUSES.has(status)) throw invalidCoupon('Le statut du coupon est invalide.');
  return { code, title, currency, discountPercent, minSubtotalMinor, maxDiscountMinor, maxRedemptions, applicableProductIds, startsAt, expiresAt, status };
}

function calculateCouponDiscount(coupon, subtotalMinor, now = new Date(), currency = coupon?.currency, eligibleSubtotalMinor = subtotalMinor) {
  if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor <= 0) throw invalidCoupon('Le sous-total est invalide.');
  if (!coupon || coupon.status !== 'active') throw invalidCoupon('Ce code promotionnel n’est pas actif.', 404);
  if (String(coupon.currency || '').toUpperCase() !== String(currency || '').toUpperCase()) {
    throw invalidCoupon('Ce code promotionnel est dans une autre devise.');
  }
  if (coupon.startsAt && new Date(coupon.startsAt).getTime() > now.getTime()) throw invalidCoupon('Ce code promotionnel n’est pas encore valide.');
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= now.getTime()) throw invalidCoupon('Ce code promotionnel a expiré.');
  if (eligibleSubtotalMinor < coupon.minSubtotalMinor) throw invalidCoupon('Le minimum d’achat requis n’est pas atteint.');
  if (coupon.maxRedemptions != null && Number(coupon.redemptionCount || 0) + Number(coupon.reservedCount || 0) >= coupon.maxRedemptions) {
    throw invalidCoupon('Ce code promotionnel a atteint sa limite d’utilisation.', 409);
  }

  let discountMinor = Math.round((eligibleSubtotalMinor * coupon.discountPercent) / 100);
  if (coupon.maxDiscountMinor != null) discountMinor = Math.min(discountMinor, coupon.maxDiscountMinor);
  return Math.min(discountMinor, subtotalMinor - 1);
}

async function reserveCouponRedemption(coupon, now = new Date()) {
  const filter = {
    _id: coupon._id,
    status: 'active',
    $and: [
      { $or: [{ startsAt: null }, { startsAt: { $exists: false } }, { startsAt: { $lte: now } }] },
      { $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
    ],
  };
  filter.$expr = coupon.maxRedemptions == null
    ? undefined
    : { $lt: [{ $add: [{ $ifNull: ['$redemptionCount', 0] }, { $ifNull: ['$reservedCount', 0] }] }, '$maxRedemptions'] };
  if (filter.$expr === undefined) delete filter.$expr;
  const reserved = await PromotionCoupon.findOneAndUpdate(
    filter,
    { $inc: { reservedCount: 1 } },
    { new: true },
  ).lean();
  if (!reserved) throw invalidCoupon('Le code vient d’être épuisé. Réessaie avec un autre code.', 409);
  return reserved;
}

async function releaseCouponReservation(couponId, session) {
  if (!couponId) return;
  await PromotionCoupon.updateOne({ _id: couponId, reservedCount: { $gt: 0 } }, { $inc: { reservedCount: -1 } }, session ? { session } : {});
}

async function commitCouponReservation(couponId, session) {
  if (!couponId) return;
  const result = await PromotionCoupon.updateOne(
    { _id: couponId, reservedCount: { $gt: 0 } },
    { $inc: { reservedCount: -1, redemptionCount: 1 } },
    session ? { session } : {},
  );
  if (!result.modifiedCount) throw invalidCoupon('La réservation du coupon a expiré.', 409);
}

async function releaseCouponRedemption(couponId, session) {
  if (!couponId) return;
  await PromotionCoupon.updateOne({ _id: couponId, redemptionCount: { $gt: 0 } }, { $inc: { redemptionCount: -1 } }, session ? { session } : {});
}

async function releaseExpiredCouponReservations(couponId, now = new Date()) {
  const expiredOrders = await SalesOrder.find({
    promotionCouponId: couponId,
    promotionReservationStatus: 'reserved',
    status: 'draft',
    paymentStatus: { $ne: 'authorized' },
    promotionReservationExpiresAt: { $lte: now },
  }).select('_id').limit(100).lean();
  let releasedCount = 0;
  for (const expiredOrder of expiredOrders) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const order = await SalesOrder.findOneAndUpdate({
          _id: expiredOrder._id,
          promotionCouponId: couponId,
          promotionReservationStatus: 'reserved',
          status: 'draft',
          paymentStatus: { $ne: 'authorized' },
          promotionReservationExpiresAt: { $lte: now },
        }, { $set: { promotionReservationStatus: 'released' } }, { new: true, session });
        if (!order) return;
        await releaseCouponReservation(couponId, session);
        releasedCount += 1;
      });
    } finally {
      await session.endSession();
    }
  }
  return releasedCount;
}

module.exports = {
  calculateCouponDiscount,
  commitCouponReservation,
  normalizePromotionCoupon,
  releaseCouponReservation,
  releaseCouponRedemption,
  releaseExpiredCouponReservations,
  reserveCouponRedemption,
};