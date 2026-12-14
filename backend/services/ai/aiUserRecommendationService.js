'use strict';

const mongoose = require('mongoose');
const Company = require('../../models/company');
const Product = require('../../models/Product');
const PromotionCoupon = require('../../models/PromotionCoupon');
const GoOnRewardOffer = require('../../models/GoOnRewardOffer');
const BusinessPublicEvent = require('../../models/BusinessPublicEvent');
const UserCategoryInterestSignal = require('../../models/UserCategoryInterestSignal');
const AIRecommendation = require('../../models/AIRecommendation');
const { createRecommendationService } = require('../recommendationService');

const recommendationService = createRecommendationService();
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ITEMS = 20;

const PUBLIC_COMPANY_FILTER = {
  'archive.archivedAt': null,
  $or: [
    { setupStatus: 'ready' },
    { profileValidatedAt: { $type: 'date' } },
    { isVerified: true },
  ],
};

function text(value, max = 200) {
  return String(value || '').trim().slice(0, max);
}

function categoryIds(company) {
  return [...new Set([
    ...(Array.isArray(company?.categoryIds) ? company.categoryIds : []),
    company?.categoryId,
    company?.businessTypeId,
  ].map((value) => text(value, 60)).filter(Boolean))];
}

function isRestaurant(company) {
  return categoryIds(company).some((value) => /restaurant|food|cafe|bakery|bar/i.test(value));
}

function score(value, fallback = 50) {
  const number = Number(value);
  return Math.max(0, Math.min(100, Number.isFinite(number) ? number : fallback));
}

function confidence(value, fallback = 0.6) {
  const number = Number(value);
  return Math.max(0, Math.min(1, Number.isFinite(number) ? number : fallback));
}

function rankRecommendationItems(items = []) {
  const seen = new Set();
  return (Array.isArray(items) ? items : [])
    .filter((item) => item && item.kind && item.targetType && item.targetId)
    .filter((item) => {
      const key = `${item.kind}:${item.targetType}:${item.targetId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((left, right) => score(right.score) - score(left.score)
      || confidence(right.confidence) - confidence(left.confidence)
      || String(left.title).localeCompare(String(right.title)))
    .slice(0, MAX_ITEMS);
}

function companyItem(company, recommendation = {}) {
  const kind = isRestaurant(company) ? 'restaurant' : 'business';
  return {
    kind,
    targetType: 'company',
    targetId: String(company._id),
    title: text(company.name, 140) || 'Commerce GoOn',
    subtitle: text(company.location || company.city || '', 220),
    reason: text(recommendation.reason || 'Correspond à vos catégories et à votre activité récente sur GoOn.', 400),
    dataSources: ['interests', 'categories', 'follows'],
    score: score(55 + Math.min(35, Number(recommendation.score) || 0)),
    confidence: confidence(0.62 + Math.min(0.2, (Number(recommendation.score) || 0) / 500), 0.62),
    metadata: {
      companyId: String(company._id),
      logo: text(company.logo, 2048),
      categoryId: text(company.categoryId || company.businessTypeId, 60),
      location: text(company.location || company.city, 120),
    },
  };
}

async function buildUserRecommendations({ userId, firebaseUid, language = 'fr' } = {}) {
  if (!userId || !mongoose.Types.ObjectId.isValid(String(userId))) {
    throw Object.assign(new Error('Utilisateur invalide.'), { status: 400 });
  }
  const generatedAt = new Date();
  const expiresAt = new Date(generatedAt.getTime() + CACHE_TTL_MS);
  const items = [];

  let businessRows = [];
  try {
    businessRows = await recommendationService.getBusinessRecommendations(firebaseUid, { limit: 8 });
  } catch {
    businessRows = [];
  }
  for (const company of businessRows) items.push(companyItem(company, company.recommendation));

  const candidateCompanies = await Company.find(PUBLIC_COMPANY_FILTER)
    .select('_id name logo categoryId categoryIds businessTypeId location city services createdAt')
    .sort({ createdAt: -1, _id: -1 })
    .limit(80)
    .lean();
  const companyById = new Map(candidateCompanies.map((company) => [String(company._id), company]));
  for (const company of businessRows) {
    if (!companyById.has(String(company._id))) companyById.set(String(company._id), company);
  }
  const companyIds = [...companyById.keys()].filter((id) => mongoose.Types.ObjectId.isValid(id));

  const [offers, promotions, products, events, categorySignals] = await Promise.all([
    companyIds.length ? GoOnRewardOffer.find({
      companyId: { $in: companyIds },
      status: 'active',
      $or: [{ expiresAt: null }, { expiresAt: { $gt: generatedAt } }],
    }).select('companyId title description pointsCost redeemedQuantity quantityLimit expiresAt').limit(30).lean() : [],
    companyIds.length ? PromotionCoupon.find({
      companyId: { $in: companyIds },
      status: 'active',
      $or: [{ expiresAt: null }, { expiresAt: { $gt: generatedAt } }],
    }).select('companyId code title discountPercent expiresAt').limit(30).lean() : [],
    companyIds.length ? Product.find({
      companyId: { $in: companyIds },
      status: 'active',
      isAvailable: true,
    }).select('companyId name description priceMinor currency isFeatured likesCount badge').sort({ isFeatured: -1, likesCount: -1 }).limit(30).lean() : [],
    companyIds.length ? BusinessPublicEvent.find({
      companyId: { $in: companyIds },
      status: 'published',
      startsAt: { $gte: generatedAt },
    }).select('companyId title description startsAt venue').sort({ startsAt: 1 }).limit(15).lean() : [],
    UserCategoryInterestSignal.find({ userId, occurredAt: { $gte: new Date(generatedAt.getTime() - 90 * 24 * 60 * 60 * 1000) } })
      .select('categoryId delta').limit(500).lean(),
  ]);

  for (const offer of offers) {
    const company = companyById.get(String(offer.companyId));
    if (!company) continue;
    const redeemed = Number(offer.redeemedQuantity) || 0;
    const limit = Number(offer.quantityLimit) || 0;
    items.push({
      kind: 'reward',
      targetType: 'reward',
      targetId: String(offer._id),
      title: text(offer.title, 140),
      subtitle: `${text(company.name, 100)} · ${Number(offer.pointsCost) || 0} points`,
      reason: `Récompense active chez ${text(company.name, 80)}. Vous pouvez utiliser vos points GoOn Rewards.`,
      dataSources: ['rewards', 'company_catalog'],
      score: score(58 + Math.min(25, redeemed * 2) + (limit && redeemed < limit ? 5 : 0)),
      confidence: 0.66,
      metadata: { companyId: String(company._id), pointsCost: Number(offer.pointsCost) || 0, expiresAt: offer.expiresAt || null },
    });
  }

  for (const promotion of promotions) {
    const company = companyById.get(String(promotion.companyId));
    if (!company) continue;
    items.push({
      kind: 'promotion',
      targetType: 'promotion',
      targetId: String(promotion._id),
      title: text(promotion.title, 140),
      subtitle: `${text(company.name, 100)} · -${Number(promotion.discountPercent) || 0}%`,
      reason: `Promotion active chez ${text(company.name, 80)}. Vérifiez les conditions avant de l’utiliser.`,
      dataSources: ['promotions', 'company_catalog'],
      score: score(56 + Math.min(20, Number(promotion.discountPercent) || 0)),
      confidence: 0.64,
      metadata: { companyId: String(company._id), code: text(promotion.code, 32), expiresAt: promotion.expiresAt || null },
    });
  }

  for (const product of products) {
    const company = companyById.get(String(product.companyId));
    if (!company) continue;
    items.push({
      kind: 'product',
      targetType: 'product',
      targetId: String(product._id),
      title: text(product.name, 140),
      subtitle: `${text(company.name, 100)} · ${Number(product.priceMinor) || 0} ${text(product.currency, 3)}`,
      reason: product.isFeatured
        ? `Produit mis en avant chez ${text(company.name, 80)}.`
        : `Produit populaire chez ${text(company.name, 80)}.`,
      dataSources: ['products', 'company_catalog'],
      score: score(52 + (product.isFeatured ? 12 : 0) + Math.min(15, Number(product.likesCount) || 0)),
      confidence: 0.6,
      metadata: { companyId: String(company._id), priceMinor: Number(product.priceMinor) || 0, currency: text(product.currency, 3) },
    });
  }

  for (const event of events) {
    const company = companyById.get(String(event.companyId));
    if (!company) continue;
    items.push({
      kind: 'event',
      targetType: 'event',
      targetId: String(event._id),
      title: text(event.title, 140),
      subtitle: `${text(company.name, 100)} · ${new Date(event.startsAt).toLocaleDateString(language === 'en' ? 'en-US' : 'fr-FR')}`,
      reason: `Événement à venir chez ${text(company.name, 80)}.`,
      dataSources: ['events', 'company_catalog'],
      score: 60,
      confidence: 0.62,
      metadata: { companyId: String(company._id), startsAt: event.startsAt, venue: text(event.venue, 120) },
    });
  }

  for (const company of candidateCompanies) {
    const services = Array.isArray(company.services) ? company.services.slice(0, 2) : [];
    for (const service of services) {
      if (!service?.name) continue;
      items.push({
        kind: 'service',
        targetType: 'service',
        targetId: `${company._id}:${text(service.name, 30)}`,
        title: text(service.name, 140),
        subtitle: text(company.name, 100),
        reason: `Service proposé par ${text(company.name, 80)}, dans une catégorie proche de vos intérêts.`,
        dataSources: ['services', 'categories'],
        score: 50,
        confidence: 0.55,
        metadata: { companyId: String(company._id), price: service.price ?? null },
      });
    }
  }

  const thirtyDaysAgo = new Date(generatedAt.getTime() - 30 * 24 * 60 * 60 * 1000);
  for (const company of candidateCompanies) {
    if (new Date(company.createdAt) < thirtyDaysAgo) continue;
    items.push({
      kind: 'merchant',
      targetType: 'merchant',
      targetId: String(company._id),
      title: text(company.name, 140),
      subtitle: 'Nouveau commerce sur GoOn',
      reason: 'Nouveau commerce publié récemment. Découvrez son offre.',
      dataSources: ['new_businesses'],
      score: 48,
      confidence: 0.5,
      metadata: { companyId: String(company._id), logo: text(company.logo, 2048) },
    });
  }

  const categoryTotals = new Map();
  for (const signal of categorySignals) {
    const key = text(signal.categoryId, 60);
    if (!key) continue;
    categoryTotals.set(key, (categoryTotals.get(key) || 0) + (Number(signal.delta) || 0));
  }
  const topCategory = [...categoryTotals.entries()].sort((left, right) => right[1] - left[1])[0];
  if (topCategory && topCategory[1] > 0) {
    items.push({
      kind: 'trend',
      targetType: 'trend',
      targetId: topCategory[0],
      title: `Tendance : ${topCategory[0]}`,
      subtitle: 'Catégorie que vous consultez récemment',
      reason: 'Cette catégorie revient dans vos recherches et vos signaux d’intérêt.',
      dataSources: ['category_signals'],
      score: 45,
      confidence: 0.58,
      metadata: { categoryId: topCategory[0] },
    });
  }

  const ranked = rankRecommendationItems(items);
  const persisted = [];
  for (const item of ranked) {
    try {
      const row = await AIRecommendation.findOneAndUpdate(
        {
          userId,
          kind: item.kind,
          targetType: item.targetType,
          targetId: item.targetId,
        },
        {
          $set: {
            moduleKey: 'user_recommendations',
            title: item.title,
            subtitle: item.subtitle,
            reason: item.reason,
            dataSources: item.dataSources,
            score: item.score,
            confidence: item.confidence,
            metadata: item.metadata,
            computedAt: generatedAt,
            expiresAt,
          },
          $setOnInsert: { hiddenAt: null },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean();
      if (row && !row.hiddenAt) persisted.push(row);
    } catch {
      // A single failed upsert must not hide the other recommendations.
    }
  }

  return {
    generatedAt,
    expiresAt,
    items: persisted,
    sources: ['interests', 'categories', 'rewards', 'promotions', 'products', 'events', 'services', 'new_businesses'],
    privacy: 'Aucune donnée personnelle sensible, aucun message et aucun paiement ne sont utilisés.',
  };
}

async function hideRecommendation({ userId, recommendationId }) {
  if (!mongoose.Types.ObjectId.isValid(String(recommendationId))) {
    throw Object.assign(new Error('Recommandation invalide.'), { status: 400 });
  }
  const row = await AIRecommendation.findOneAndUpdate(
    { _id: recommendationId, userId },
    { $set: { hiddenAt: new Date() } },
    { new: true },
  ).lean();
  if (!row) throw Object.assign(new Error('Recommandation introuvable.'), { status: 404 });
  return row;
}

async function markRecommendation({ userId, recommendationId, action }) {
  if (!mongoose.Types.ObjectId.isValid(String(recommendationId))) {
    throw Object.assign(new Error('Recommandation invalide.'), { status: 400 });
  }
  const field = action === 'accept' ? 'acceptedAt' : 'clickedAt';
  const row = await AIRecommendation.findOneAndUpdate(
    { _id: recommendationId, userId },
    { $set: { [field]: new Date() } },
    { new: true },
  ).lean();
  if (!row) throw Object.assign(new Error('Recommandation introuvable.'), { status: 404 });
  return row;
}

module.exports = {
  PUBLIC_COMPANY_FILTER,
  buildUserRecommendations,
  hideRecommendation,
  markRecommendation,
  rankRecommendationItems,
};
