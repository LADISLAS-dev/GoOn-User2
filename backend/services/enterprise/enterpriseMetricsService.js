'use strict';

const User = require('../../models/User');
const Company = require('../../models/company');
const Customer = require('../../models/Customer');
const Product = require('../../models/Product');
const SalesOrder = require('../../models/SalesOrder');
const Appointment = require('../../models/Appointment');
const CompanySubscription = require('../../models/CompanySubscription');
const AccountSubscription = require('../../models/AccountSubscription');
const MarketingAutomation = require('../../models/MarketingAutomation');
const GoOnRewardOffer = require('../../models/GoOnRewardOffer');
const GoOnRewardRedemption = require('../../models/GoOnRewardRedemption');
const UserGamification = require('../../models/UserGamification');
const AIHistory = require('../../models/AIHistory');
const Notification = require('../../models/Notification');
const EnterpriseSnapshot = require('../../models/EnterpriseSnapshot');
const { forecastRevenue } = require('../salesPredictionService');

const DAY_MS = 24 * 60 * 60 * 1000;
const ALLOWED_DAYS = [7, 30, 90, 365];
const SNAPSHOT_TTL_MS = 6 * 60 * 60 * 1000;
const PLAN_MONTHLY_MINOR = { starter: 999, growth: 1999, business: 3999 };
const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function round(value) {
  return Math.round((Number(value) || 0) * 10) / 10;
}

function percentChange(current, previous) {
  if (!previous) return null;
  return round(((current - previous) / previous) * 100);
}

function dayStart(value) {
  const date = new Date(value);
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

function dayKey(value) {
  return new Date(value).toISOString().slice(0, 10);
}

function buildDaySequence(start, days) {
  const base = dayStart(start);
  return Array.from({ length: days }, (_, index) => new Date(base.getTime() + index * DAY_MS).toISOString().slice(0, 10));
}

function fillDailySeries(rows = [], start, days) {
  const byDay = new Map((rows || []).map((row) => [String(row._id), row]));
  return buildDaySequence(start, days).map((day) => ({
    day,
    revenueMinor: Number(byDay.get(day)?.revenueMinor || 0),
    orders: Number(byDay.get(day)?.orders || 0),
    customers: Number(byDay.get(day)?.customers || 0),
    merchants: Number(byDay.get(day)?.merchants || 0),
  }));
}

function estimateMrr(companySubscriptions = [], accountSubscriptions = []) {
  let mrrMinor = 0;
  let active = 0;
  for (const row of [...companySubscriptions, ...accountSubscriptions]) {
    if (!['active', 'trialing', 'past_due'].includes(String(row.status))) continue;
    const monthly = PLAN_MONTHLY_MINOR[row.plan];
    if (!monthly) continue;
    mrrMinor += row.billingCycle === 'yearly' ? Math.round((monthly * 10) / 12) : monthly;
    active += 1;
  }
  return { mrrMinor: Math.round(mrrMinor), arrMinor: Math.round(mrrMinor * 12), activeSubscriptions: active };
}

function computeFunnel({ users = 0, customers = 0, orders = 0, paidOrders = 0 } = {}) {
  const steps = [
    { key: 'users', label: 'Comptes', value: Number(users) || 0 },
    { key: 'customers', label: 'Clients identifiés', value: Number(customers) || 0 },
    { key: 'orders', label: 'Commandes', value: Number(orders) || 0 },
    { key: 'paid', label: 'Commandes payées', value: Number(paidOrders) || 0 },
  ];
  return steps.map((step, index) => ({
    ...step,
    conversionFromPrevious: index === 0 ? 100 : (steps[index - 1].value ? round((step.value / steps[index - 1].value) * 100) : 0),
    conversionFromStart: steps[0].value ? round((step.value / steps[0].value) * 100) : 0,
  }));
}

function unavailableRoi(reason) {
  return { value: null, available: false, reason };
}

function buildExecutiveKpis({ revenueMinor, previousRevenueMinor, orders, paidOrders, buyers, repeatBuyers, users, mau, dau, totalCustomers, newCustomers, previousCustomers, companies, newCompanies, previousCompanies, inactiveUsers, mrr, campaigns, redemptions, aiRecommendations }) {
  const averageBasketMinor = paidOrders ? Math.round(revenueMinor / paidOrders) : 0;
  return {
    revenueMinor,
    revenueGrowthPercent: percentChange(revenueMinor, previousRevenueMinor),
    mrrMinor: mrr.mrrMinor,
    arrMinor: mrr.arrMinor,
    activeSubscriptions: mrr.activeSubscriptions,
    orders,
    paidOrders,
    averageBasketMinor,
    customers: totalCustomers,
    newCustomers,
    customerGrowthPercent: percentChange(newCustomers, previousCustomers),
    dau,
    mau,
    merchants: companies,
    newMerchants: newCompanies,
    merchantGrowthPercent: percentChange(newCompanies, previousCompanies),
    retentionRate: buyers ? round((repeatBuyers / buyers) * 100) : 0,
    repeatPurchaseRate: buyers ? round((repeatBuyers / buyers) * 100) : 0,
    churnRate: users ? round((inactiveUsers / users) * 100) : 0,
    lifetimeValueMinor: buyers ? Math.round(revenueMinor / buyers) : 0,
    campaignReach: campaigns.reduce((sum, row) => sum + Number(row.stats?.sent || 0), 0),
    rewardRedemptions: redemptions,
    aiRecommendations,
  };
}

function buildHealthInput(kpis) {
  return {
    growth: Math.max(0, Math.min(100, 50 + (Number(kpis.revenueGrowthPercent) || 0))),
    retention: Number(kpis.retentionRate) || 0,
    monetization: kpis.activeSubscriptions > 0 ? Math.min(100, kpis.activeSubscriptions * 2) : 0,
    engagement: kpis.mau ? Math.min(100, ((kpis.dau / kpis.mau) * 100)) : 0,
    acquisition: Math.max(0, Math.min(100, 50 + (Number(kpis.customerGrowthPercent) || 0))),
  };
}

function validateDays(value) {
  const days = Number(value);
  if (!ALLOWED_DAYS.includes(days)) throw invalid('Fenêtre invalide. Utilisez 7, 30, 90 ou 365 jours.');
  return days;
}

async function computeExecutiveOverview({ days = 30, now = new Date() } = {}) {
  const periodDays = validateDays(days);
  const currentStart = dayStart(new Date(now.getTime() - (periodDays - 1) * DAY_MS));
  const previousStart = new Date(currentStart.getTime() - periodDays * DAY_MS);
  const dayBucket = { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } };
  const paidMatch = {
    createdAt: { $gte: currentStart, $lte: now },
    status: { $ne: 'cancelled' },
    $or: [{ paymentStatus: { $in: ['paid', 'partially_paid'] } }, { paidMinor: { $gt: 0 } }],
  };

  const [
    usersTotal, dau, mau, inactiveUsers, customersTotal, newCustomers, previousCustomers,
    companiesTotal, newCompanies, previousCompanies,
    orderFacet, dailyOrders, topCompanyRows, categoryRows, heatRows,
    companySubs, accountSubs, campaigns, offers, redemptions, gamificationRows,
    aiRows, notificationsTotal, cityRows, appointmentFacet,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ lastActiveAt: { $gte: new Date(now.getTime() - DAY_MS) } }),
    User.countDocuments({ lastActiveAt: { $gte: new Date(now.getTime() - 30 * DAY_MS) } }),
    User.countDocuments({
      createdAt: { $lt: new Date(now.getTime() - 60 * DAY_MS) },
      $or: [{ lastActiveAt: null }, { lastActiveAt: { $lt: new Date(now.getTime() - 60 * DAY_MS) } }],
    }),
    Customer.countDocuments({}),
    Customer.countDocuments({ createdAt: { $gte: currentStart, $lte: now } }),
    Customer.countDocuments({ createdAt: { $gte: previousStart, $lt: currentStart } }),
    Company.countDocuments({}),
    Company.countDocuments({ createdAt: { $gte: currentStart, $lte: now } }),
    Company.countDocuments({ createdAt: { $gte: previousStart, $lt: currentStart } }),
    SalesOrder.aggregate([
      { $match: { createdAt: { $gte: previousStart, $lte: now }, status: { $ne: 'cancelled' } } },
      {
        $facet: {
          current: [
            { $match: { createdAt: { $gte: currentStart } } },
            {
              $group: {
                _id: null,
                revenueMinor: { $sum: { $ifNull: ['$paidMinor', 0] } },
                orders: { $sum: 1 },
                paidOrders: {
                  $sum: {
                    $cond: [
                      { $or: [{ $in: ['$paymentStatus', ['paid', 'partially_paid']] }, { $gt: ['$paidMinor', 0] }] },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ],
          previous: [
            { $match: { createdAt: { $lt: currentStart } } },
            { $group: { _id: null, revenueMinor: { $sum: { $ifNull: ['$paidMinor', 0] } }, orders: { $sum: 1 } } },
          ],
          buyers: [
            { $match: paidMatch },
            { $match: { customerId: { $ne: null } } },
            { $group: { _id: '$customerId', count: { $sum: 1 } } },
            { $group: { _id: null, buyers: { $sum: 1 }, repeatBuyers: { $sum: { $cond: [{ $gte: ['$count', 2] }, 1, 0] } } } },
          ],
        },
      },
    ]),
    SalesOrder.aggregate([
      { $match: { ...paidMatch, createdAt: { $gte: currentStart, $lte: now } } },
      { $group: { _id: dayBucket, revenueMinor: { $sum: '$paidMinor' }, orders: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    SalesOrder.aggregate([
      { $match: paidMatch },
      { $group: { _id: '$companyId', revenueMinor: { $sum: '$paidMinor' }, orders: { $sum: 1 } } },
      { $sort: { revenueMinor: -1, orders: -1 } },
      { $limit: 8 },
    ]),
    SalesOrder.aggregate([
      { $match: paidMatch },
      { $unwind: '$lines' },
      { $lookup: { from: Product.collection.name, localField: 'lines.productId', foreignField: '_id', as: 'product' } },
      { $group: { _id: { $ifNull: [{ $first: '$product.category' }, 'Autres'] }, quantity: { $sum: '$lines.quantity' }, revenueMinor: { $sum: '$lines.lineTotalMinor' } } },
      { $sort: { revenueMinor: -1 } },
      { $limit: 8 },
    ]),
    SalesOrder.aggregate([
      { $match: paidMatch },
      { $group: { _id: { weekday: { $dayOfWeek: '$createdAt' }, hour: { $hour: '$createdAt' } }, orders: { $sum: 1 }, revenueMinor: { $sum: '$paidMinor' } } },
    ]),
    CompanySubscription.find({ status: { $in: ['active', 'trialing', 'past_due'] } }).select('plan billingCycle status').limit(20000).lean(),
    AccountSubscription.find({ status: { $in: ['active', 'trialing', 'past_due'] } }).select('plan billingCycle status').limit(20000).lean(),
    MarketingAutomation.find({ status: 'sent' }).select('name channel stats lastSentAt').sort({ lastSentAt: -1 }).limit(50).lean(),
    GoOnRewardOffer.find({ status: 'active' }).select('title pointsCost redeemedQuantity reservedQuantity quantityLimit companyId').sort({ redeemedQuantity: -1 }).limit(50).lean(),
    GoOnRewardRedemption.countDocuments({ status: 'redeemed', confirmedAt: { $gte: currentStart, $lte: now } }),
    UserGamification.aggregate([
      { $facet: {
        badges: [{ $unwind: '$badges' }, { $group: { _id: '$badges.key', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 8 }],
        missions: [{ $unwind: '$claimedMissions' }, { $group: { _id: '$claimedMissions.key', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 8 }],
      } },
    ]),
    AIHistory.find({}).select('moduleKey action outputSummary createdAt').sort({ createdAt: -1 }).limit(50).lean(),
    Notification.countDocuments({ createdAt: { $gte: currentStart, $lte: now } }),
    Company.aggregate([
      { $match: { city: { $nin: [null, ''] } } },
      { $group: { _id: '$city', merchants: { $sum: 1 } } },
      { $sort: { merchants: -1 } },
      { $limit: 8 },
    ]),
    Appointment.aggregate([
      { $match: { createdAt: { $gte: currentStart, $lte: now }, status: { $nin: ['rejected', 'cancelled'] } } },
      { $group: { _id: null, count: { $sum: 1 }, paidMinor: { $sum: { $ifNull: ['$paidMinor', 0] } } } },
    ]),
  ]);

  const currentOrders = orderFacet?.[0]?.current?.[0] || {};
  const previousOrders = orderFacet?.[0]?.previous?.[0] || {};
  const buyerRows = orderFacet?.[0]?.buyers?.[0] || {};
  const appointments = appointmentFacet?.[0] || {};
  const revenueMinor = Number(currentOrders.revenueMinor || 0) + Number(appointments.paidMinor || 0);
  const previousRevenueMinor = Number(previousOrders.revenueMinor || 0);
  const mrr = estimateMrr(companySubs, accountSubs);
  const kpis = buildExecutiveKpis({
    revenueMinor,
    previousRevenueMinor,
    orders: Number(currentOrders.orders || 0),
    paidOrders: Number(currentOrders.paidOrders || 0),
    buyers: Number(buyerRows.buyers || 0),
    repeatBuyers: Number(buyerRows.repeatBuyers || 0),
    users: usersTotal,
    mau,
    dau,
    totalCustomers: customersTotal,
    newCustomers,
    previousCustomers,
    companies: companiesTotal,
    newCompanies,
    previousCompanies,
    inactiveUsers,
    mrr,
    campaigns,
    redemptions,
    aiRecommendations: aiRows.length,
  });

  const topCompanyIds = topCompanyRows.map((row) => row._id);
  const topCompanies = topCompanyIds.length
    ? await Company.find({ _id: { $in: topCompanyIds } }).select('name city').lean()
    : [];
  const companyMap = new Map(topCompanies.map((row) => [String(row._id), row]));
  const heat = new Map((heatRows || []).map((row) => [`${row._id.weekday}:${row._id.hour}`, row]));
  const gamification = gamificationRows?.[0] || {};
  const daily = fillDailySeries(dailyOrders, currentStart, periodDays);
  const forecast = forecastRevenue({
    history: daily.map((row) => ({ day: row.day, revenueMinor: row.revenueMinor })),
    days: 30,
    startDate: new Date(now.getTime() + DAY_MS),
  });

  return {
    version: 1,
    generatedAt: now,
    period: { days: periodDays, start: currentStart, end: now, previousStart },
    kpis,
    series: {
      daily,
      appointments: Number(appointments.count || 0),
      notifications: notificationsTotal,
    },
    funnel: computeFunnel({
      users: usersTotal,
      customers: customersTotal,
      orders: Number(currentOrders.orders || 0),
      paidOrders: Number(currentOrders.paidOrders || 0),
    }),
    heatmap: {
      weekdays: WEEKDAYS,
      hours: Array.from({ length: 24 }, (_, hour) => hour),
      cells: WEEKDAYS.flatMap((label, weekdayIndex) => Array.from({ length: 24 }, (_, hour) => ({
        weekday: label,
        weekdayIndex,
        hour,
        orders: Number(heat.get(`${weekdayIndex + 1}:${hour}`)?.orders || 0),
        revenueMinor: Number(heat.get(`${weekdayIndex + 1}:${hour}`)?.revenueMinor || 0),
      }))),
    },
    forecasts: {
      revenue: {
        points: forecast.forecast.map((row) => ({ day: row.day, value: row.predictedRevenueMinor, low: row.lowMinor, high: row.highMinor })),
        confidence: forecast.confidence,
        trend: forecast.trend,
        method: 'moving_average_weekday',
      },
      accuracy: { value: null, available: false, reason: 'Aucun historique de prévision archivé pour comparer au réel.' },
    },
    roi: {
      rewards: unavailableRoi('Le coût réel des récompenses et le revenu attribué ne sont pas enregistrés ensemble.'),
      gamification: unavailableRoi('Les points et badges ne sont pas reliés à un revenu attribuable.'),
      campaigns: unavailableRoi('Les campagnes stockent les envois, pas le revenu attribué.'),
      ai: unavailableRoi('Les recommandations IA ne sont pas reliées à un revenu attribuable.'),
    },
    geo: {
      topCities: cityRows.map((row) => ({ city: row._id, merchants: Number(row.merchants) || 0 })),
    },
    top: {
      categories: categoryRows.map((row) => ({ label: row._id, quantity: Number(row.quantity) || 0, revenueMinor: Number(row.revenueMinor) || 0 })),
      businesses: topCompanyRows.map((row) => ({
        companyId: row._id,
        name: companyMap.get(String(row._id))?.name || 'Commerce',
        city: companyMap.get(String(row._id))?.city || '',
        revenueMinor: Number(row.revenueMinor) || 0,
        orders: Number(row.orders) || 0,
      })),
      cities: cityRows.map((row) => ({ city: row._id, merchants: Number(row.merchants) || 0 })),
      campaigns: campaigns.map((row) => ({ name: row.name, channel: row.channel, sent: Number(row.stats?.sent || 0), failed: Number(row.stats?.failed || 0), at: row.lastSentAt })),
      rewards: offers.map((row) => ({ title: row.title, pointsCost: row.pointsCost, redeemed: Number(row.redeemedQuantity || 0), capacity: row.quantityLimit || null })),
      missions: (gamification.missions || []).map((row) => ({ key: row._id, count: Number(row.count) || 0 })),
      badges: (gamification.badges || []).map((row) => ({ key: row._id, count: Number(row.count) || 0 })),
      aiSuggestions: aiRows.slice(0, 10).map((row) => ({ moduleKey: row.moduleKey, action: row.action, summary: row.outputSummary, at: row.createdAt })),
    },
    healthInput: buildHealthInput(kpis),
    dataSources: ['users', 'companies', 'customers', 'sales_orders', 'appointments', 'subscriptions', 'campaigns', 'rewards', 'gamification', 'ai_history', 'notifications'],
    notes: [
      'Les revenus regroupent les commandes payées et les rendez-vous encaissés.',
      'MRR et ARR utilisent les tarifs mensuels des offres GoOn.',
      'Les ROI non attribuables sont marqués indisponibles au lieu d’être estimés.',
    ],
  };
}

function createEnterpriseMetricsService({ snapshots = EnterpriseSnapshot, compute = computeExecutiveOverview, now = () => new Date() } = {}) {
  return {
    async getExecutiveOverview({ days = 30, force = false } = {}) {
      const periodDays = validateDays(days);
      if (!force) {
        const cached = await snapshots.findOne({
          scope: 'admin', subjectKey: 'platform', kind: 'executive', periodDays,
          expiresAt: { $gt: now() },
        }).lean();
        if (cached?.data) return { ...cached.data, cached: true };
      }
      const data = await compute({ days: periodDays, now: now() });
      const expiresAt = new Date(now().getTime() + SNAPSHOT_TTL_MS);
      await snapshots.findOneAndUpdate(
        { scope: 'admin', subjectKey: 'platform', kind: 'executive', periodDays },
        { $set: { data, generatedAt: data.generatedAt, expiresAt } },
        { upsert: true, new: true },
      );
      return { ...data, cached: false };
    },
  };
}

const enterpriseMetricsService = createEnterpriseMetricsService();

module.exports = {
  ALLOWED_DAYS,
  PLAN_MONTHLY_MINOR,
  buildDaySequence,
  buildExecutiveKpis,
  buildHealthInput,
  computeFunnel,
  computeExecutiveOverview,
  createEnterpriseMetricsService,
  enterpriseMetricsService,
  estimateMrr,
  fillDailySeries,
  percentChange,
  validateDays,
};
