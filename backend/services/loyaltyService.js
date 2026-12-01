const mongoose = require('mongoose');
const Company = require('../models/company');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const LoyaltyTransaction = require('../models/LoyaltyTransaction');
const SalesOrder = require('../models/SalesOrder');
const { getCompanyModuleKeys } = require('./businessModuleService');

function getMinorUnitScale(currency) {
  try {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
    return 10 ** digits;
  } catch {
    return 100;
  }
}

function calculateEarnedLoyaltyPoints(amountMinor, currency, pointsPerMajorUnit = 1) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return 0;
  if (!Number.isSafeInteger(pointsPerMajorUnit) || pointsPerMajorUnit < 1 || pointsPerMajorUnit > 1000) return 0;
  const scale = getMinorUnitScale(String(currency || '').trim().toUpperCase());
  return Math.floor((amountMinor * pointsPerMajorUnit) / scale);
}

function calculateLoyaltyDiscount(points, currency) {
  if (!Number.isSafeInteger(points) || points < 0 || points > 100000000) return 0;
  return Math.floor((points * getMinorUnitScale(String(currency || '').trim().toUpperCase())) / 100);
}

async function reserveLoyaltyPoints({ companyId, userId, currency, points, subtotalMinor, session }) {
  if (!points) return { accountId: null, points: 0, discountMinor: 0 };
  if (!Number.isSafeInteger(points) || points < 1 || points > 100000000) {
    const error = new Error('Le nombre de points demandé est invalide.');
    error.status = 400;
    throw error;
  }
  if (!userId) {
    const error = new Error('Connecte-toi pour utiliser tes points fidélité.');
    error.status = 401;
    throw error;
  }
  await releaseExpiredLoyaltyReservations(companyId, userId);
  const discountMinor = calculateLoyaltyDiscount(points, currency);
  if (!discountMinor || discountMinor >= subtotalMinor) {
    const error = new Error('Le nombre de points dépasse le montant utilisable de cette commande.');
    error.status = 400;
    throw error;
  }
  const account = await LoyaltyAccount.findOneAndUpdate(
    { companyId, userId, currency, pointsBalance: { $gte: points } },
    { $inc: { pointsBalance: -points, reservedPoints: points } },
    { new: true, session },
  );
  if (!account) {
    const error = new Error('Solde de points fidélité insuffisant.');
    error.status = 409;
    throw error;
  }
  return { accountId: account._id, points, discountMinor };
}

async function releaseExpiredLoyaltyReservations(companyId, userId, now = new Date()) {
  const expiredOrders = await SalesOrder.find({
    companyId,
    createdBy: userId,
    loyaltyReservationStatus: 'reserved',
    status: 'draft',
    paymentStatus: { $ne: 'authorized' },
    loyaltyReservationExpiresAt: { $lte: now },
  }).select('_id currency loyaltyPointsRedeemed').limit(100).lean();
  let releasedCount = 0;
  for (const expiredOrder of expiredOrders) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const order = await SalesOrder.findOneAndUpdate({
          _id: expiredOrder._id,
          companyId,
          createdBy: userId,
          loyaltyReservationStatus: 'reserved',
          status: 'draft',
          paymentStatus: { $ne: 'authorized' },
          loyaltyReservationExpiresAt: { $lte: now },
        }, { $set: { loyaltyReservationStatus: 'released' } }, { new: true, session });
        if (!order) return;
        await releaseLoyaltyReservation({
          companyId,
          userId,
          currency: order.currency,
          points: order.loyaltyPointsRedeemed,
          session,
        });
        releasedCount += 1;
      });
    } finally {
      await session.endSession();
    }
  }
  return releasedCount;
}

async function releaseLoyaltyReservation({ companyId, userId, currency, points, session }) {
  if (!points) return;
  await LoyaltyAccount.updateOne(
    { companyId, userId, currency, reservedPoints: { $gte: points } },
    { $inc: { reservedPoints: -points, pointsBalance: points } },
    session ? { session } : {},
  );
}

async function commitLoyaltyReservation({ companyId, userId, currency, points, orderId, session }) {
  if (!points) return;
  const existing = await LoyaltyTransaction.findOne({ orderId, type: 'redeem' }).session(session || null).lean();
  if (existing) return;
  const account = await LoyaltyAccount.findOneAndUpdate(
    { companyId, userId, currency, reservedPoints: { $gte: points } },
    { $inc: { reservedPoints: -points, lifetimeRedeemedPoints: points } },
    { new: true, session },
  );
  if (!account) {
    const error = new Error('La réservation des points a expiré.');
    error.status = 409;
    throw error;
  }
  await LoyaltyTransaction.create([{
    companyId, accountId: account._id, userId, orderId, currency, points, type: 'redeem',
  }], { session });
}

async function commitLoyaltyReservationForPaidOrder(order, session) {
  if (!order || order.paymentStatus !== 'paid' || order.loyaltyReservationStatus !== 'reserved') return 0;
  await commitLoyaltyReservation({
    companyId: order.companyId,
    userId: order.createdBy,
    currency: order.currency,
    points: order.loyaltyPointsRedeemed,
    orderId: order._id,
    session,
  });
  order.loyaltyReservationStatus = 'redeemed';
  await order.save(session ? { session } : {});
  return order.loyaltyPointsRedeemed;
}

async function restoreLoyaltyForCancelledOrder(order, session) {
  if (!order?.createdBy) return;
  const key = { companyId: order.companyId, userId: order.createdBy, currency: order.currency };
  if (order.loyaltyReservationStatus === 'reserved' && order.loyaltyPointsRedeemed > 0) {
    await releaseLoyaltyReservation({ ...key, points: order.loyaltyPointsRedeemed, session });
    order.loyaltyReservationStatus = 'released';
  } else if (order.loyaltyReservationStatus === 'redeemed' && order.loyaltyPointsRedeemed > 0) {
    const existingRefund = await LoyaltyTransaction.findOne({ orderId: order._id, type: 'refund' }).session(session || null).lean();
    if (!existingRefund) {
      const account = await LoyaltyAccount.findOneAndUpdate(
        key,
        { $inc: { pointsBalance: order.loyaltyPointsRedeemed, lifetimeRedeemedPoints: -order.loyaltyPointsRedeemed } },
        { new: true, session },
      );
      if (account) await LoyaltyTransaction.create([{
        companyId: order.companyId,
        accountId: account._id,
        userId: order.createdBy,
        orderId: order._id,
        currency: order.currency,
        points: order.loyaltyPointsRedeemed,
        type: 'refund',
      }], { session });
    }
    order.loyaltyReservationStatus = 'released';
  }

  if (order.loyaltyPointsAwarded && order.loyaltyPointsEarned > 0) {
    const existingReversal = await LoyaltyTransaction.findOne({ orderId: order._id, type: 'reversal' }).session(session || null).lean();
    if (!existingReversal) {
      const account = await LoyaltyAccount.findOneAndUpdate(
        key,
        { $inc: { pointsBalance: -order.loyaltyPointsEarned, lifetimeReversedPoints: order.loyaltyPointsEarned } },
        { new: true, session },
      );
      if (account) await LoyaltyTransaction.create([{
        companyId: order.companyId,
        accountId: account._id,
        userId: order.createdBy,
        orderId: order._id,
        currency: order.currency,
        points: order.loyaltyPointsEarned,
        type: 'reversal',
      }], { session });
      order.loyaltyPointsAwarded = false;
    }
  }
}

async function awardLoyaltyPointsForPaidOrder(order, { session, company: providedCompany } = {}) {
  if (!order?.createdBy || order.paymentStatus !== 'paid' || order.loyaltyPointsAwarded) return 0;
  const company = providedCompany || await Company.findById(order.companyId)
    .select('categoryId categoryIds businessTypeId platformConfig enabledModules')
    .session(session || null)
    .lean();
  if (!company || !getCompanyModuleKeys(company).includes('loyalty')) return 0;

  const eligibleAmountMinor = Math.max(0, Number(order.totalMinor || 0) - Number(order.tipMinor || 0) - Number(order.deliveryFeeMinor || 0));
  const points = calculateEarnedLoyaltyPoints(eligibleAmountMinor, order.currency);
  if (points < 1) return 0;
  const account = await LoyaltyAccount.findOneAndUpdate(
    { companyId: order.companyId, userId: order.createdBy, currency: order.currency },
    {
      $inc: { pointsBalance: points, lifetimeEarnedPoints: points },
      $setOnInsert: { companyId: order.companyId, userId: order.createdBy, currency: order.currency },
    },
    { new: true, upsert: true, session },
  );
  await LoyaltyTransaction.create([{
    companyId: order.companyId,
    accountId: account._id,
    userId: order.createdBy,
    orderId: order._id,
    currency: order.currency,
    points,
    type: 'earn',
  }], { session });
  order.loyaltyPointsEarned = points;
  order.loyaltyPointsAwarded = true;
  await order.save({ session });
  return points;
}

module.exports = {
  awardLoyaltyPointsForPaidOrder,
  calculateLoyaltyDiscount,
  calculateEarnedLoyaltyPoints,
  commitLoyaltyReservation,
  commitLoyaltyReservationForPaidOrder,
  getMinorUnitScale,
  releaseLoyaltyReservation,
  releaseExpiredLoyaltyReservations,
  restoreLoyaltyForCancelledOrder,
  reserveLoyaltyPoints,
};