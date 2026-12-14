const mongoose = require('mongoose');
const Customer = require('../models/Customer');
const SalesOrder = require('../models/SalesOrder');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');

const MAX_ROWS = 3000;

const AUDIENCE_LABELS = {
  all: 'Tous les clients',
  new: 'Nouveaux clients',
  loyal: 'Clients fidèles',
  inactive: 'Clients inactifs',
  gold: 'Niveau Gold',
  platinum: 'Niveau Platinum',
  rewards: 'Utilisateurs Rewards',
};

const BASE_OPEN_RATES = {
  all: 36,
  new: 44,
  loyal: 58,
  inactive: 26,
  gold: 62,
  platinum: 66,
  rewards: 52,
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
}

function openRate(audience, { volume = 0, hasRating = false } = {}) {
  const base = BASE_OPEN_RATES[audience] || 35;
  const volumeBonus = Math.min(6, Math.log1p(Math.max(0, volume)) * 1.5);
  return Math.round(clamp(base + volumeBonus + (hasRating ? 2 : -2), 18, 78) * 10) / 10;
}

function suggestion({ key, title, audience, messageTitle, messageBody, reason, volume, hasRating }) {
  return {
    key,
    title,
    audience,
    audienceLabel: AUDIENCE_LABELS[audience] || audience,
    messageTitle: String(messageTitle).slice(0, 80),
    messageBody: String(messageBody).slice(0, 500),
    expectedOpenRate: openRate(audience, { volume, hasRating }),
    reason,
  };
}

function buildSuggestions(metrics) {
  const suggestions = [];
  if (metrics.newCustomers > 0) {
    suggestions.push(suggestion({
      key: 'welcome-new-customers',
      title: 'Souhaiter la bienvenue aux nouveaux clients',
      audience: 'new',
      messageTitle: 'Bienvenue chez nous',
      messageBody: 'Merci pour votre première visite. Découvrez nos nouveautés et notre programme de fidélité.',
      reason: `${metrics.newCustomers} nouveau(x) client(s) sur les 30 derniers jours.`,
      volume: metrics.newCustomers,
      hasRating: metrics.hasRating,
    }));
  }
  if (metrics.loyalCustomers > 0) {
    suggestions.push(suggestion({
      key: 'thank-loyal-customers',
      title: 'Remercier les clients fidèles',
      audience: 'loyal',
      messageTitle: 'Merci pour votre fidélité',
      messageBody: 'Vous revenez souvent : profitez d’une attention réservée à nos clients fidèles lors de votre prochaine visite.',
      reason: `${metrics.loyalCustomers} client(s) avec au moins deux commandes.`,
      volume: metrics.loyalCustomers,
      hasRating: metrics.hasRating,
    }));
  }
  if (metrics.inactiveCustomers > 0) {
    suggestions.push(suggestion({
      key: 'reactivate-inactive',
      title: 'Réactiver les clients inactifs',
      audience: 'inactive',
      messageTitle: 'Votre boutique vous attend',
      messageBody: 'Cela fait un moment. Revenez nous voir et découvrez ce qui a changé depuis votre dernière visite.',
      reason: `${metrics.inactiveCustomers} client(s) sans commande depuis 90 jours.`,
      volume: metrics.inactiveCustomers,
      hasRating: metrics.hasRating,
    }));
  }
  if (metrics.platinumMembers > 0 || metrics.goldMembers > 0) {
    const audience = metrics.platinumMembers > 0 ? 'platinum' : 'gold';
    suggestions.push(suggestion({
      key: 'vip-members',
      title: 'Offrir un avantage aux membres VIP',
      audience,
      messageTitle: 'Un avantage rien que pour vous',
      messageBody: 'Votre fidélité mérite mieux. Présentez votre compte lors de votre prochaine visite pour profiter de votre avantage.',
      reason: `${metrics.platinumMembers} membre(s) Platinum et ${metrics.goldMembers} membre(s) Gold.`,
      volume: metrics.platinumMembers + metrics.goldMembers,
      hasRating: metrics.hasRating,
    }));
  }
  if (metrics.activeOffers > 0) {
    suggestions.push(suggestion({
      key: 'promote-rewards',
      title: 'Mettre les récompenses en avant',
      audience: 'rewards',
      messageTitle: 'Vos points peuvent devenir un cadeau',
      messageBody: 'Utilisez vos points GoOn Rewards dans notre boutique. Une récompense vous attend.',
      reason: `${metrics.activeOffers} récompense(s) active(s) dans votre boutique.`,
      volume: metrics.rewardsMembers,
      hasRating: metrics.hasRating,
    }));
  }
  const fallbacks = [
    {
      key: 'weekly-highlight',
      title: 'Partager le temps fort de la semaine',
      audience: 'all',
      messageTitle: 'Le temps fort de la semaine',
      messageBody: 'Découvrez notre sélection de la semaine et réservez votre visite en quelques secondes.',
      reason: 'Campagne simple pour garder le contact avec tous vos clients.',
    },
    {
      key: 'catalogue-update',
      title: 'Annoncer une nouveauté du catalogue',
      audience: 'all',
      messageTitle: 'Une nouveauté vient d’arriver',
      messageBody: 'Notre catalogue vient d’être mis à jour. Venez découvrir les nouveaux produits et services disponibles.',
      reason: 'Met en avant le catalogue auprès de tous les clients.',
    },
    {
      key: 'invite-visit',
      title: 'Inviter à prendre rendez-vous',
      audience: 'all',
      messageTitle: 'Votre prochaine visite commence ici',
      messageBody: 'Réservez votre créneau en quelques secondes et retrouvez-nous à l’adresse habituelle.',
      reason: 'Rappelle la réservation à tous les clients.',
    },
  ];
  for (const fallback of fallbacks) {
    if (suggestions.length >= 3) break;
    if (suggestions.some((item) => item.key === fallback.key)) continue;
    suggestions.push(suggestion({
      ...fallback,
      volume: metrics.totalCustomers,
      hasRating: metrics.hasRating,
    }));
  }
  return suggestions.slice(0, 5);
}

function createCampaignSuggestionService({
  customers = Customer,
  salesOrders = SalesOrder,
  loyaltyAccounts = LoyaltyAccount,
  offers = GoOnRewardOffer,
  now = () => new Date(),
} = {}) {
  return {
    async getSuggestions({ companyId } = {}) {
      if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
        throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
      }
      const objectId = new mongoose.Types.ObjectId(String(companyId));
      const generatedAt = now();
      const thirtyDaysAgo = new Date(generatedAt.getTime() - 30 * 24 * 60 * 60 * 1000);
      const ninetyDaysAgo = new Date(generatedAt.getTime() - 90 * 24 * 60 * 60 * 1000);
      const [customerRows, orderRows, accountRows, offerRows] = await Promise.all([
        customers.find({ companyId: objectId }).select('_id createdAt').limit(MAX_ROWS).lean(),
        salesOrders.find({ companyId: objectId, status: { $ne: 'cancelled' } })
          .select('customerId paidMinor createdAt').limit(MAX_ROWS).lean(),
        loyaltyAccounts.find({ companyId: objectId }).select('userId pointsBalance').limit(2000).lean(),
        offers.find({ companyId: objectId, status: 'active' }).select('title expiresAt').limit(100).lean(),
      ]);

      const orderCounts = new Map();
      const lastOrderAt = new Map();
      const customerIdsWithOrders = new Set();
      for (const order of orderRows) {
        if (!order?.customerId) continue;
        const key = String(order.customerId);
        customerIdsWithOrders.add(key);
        orderCounts.set(key, (orderCounts.get(key) || 0) + 1);
        const value = new Date(order.createdAt).getTime();
        if (Number.isFinite(value)) lastOrderAt.set(key, Math.max(lastOrderAt.get(key) || 0, value));
      }
      const activeOffers = offerRows.filter((offer) => !offer.expiresAt || new Date(offer.expiresAt) > generatedAt).length;
      const metrics = {
        totalCustomers: customerRows.length,
        newCustomers: customerRows.filter((row) => new Date(row.createdAt) >= thirtyDaysAgo).length,
        loyalCustomers: [...orderCounts.values()].filter((count) => count >= 2).length,
        inactiveCustomers: customerRows.filter((row) => {
          const key = String(row._id);
          if (!customerIdsWithOrders.has(key)) return true;
          return (lastOrderAt.get(key) || 0) < ninetyDaysAgo.getTime();
        }).length,
        goldMembers: accountRows.filter((row) => Number(row.pointsBalance) >= 2000 && Number(row.pointsBalance) < 5000).length,
        platinumMembers: accountRows.filter((row) => Number(row.pointsBalance) >= 5000).length,
        rewardsMembers: accountRows.length,
        activeOffers,
        hasRating: false,
      };

      return {
        simulated: true,
        version: 1,
        source: 'campaign_suggestions_rules_v1',
        generatedAt,
        audienceLabels: AUDIENCE_LABELS,
        metrics,
        suggestions: buildSuggestions(metrics),
      };
    },
  };
}

module.exports = {
  AUDIENCE_LABELS,
  BASE_OPEN_RATES,
  buildSuggestions,
  campaignSuggestionService: createCampaignSuggestionService(),
  createCampaignSuggestionService,
  openRate,
};
