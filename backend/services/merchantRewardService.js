const mongoose = require('mongoose');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const SalesOrder = require('../models/SalesOrder');

const ATTRIBUTION_DAYS = 7;
const MAX_OFFERS = 200;

function validationError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function normalizePagination(page, limit) {
  const parsedPage = Number.parseInt(page, 10);
  const parsedLimit = Number.parseInt(limit, 10);
  return {
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    limit: Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 25,
  };
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toObjectId(value, message) {
  if (!mongoose.Types.ObjectId.isValid(String(value || ''))) throw validationError(message);
  return new mongoose.Types.ObjectId(String(value));
}

function buildOfferStats({ offer, redemptions = [], orders = [] }) {
  const confirmedRows = redemptions.filter((row) => row.status === 'redeemed' && row.confirmedAt);
  const reserved = redemptions.filter((row) => row.status === 'reserved').length;
  const expired = redemptions.filter((row) => row.status === 'expired').length;
  const redeemed = confirmedRows.length;

  let estimatedRevenueMinor = 0;
  if (confirmedRows.length && orders.length) {
    const byUser = new Map();
    for (const row of confirmedRows) {
      const key = String(row.userId);
      if (!byUser.has(key)) byUser.set(key, []);
      byUser.get(key).push(new Date(row.confirmedAt).getTime());
    }
    for (const order of orders) {
      const userKey = String(order.createdBy || '');
      if (!userKey || !byUser.has(userKey)) continue;
      const createdAt = new Date(order.createdAt).getTime();
      const matches = byUser.get(userKey).some((confirmedAt) => createdAt >= confirmedAt
        && createdAt <= confirmedAt + ATTRIBUTION_DAYS * 24 * 60 * 60 * 1000);
      if (matches) estimatedRevenueMinor += Number(order.paidMinor || 0);
    }
  }

  const quantityLimit = offer.quantityLimit == null ? null : Number(offer.quantityLimit);
  const usageRate = quantityLimit
    ? Math.min(100, Math.round(((redeemed + reserved) / quantityLimit) * 1000) / 10)
    : (redeemed > 0 ? 100 : 0);

  return {
    redemptions: redeemed,
    reserved,
    expired,
    usageRate,
    estimatedRevenueMinor,
    currency: orders[0]?.currency || 'USD',
    remainingQuantity: quantityLimit == null ? null : Math.max(0, quantityLimit - redeemed - reserved),
  };
}

function createMerchantRewardService({
  offers = GoOnRewardOffer,
  redemptions = GoOnRewardRedemption,
  orders = SalesOrder,
  now = () => new Date(),
} = {}) {
  async function decorate(companyObjectId, offerRows) {
    if (!offerRows.length) return [];
    const offerIds = offerRows.map((offer) => offer._id);
    const [redemptionRows, orderRows] = await Promise.all([
      redemptions.find({ companyId: companyObjectId, offerId: { $in: offerIds } })
        .select('offerId userId status confirmedAt createdAt')
        .limit(5000)
        .lean(),
      orders.find({
        companyId: companyObjectId,
        status: { $ne: 'cancelled' },
        paidMinor: { $gt: 0 },
        createdAt: { $gte: new Date(now().getTime() - 365 * 24 * 60 * 60 * 1000) },
      }).select('createdBy paidMinor currency createdAt').limit(5000).lean(),
    ]);
    const byOffer = new Map();
    for (const row of Array.isArray(redemptionRows) ? redemptionRows : []) {
      const key = String(row.offerId);
      if (!byOffer.has(key)) byOffer.set(key, []);
      byOffer.get(key).push(row);
    }
    return offerRows.map((offer) => ({
      ...offer,
      stats: buildOfferStats({
        offer,
        redemptions: byOffer.get(String(offer._id)) || [],
        orders: Array.isArray(orderRows) ? orderRows : [],
      }),
    }));
  }

  return {
    async listOffers({ companyId, status = '', q = '', page, limit } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const { page: safePage, limit: safeLimit } = normalizePagination(page, limit);
      const filter = { companyId: companyObjectId };
      if (['draft', 'active', 'archived'].includes(String(status))) filter.status = status;
      const query = String(q || '').trim().slice(0, 100);
      if (query) filter.$or = [{ title: new RegExp(escapeRegex(query), 'i') }, { description: new RegExp(escapeRegex(query), 'i') }];
      const [rows, total] = await Promise.all([
        offers.find(filter).sort({ createdAt: -1, _id: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).lean(),
        offers.countDocuments(filter),
      ]);
      const decorated = await decorate(companyObjectId, Array.isArray(rows) ? rows : []);
      return {
        data: decorated,
        pagination: { page: safePage, limit: safeLimit, total: Number(total) || 0, pages: Math.ceil((Number(total) || 0) / safeLimit) || 1 },
      };
    },

    async getOfferStats({ companyId, offerId } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const id = toObjectId(offerId, 'Identifiant de récompense invalide.');
      const offer = await offers.findOne({ _id: id, companyId: companyObjectId }).lean();
      if (!offer) throw validationError('Récompense introuvable.', 404);
      const [decorated] = await decorate(companyObjectId, [offer]);
      return decorated;
    },

    async duplicateOffer({ companyId, offerId, actorId } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const id = toObjectId(offerId, 'Identifiant de récompense invalide.');
      const source = await offers.findOne({ _id: id, companyId: companyObjectId }).lean();
      if (!source) throw validationError('Récompense introuvable.', 404);
      const suffix = ' (copie)';
      const title = `${String(source.title || 'Récompense').slice(0, 120 - suffix.length)}${suffix}`;
      const copy = await offers.create({
        companyId: companyObjectId,
        createdBy: actorId,
        updatedBy: actorId,
        title,
        description: source.description || '',
        pointsCost: source.pointsCost,
        quantityLimit: source.quantityLimit,
        reservedQuantity: 0,
        redeemedQuantity: 0,
        status: 'draft',
        startsAt: null,
        expiresAt: null,
        conditions: source.conditions || '',
      });
      return copy;
    },

    async suspendOffer({ companyId, offerId, actorId } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const id = toObjectId(offerId, 'Identifiant de récompense invalide.');
      const offer = await offers.findOneAndUpdate(
        { _id: id, companyId: companyObjectId, status: { $ne: 'archived' } },
        { $set: { status: 'archived', updatedBy: actorId } },
        { new: true },
      ).lean();
      if (!offer) {
        const existing = await offers.findOne({ _id: id, companyId: companyObjectId }).select('_id').lean();
        if (!existing) throw validationError('Récompense introuvable.', 404);
        return { _id: String(id), status: 'archived', unchanged: true };
      }
      return offer;
    },
  };
}

module.exports = {
  ATTRIBUTION_DAYS,
  buildOfferStats,
  createMerchantRewardService,
  merchantRewardService: createMerchantRewardService(),
  normalizePagination,
};
