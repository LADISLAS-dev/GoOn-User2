'use strict';

const mongoose = require('mongoose');
const Company = require('../../models/company');
const CompanySubscription = require('../../models/CompanySubscription');
const Employee = require('../../models/Employee');
const Product = require('../../models/Product');
const MarketingAutomation = require('../../models/MarketingAutomation');
const GoOnRewardOffer = require('../../models/GoOnRewardOffer');
const SalesOrder = require('../../models/SalesOrder');
const EnterpriseSnapshot = require('../../models/EnterpriseSnapshot');
const { merchantAnalyticsService } = require('../merchantAnalyticsService');
const { merchantInsightsService } = require('../merchantInsightsService');
const { buildAnalyticsForecasts } = require('../ai/aiAnalyticsService');
const { healthFromMetrics } = require('./enterpriseHealthService');

const DAY_MS = 24 * 60 * 60 * 1000;
const CACHE_MS = 15 * 60 * 1000;

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function createEnterpriseMerchant360Service({
  companies = Company, subscriptions = CompanySubscription, employees = Employee,
  products = Product, campaigns = MarketingAutomation, offers = GoOnRewardOffer,
  orders = SalesOrder, snapshots = EnterpriseSnapshot, now = () => new Date(),
  analyticsService = merchantAnalyticsService, insightsService = merchantInsightsService,
  forecastService = buildAnalyticsForecasts,
} = {}) {
  async function compute({ companyId }) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
    const objectId = new mongoose.Types.ObjectId(String(companyId));
    const company = await companies.findById(objectId)
      .select('_id name description city state country categoryId categoryIds businessTypeId logo createdAt updatedAt ownerId isVerified')
      .lean();
    if (!company) throw invalid('Entreprise introuvable.', 404);

    const [analytics, insights, contentRows, employeeCount, productCount, subscription, peers] = await Promise.all([
      analyticsService.getAnalytics({ companyId, days: 30 }),
      insightsService.getInsights({ companyId }),
      Promise.all([
        campaigns.find({ companyId: objectId }).select('name channel status stats scheduledAt lastSentAt').sort({ updatedAt: -1 }).limit(20).lean(),
        offers.find({ companyId: objectId }).select('title status pointsCost redeemedQuantity quantityLimit expiresAt').sort({ redeemedQuantity: -1 }).limit(20).lean(),
      ]),
      employees.countDocuments({ companyId: objectId, status: 'active' }),
      products.countDocuments({ companyId: objectId }),
      subscriptions.findOne({ companyId: objectId }).select('plan status billingCycle currentPeriodEnd').lean(),
      companies.find({
        _id: { $ne: objectId },
        ...(company.categoryId ? { categoryId: company.categoryId } : company.city ? { city: company.city } : {}),
      }).select('_id name city').limit(100).lean(),
    ]);
    const [campaignRowsResult, offerRowsResult] = contentRows;
    const peerIds = peers.map((row) => row._id);
    const peerStart = new Date(now().getTime() - 30 * DAY_MS);
    const peerOrders = peerIds.length
      ? await orders.aggregate([
        { $match: { companyId: { $in: peerIds }, createdAt: { $gte: peerStart }, status: { $ne: 'cancelled' }, $or: [{ paymentStatus: { $in: ['paid', 'partially_paid'] } }, { paidMinor: { $gt: 0 } }] } },
        { $group: { _id: '$companyId', revenueMinor: { $sum: '$paidMinor' }, orders: { $sum: 1 } } },
      ])
      : [];
    const peerValues = peerOrders.map((row) => Number(row.revenueMinor) || 0).sort((a, b) => a - b);
    const selfRevenue = Number(analytics.comparison?.revenue?.current || 0);
    const peerAverage = peerValues.length ? Math.round(peerValues.reduce((sum, value) => sum + value, 0) / peerValues.length) : 0;
    const betterThan = peerValues.length ? Math.round((peerValues.filter((value) => value < selfRevenue).length / peerValues.length) * 100) : null;
    let forecasts = null;
    try {
      forecasts = await forecastService({ companyId });
    } catch (error) {
      forecasts = { error: String(error?.message || 'Prévisions indisponibles.'), forecasts: [] };
    }
    const health = healthFromMetrics({
      ...insights.metrics,
      healthScore: insights.healthScore,
      revenueChangePercent: insights.metrics?.revenueChangePercent ?? analytics.comparison?.revenue?.percent,
    });
    return {
      version: 1,
      generatedAt: now(),
      company: {
        _id: company._id, name: company.name, city: company.city || '', country: company.country || '',
        categoryId: company.categoryId || '', logo: company.logo || '', isVerified: Boolean(company.isVerified),
        createdAt: company.createdAt, subscription: subscription || null,
      },
      performance: {
        window: analytics.window,
        revenueMinor: insights.metrics?.revenueMinor ?? selfRevenue,
        revenueChangePercent: analytics.comparison?.revenue?.percent ?? null,
        orders: insights.metrics?.orders || 0,
        paidOrders: insights.metrics?.paidOrders || 0,
        appointments: insights.metrics?.appointments || 0,
        averageBasketMinor: insights.metrics?.averageBasketMinor || 0,
        conversionRate: insights.metrics?.conversionRate || 0,
        returnRate: insights.metrics?.returnRate || 0,
        customers: insights.metrics?.totalCustomers || 0,
        newCustomers: insights.metrics?.newCustomers || 0,
        rewardsUsed: insights.metrics?.rewardsUsed || 0,
        averageRating: insights.metrics?.averageRating ?? null,
        employees: employeeCount,
        products: productCount,
        campaigns: campaignRowsResult.length,
        activeRewards: offerRowsResult.filter((row) => row.status === 'active').length,
      },
      series: analytics.series,
      categories: analytics.categories,
      hours: analytics.hours,
      weekdays: analytics.weekdays,
      comparison: {
        peers: peers.length,
        peerAverageRevenueMinor: peerAverage,
        selfRevenueMinor: selfRevenue,
        differencePercent: peerAverage ? Math.round(((selfRevenue - peerAverage) / peerAverage) * 1000) / 10 : null,
        betterThanPercent: betterThan,
        label: peers.length ? 'Commerces de la même catégorie ou ville, agrégés et anonymisés.' : 'Pas assez de commerces comparables.',
      },
      growth: {
        revenue: analytics.comparison?.revenue || null,
        orders: analytics.comparison?.orders || null,
        appointments: analytics.comparison?.appointments || null,
        customers: analytics.comparison?.customers || null,
        bestDay: analytics.bestDay,
        bestHour: analytics.bestHour,
      },
      health,
      insights,
      opportunities: (insights.insights || []).filter((row) => ['warning', 'info'].includes(row.severity)).slice(0, 5),
      campaigns: campaignRowsResult,
      rewards: offerRowsResult,
      forecasts,
      dataSources: ['sales_orders', 'appointments', 'customers', 'employees', 'products', 'campaigns', 'rewards', 'subscriptions'],
      privacy: 'Comparaison agrégée. Les noms et revenus des autres commerces ne sont pas exposés.',
    };
  }

  return {
    async getMerchant360({ companyId, force = false } = {}) {
      if (!force) {
        const cached = await snapshots.findOne({
          scope: 'merchant', subjectKey: String(companyId), kind: 'merchant_360', periodDays: 30,
          expiresAt: { $gt: now() },
        }).lean();
        if (cached?.data) return { ...cached.data, cached: true };
      }
      const data = await compute({ companyId });
      await snapshots.findOneAndUpdate(
        { scope: 'merchant', subjectKey: String(companyId), kind: 'merchant_360', periodDays: 30 },
        { $set: { data, generatedAt: data.generatedAt, expiresAt: new Date(now().getTime() + CACHE_MS) } },
        { upsert: true, new: true },
      );
      return { ...data, cached: false };
    },
    compute,
  };
}

const enterpriseMerchant360Service = createEnterpriseMerchant360Service();

module.exports = {
  createEnterpriseMerchant360Service,
  enterpriseMerchant360Service,
};
