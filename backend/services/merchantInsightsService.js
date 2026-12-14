const mongoose = require('mongoose');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const Customer = require('../models/Customer');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');

const WINDOW_DAYS = 90;
const MAX_ROWS = 5000;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
}

function percentage(numerator, denominator) {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function sum(values) {
  return values.reduce((total, value) => total + (Number(value) || 0), 0);
}

function companyObjectId(companyId) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
    throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
  }
  return new mongoose.Types.ObjectId(String(companyId));
}

function resolveWindow(now, days = WINDOW_DAYS) {
  const end = new Date(now);
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  return { days, start, end };
}

function isPaidOrder(row) {
  return row?.status !== 'cancelled'
    && (row?.paymentStatus === 'paid' || row?.paymentStatus === 'partially_paid' || Number(row?.paidMinor) > 0);
}

function isPaidAppointment(row) {
  return ['accepted', 'completed'].includes(String(row?.status || '').toLowerCase())
    && (row?.paymentStatus === 'paid' || Number(row?.paidMinor) > 0);
}

function isRepeatBuyer(orderRows, appointmentRows) {
  const counts = new Map();
  for (const row of orderRows) {
    if (!row?.customerId) continue;
    const key = String(row.customerId);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  for (const row of appointmentRows) {
    if (!row?.senderId) continue;
    const key = String(row.senderId);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let repeat = 0;
  for (const count of counts.values()) if (count >= 2) repeat += 1;
  return { distinct: counts.size, repeat };
}

function computeHealthScore(metrics) {
  const activity = clamp(metrics.orders * 2 + metrics.appointments * 2, 0, 30);
  const conversion = clamp(metrics.conversionRate, 0, 100) * 0.2;
  const retention = clamp(metrics.returnRate, 0, 100) * 0.2;
  const reviews = metrics.averageRating == null ? 0 : (clamp(metrics.averageRating, 0, 5) / 5) * 15;
  const rewards = metrics.activeOffers > 0 ? 15 : metrics.rewardsUsed > 0 ? 8 : 0;
  return Math.round(clamp(activity + conversion + retention + reviews + rewards, 0, 100));
}

function buildInsights(metrics) {
  const insights = [];
  if (metrics.pendingAppointments > 0) {
    insights.push({
      key: 'pending-appointments',
      title: `${metrics.pendingAppointments} rendez-vous en attente`,
      body: 'Réponds aux demandes en attente pour ne pas perdre de réservations.',
      severity: 'warning',
      action: 'open_appointments',
      metric: metrics.pendingAppointments,
    });
  }
  if (metrics.orders > 0 && metrics.conversionRate < 60) {
    insights.push({
      key: 'low-conversion',
      title: 'Des commandes restent sans paiement',
      body: `Seules ${metrics.conversionRate.toFixed(1).replace('.', ',')} % des commandes sont payées. Relance les paniers en attente.`,
      severity: 'warning',
      action: 'open_orders',
      metric: metrics.conversionRate,
    });
  }
  if (metrics.repeatCustomers === 0 && metrics.orders + metrics.appointments >= 3) {
    insights.push({
      key: 'no-repeat-customers',
      title: 'Aucun client revenu pour l’instant',
      body: 'Lance une campagne de fidélisation après la première visite.',
      severity: 'warning',
      action: 'open_campaigns',
      metric: 0,
    });
  }
  if (metrics.averageRating != null && metrics.averageRating < 4) {
    insights.push({
      key: 'rating-to-improve',
      title: 'Note moyenne à améliorer',
      body: `La note moyenne est de ${metrics.averageRating.toFixed(1).replace('.', ',')} sur 5. Réponds aux avis pour montrer ton écoute.`,
      severity: 'warning',
      action: 'open_reviews',
      metric: metrics.averageRating,
    });
  }
  if (metrics.averageRating != null && metrics.averageRating >= 4.5 && metrics.reviews >= 3) {
    insights.push({
      key: 'strong-rating',
      title: 'Tes clients sont très satisfaits',
      body: `Note moyenne de ${metrics.averageRating.toFixed(1).replace('.', ',')} sur 5. Mets cet avis en avant dans ta prochaine campagne.`,
      severity: 'positive',
      action: 'open_campaigns',
      metric: metrics.averageRating,
    });
  }
  if (metrics.activeOffers === 0) {
    insights.push({
      key: 'no-active-rewards',
      title: 'Aucune récompense active',
      body: 'Publie une récompense simple pour faire revenir les clients GoOn Rewards.',
      severity: 'info',
      action: 'open_rewards',
      metric: 0,
    });
  }
  if (metrics.newCustomers === 0) {
    insights.push({
      key: 'acquire-customers',
      title: 'Acquiers tes premiers clients',
      body: 'Ajoute tes services et produits au catalogue pour être visible dans GoOn.',
      severity: 'info',
      action: 'open_customers',
      metric: 0,
    });
  }
  if (!insights.length) {
    insights.push({
      key: 'steady-activity',
      title: 'Ton activité est stable',
      body: `${metrics.orders} commandes et ${metrics.appointments} rendez-vous sur 90 jours. Continue sur ce rythme.`,
      severity: 'positive',
      action: 'open_analytics',
      metric: metrics.healthScore,
    });
  }
  const rank = { warning: 0, info: 1, positive: 2 };
  return insights.sort((left, right) => rank[left.severity] - rank[right.severity] || left.key.localeCompare(right.key)).slice(0, 5);
}

function createMerchantInsightsService({
  salesOrders = SalesOrder,
  appointments = Appointment,
  customers = Customer,
  loyaltyAccounts = LoyaltyAccount,
  offers = GoOnRewardOffer,
  appreciations = AppointmentAppreciation,
  now = () => new Date(),
} = {}) {
  return {
    async getInsights({ companyId }) {
      const objectId = companyObjectId(companyId);
      const generatedAt = now();
      const window = resolveWindow(generatedAt);
      const match = { companyId: objectId, createdAt: { $gte: window.start, $lte: window.end } };
      const [orderRows, appointmentRows, customerRows, accountRows, offerRows, reviewRows] = await Promise.all([
        salesOrders.find(match).select('status paymentStatus paidMinor totalMinor customerId createdAt').limit(MAX_ROWS).lean(),
        appointments.find(match).select('status paymentStatus paidMinor totalMinor senderId createdAt').limit(MAX_ROWS).lean(),
        customers.find({ companyId: objectId }).select('_id status createdAt updatedAt').limit(MAX_ROWS).lean(),
        loyaltyAccounts.find({ companyId: objectId }).select('userId pointsBalance lifetimeEarnedPoints').limit(2000).lean(),
        offers.find({ companyId: objectId }).select('title status quantityLimit redeemedQuantity reservedQuantity expiresAt').limit(200).lean(),
        appreciations.find({ companyId: objectId, createdAt: { $gte: window.start } }).select('rating createdAt').limit(1000).lean(),
      ]);

      const paidOrders = orderRows.filter(isPaidOrder);
      const paidAppointments = appointmentRows.filter(isPaidAppointment);
      const revenueMinor = sum(paidOrders.map((row) => row.paidMinor)) + sum(paidAppointments.map((row) => row.paidMinor));
      const activeOffers = offerRows.filter((offer) => offer.status === 'active'
        && (!offer.expiresAt || new Date(offer.expiresAt) > generatedAt)).length;
      const rewardsUsed = sum(offerRows.map((offer) => Number(offer.redeemedQuantity) || 0));
      const ratings = reviewRows.map((row) => Number(row.rating)).filter((rating) => Number.isFinite(rating) && rating >= 1 && rating <= 5);
      const averageRating = ratings.length ? Math.round((sum(ratings) / ratings.length) * 10) / 10 : null;
      const repeat = isRepeatBuyer(orderRows, appointmentRows);

      const metrics = {
        revenueMinor,
        orders: orderRows.length,
        paidOrders: paidOrders.length,
        appointments: appointmentRows.length,
        pendingAppointments: appointmentRows.filter((row) => row.status === 'pending').length,
        newCustomers: customerRows.filter((row) => new Date(row.createdAt) >= window.start).length,
        totalCustomers: customerRows.length,
        repeatCustomers: repeat.repeat,
        returnRate: percentage(repeat.repeat, repeat.distinct),
        conversionRate: percentage(paidOrders.length, orderRows.length),
        cancellationRate: percentage(orderRows.filter((row) => row.status === 'cancelled').length, orderRows.length),
        averageBasketMinor: paidOrders.length ? Math.round(sum(paidOrders.map((row) => row.paidMinor)) / paidOrders.length) : 0,
        rewardsUsed,
        activeOffers,
        loyaltyMembers: accountRows.length,
        reviews: ratings.length,
        averageRating,
        healthScore: 0,
      };
      metrics.healthScore = computeHealthScore(metrics);

      return {
        simulated: true,
        version: 1,
        source: 'merchant_insights_rules_v1',
        generatedAt,
        period: { days: window.days, start: window.start, end: window.end },
        healthScore: metrics.healthScore,
        metrics,
        insights: buildInsights(metrics),
      };
    },
  };
}

module.exports = {
  WINDOW_DAYS,
  buildInsights,
  computeHealthScore,
  createMerchantInsightsService,
  merchantInsightsService: createMerchantInsightsService(),
};
