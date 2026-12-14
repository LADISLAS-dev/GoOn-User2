'use strict';

const mongoose = require('mongoose');
const SalesOrder = require('../../models/SalesOrder');
const Appointment = require('../../models/Appointment');
const Customer = require('../../models/Customer');
const GoOnRewardOffer = require('../../models/GoOnRewardOffer');
const GoOnRewardRedemption = require('../../models/GoOnRewardRedemption');

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 60;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
}

function round(value) {
  return Math.round(Number(value) || 0);
}

function percentChange(current, previous) {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function isPaid(row) {
  return row?.status !== 'cancelled'
    && (['paid', 'partially_paid'].includes(String(row?.paymentStatus || '')) || Number(row?.paidMinor) > 0);
}

function hourLabel(hour) {
  return `${String(hour).padStart(2, '0')}:00`;
}

function weekdayLabel(index) {
  return ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][index] || '';
}

function buildAssistantInsights({ metrics, bestHours, popularProducts, effectiveRewards, campaignTiming, confidence }) {
  const insights = [];
  if (metrics.revenueChangePercent !== null && Math.abs(metrics.revenueChangePercent) >= 5) {
    const down = metrics.revenueChangePercent < 0;
    insights.push({
      key: down ? 'sales-down' : 'sales-up',
      title: down ? `Vos ventes baissent de ${Math.abs(metrics.revenueChangePercent)} %` : `Vos ventes augmentent de ${metrics.revenueChangePercent} %`,
      body: down
        ? `Les commandes payées des 30 derniers jours sont inférieures à la période précédente. Vérifiez les produits les moins vendus et relancez les clients inactifs.`
        : `Les commandes payées des 30 derniers jours progressent. Identifiez ce qui a fonctionné et répétez-le.`,
      severity: down ? 'warning' : 'positive',
      metric: 'revenue_change',
      value: metrics.revenueChangePercent,
      confidence,
      dataSources: ['sales_orders'],
      explanation: `Comparaison des commandes payées sur 30 jours : ${metrics.revenueMinor} contre ${metrics.previousRevenueMinor} en unités mineures.`,
    });
  }
  if (bestHours.length) {
    insights.push({
      key: 'best-hours',
      title: 'Vos heures les plus rentables',
      body: bestHours.slice(0, 3).map((row) => `${hourLabel(row.hour)} (${row.orders} commande${row.orders > 1 ? 's' : ''})`).join(', '),
      severity: 'info',
      metric: 'best_hours',
      value: bestHours[0].hour,
      confidence,
      dataSources: ['sales_orders'],
      explanation: 'Regroupement des commandes payées par heure de création.',
    });
  }
  if (metrics.lostCustomers > 0) {
    insights.push({
      key: 'lost-customers',
      title: `${metrics.lostCustomers} client${metrics.lostCustomers > 1 ? 's' : ''} à réactiver`,
      body: 'Ces clients n’ont pas commandé depuis plus de 90 jours. Une campagne de réactivation peut les faire revenir.',
      severity: 'warning',
      metric: 'lost_customers',
      value: metrics.lostCustomers,
      confidence,
      dataSources: ['customers', 'sales_orders'],
      explanation: 'Clients sans commande payée depuis 90 jours, ou créés depuis plus de 90 jours sans commande.',
    });
  }
  if (metrics.loyalCustomers > 0) {
    insights.push({
      key: 'loyal-customers',
      title: `${metrics.loyalCustomers} client${metrics.loyalCustomers > 1 ? 's' : ''} fidèle${metrics.loyalCustomers > 1 ? 's' : ''}`,
      body: 'Ces clients ont commandé au moins deux fois. Remerciez-les avec une attention ou un avantage.',
      severity: 'positive',
      metric: 'loyal_customers',
      value: metrics.loyalCustomers,
      confidence,
      dataSources: ['customers', 'sales_orders'],
      explanation: 'Clients avec au moins deux commandes non annulées sur la période analysée.',
    });
  }
  if (popularProducts.length) {
    insights.push({
      key: 'popular-product',
      title: `Produit le plus vendu : ${popularProducts[0].name}`,
      body: `${popularProducts[0].quantity} unité${popularProducts[0].quantity > 1 ? 's' : ''} vendue${popularProducts[0].quantity > 1 ? 's' : ''}. Mettez-le en avant dans votre prochaine campagne.`,
      severity: 'info',
      metric: 'popular_product',
      value: popularProducts[0].quantity,
      confidence,
      dataSources: ['sales_orders'],
      explanation: 'Somme des quantités des lignes de commande payées.',
    });
  }
  if (effectiveRewards.length) {
    insights.push({
      key: 'effective-reward',
      title: `Récompense efficace : ${effectiveRewards[0].title}`,
      body: `${effectiveRewards[0].redeemed} utilisation${effectiveRewards[0].redeemed > 1 ? 's' : ''}. Ce format fonctionne auprès de vos clients.`,
      severity: 'positive',
      metric: 'reward_redemptions',
      value: effectiveRewards[0].redeemed,
      confidence: 0.7,
      dataSources: ['rewards', 'redemptions'],
      explanation: 'Classement des récompenses par nombre d’utilisations confirmées.',
    });
  }
  if (campaignTiming) {
    insights.push({
      key: 'campaign-timing',
      title: 'Moment conseillé pour une campagne',
      body: `${campaignTiming.weekdayLabel} vers ${hourLabel(campaignTiming.hour)}. C’est le créneau où vos clients commandent le plus.`,
      severity: 'info',
      metric: 'campaign_hour',
      value: campaignTiming.hour,
      confidence: campaignTiming.confidence,
      dataSources: ['sales_orders'],
      explanation: 'Créneau avec le plus de commandes payées sur les 60 derniers jours.',
    });
  }
  if (!insights.length) {
    insights.push({
      key: 'not-enough-data',
      title: 'Pas encore assez de données',
      body: 'Ajoutez des commandes ou des rendez-vous pour obtenir des explications plus précises.',
      severity: 'info',
      metric: 'data_points',
      value: metrics.paidOrders,
      confidence: 0.35,
      dataSources: ['sales_orders', 'appointments'],
      explanation: 'Le moteur ne conclut pas sans un minimum de données.',
    });
  }
  return insights.slice(0, 8);
}

async function buildMerchantAssistant({ companyId, language = 'fr' } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
    throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
  }
  const objectId = new mongoose.Types.ObjectId(String(companyId));
  const now = new Date();
  const since = new Date(now.getTime() - WINDOW_DAYS * DAY_MS);
  const currentStart = new Date(now.getTime() - 30 * DAY_MS);
  const previousStart = new Date(now.getTime() - 60 * DAY_MS);

  const [orders, appointments, customers, offers, redemptions] = await Promise.all([
    SalesOrder.find({ companyId: objectId, createdAt: { $gte: since }, status: { $ne: 'cancelled' } })
      .select('paidMinor paymentStatus status createdAt lines customerId')
      .limit(5000)
      .lean(),
    Appointment.find({ companyId: objectId, createdAt: { $gte: since } })
      .select('status paidMinor createdAt senderId')
      .limit(3000)
      .lean(),
    Customer.find({ companyId: objectId }).select('_id createdAt updatedAt').limit(5000).lean(),
    GoOnRewardOffer.find({ companyId: objectId }).select('title status quantityLimit redeemedQuantity reservedQuantity expiresAt').limit(200).lean(),
    GoOnRewardRedemption.find({ companyId: objectId, status: 'redeemed', confirmedAt: { $gte: since } })
      .select('offerId confirmedAt')
      .limit(5000)
      .lean(),
  ]);

  const paidOrders = orders.filter(isPaid);
  const revenueBetween = (start, end) => paidOrders
    .filter((row) => {
      const at = new Date(row.createdAt).getTime();
      return at >= start.getTime() && at < end.getTime();
    })
    .reduce((total, row) => total + (Number(row.paidMinor) || 0), 0);
  const revenueMinor = revenueBetween(currentStart, now);
  const previousRevenueMinor = revenueBetween(previousStart, currentStart);
  const revenueChangePercent = percentChange(revenueMinor, previousRevenueMinor);

  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0, revenueMinor: 0 }));
  const weekdays = Array.from({ length: 7 }, (_, index) => ({ index, orders: 0, revenueMinor: 0 }));
  for (const order of paidOrders) {
    const date = new Date(order.createdAt);
    if (Number.isNaN(date.getTime())) continue;
    hours[date.getHours()].orders += 1;
    hours[date.getHours()].revenueMinor += Number(order.paidMinor) || 0;
    weekdays[date.getDay()].orders += 1;
    weekdays[date.getDay()].revenueMinor += Number(order.paidMinor) || 0;
  }
  const bestHours = hours.filter((row) => row.orders > 0).sort((a, b) => b.revenueMinor - a.revenueMinor || b.orders - a.orders).slice(0, 5);
  const bestWeekday = weekdays.filter((row) => row.orders > 0).sort((a, b) => b.orders - a.orders || b.revenueMinor - a.revenueMinor)[0] || null;
  const bestHour = bestHours[0] || null;
  const campaignTiming = bestWeekday && bestHour ? {
    weekday: bestWeekday.index,
    weekdayLabel: weekdayLabel(bestWeekday.index),
    hour: bestHour.hour,
    confidence: clamp(0.4 + Math.min(0.4, bestWeekday.orders / 40), 0.4, 0.85),
  } : null;

  const orderCountByCustomer = new Map();
  const lastOrderByCustomer = new Map();
  for (const order of orders) {
    if (!order.customerId) continue;
    const key = String(order.customerId);
    orderCountByCustomer.set(key, (orderCountByCustomer.get(key) || 0) + 1);
    const at = new Date(order.createdAt).getTime();
    if (Number.isFinite(at)) lastOrderByCustomer.set(key, Math.max(lastOrderByCustomer.get(key) || 0, at));
  }
  const ninetyDaysAgo = now.getTime() - 90 * DAY_MS;
  let loyalCustomers = 0;
  let lostCustomers = 0;
  for (const customer of customers) {
    const key = String(customer._id);
    const count = orderCountByCustomer.get(key) || 0;
    if (count >= 2) loyalCustomers += 1;
    const last = lastOrderByCustomer.get(key) || 0;
    const created = new Date(customer.createdAt).getTime();
    if ((last && last < ninetyDaysAgo) || (!last && Number.isFinite(created) && created < ninetyDaysAgo)) lostCustomers += 1;
  }

  const productMap = new Map();
  for (const order of paidOrders) {
    for (const line of Array.isArray(order.lines) ? order.lines : []) {
      const name = String(line.productName || '').trim().slice(0, 120);
      if (!name) continue;
      const current = productMap.get(name) || { name, quantity: 0, revenueMinor: 0 };
      current.quantity += Number(line.quantity) || 0;
      current.revenueMinor += Number(line.lineTotalMinor) || 0;
      productMap.set(name, current);
    }
  }
  const popularProducts = [...productMap.values()].sort((a, b) => b.quantity - a.quantity || b.revenueMinor - a.revenueMinor).slice(0, 5);

  const redemptionCountByOffer = new Map();
  for (const redemption of redemptions) {
    const key = String(redemption.offerId);
    redemptionCountByOffer.set(key, (redemptionCountByOffer.get(key) || 0) + 1);
  }
  const effectiveRewards = offers
    .map((offer) => {
      const redeemed = redemptionCountByOffer.get(String(offer._id)) || Number(offer.redeemedQuantity) || 0;
      const capacity = Number(offer.quantityLimit) || Math.max(1, redeemed + (Number(offer.reservedQuantity) || 0));
      return {
        offerId: String(offer._id),
        title: String(offer.title || '').slice(0, 120),
        redeemed,
        effectiveness: Math.round((redeemed / capacity) * 1000) / 10,
      };
    })
    .filter((offer) => offer.redeemed > 0)
    .sort((a, b) => b.redeemed - a.redeemed || b.effectiveness - a.effectiveness)
    .slice(0, 5);

  const paidAppointments = appointments.filter((row) => ['accepted', 'completed'].includes(String(row.status || '').toLowerCase()));
  const metrics = {
    revenueMinor,
    previousRevenueMinor,
    revenueChangePercent,
    paidOrders: paidOrders.length,
    orders: orders.length,
    appointments: appointments.length,
    paidAppointments: paidAppointments.length,
    customers: customers.length,
    loyalCustomers,
    lostCustomers,
    averageBasketMinor: paidOrders.length ? Math.round(revenueMinor / paidOrders.length) : 0,
    activeRewards: offers.filter((offer) => offer.status === 'active' && (!offer.expiresAt || new Date(offer.expiresAt) > now)).length,
  };
  const confidence = clamp(0.35 + Math.min(0.5, paidOrders.length / 80), 0.35, 0.9);
  const insights = buildAssistantInsights({ metrics, bestHours, popularProducts, effectiveRewards, campaignTiming, confidence });

  return {
    version: 1,
    generatedAt: now,
    period: { days: WINDOW_DAYS, start: since, end: now },
    metrics,
    bestHours,
    bestWeekday: bestWeekday ? { ...bestWeekday, label: weekdayLabel(bestWeekday.index) } : null,
    campaignTiming,
    loyalCustomers,
    lostCustomers,
    popularProducts,
    effectiveRewards,
    insights,
    confidence,
    dataSources: ['sales_orders', 'appointments', 'customers', 'rewards', 'redemptions'],
    privacy: 'Agrégats uniquement. Aucun nom, e-mail, message ou donnée de paiement client n’est exposé.',
  };
}

module.exports = { buildAssistantInsights, buildMerchantAssistant, percentChange };
