const mongoose = require('mongoose');
const User = require('../models/User');
const Company = require('../models/company');
const SalesOrder = require('../models/SalesOrder');
const GrowthOnboarding = require('../models/GrowthOnboarding');
const MerchantOnboarding = require('../models/MerchantOnboarding');
const GrowthReferral = require('../models/GrowthReferral');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const Customer = require('../models/Customer');
const UserGamification = require('../models/UserGamification');
const MerchantCampaign = require('../models/MerchantCampaign');
const AIJob = require('../models/AIJob');
const AIRecommendation = require('../models/AIRecommendation');
const FeedbackEntry = require('../models/FeedbackEntry');
const BetaTester = require('../models/BetaTester');
const metrics = require('../utils/metrics');

const DAY_MS = 24 * 60 * 60 * 1000;

function normalizeRange(from, to, fallbackDays = 30) {
  const end = to ? new Date(to) : new Date();
  if (!Number.isFinite(end.getTime())) throw Object.assign(new Error('Date de fin invalide.'), { status: 400 });
  const start = from ? new Date(from) : new Date(end.getTime() - fallbackDays * DAY_MS);
  if (!Number.isFinite(start.getTime()) || start > end) throw Object.assign(new Error('Période invalide.'), { status: 400 });
  const duration = end.getTime() - start.getTime();
  return {
    from: start,
    to: end,
    previousFrom: new Date(start.getTime() - duration),
    previousTo: new Date(start.getTime()),
    days: Math.max(1, Math.round(duration / DAY_MS)),
  };
}

function percentChange(current, previous) {
  const currentNumber = Number(current) || 0;
  const previousNumber = Number(previous) || 0;
  if (previousNumber === 0) return currentNumber === 0 ? 0 : 100;
  return Number((((currentNumber - previousNumber) / previousNumber) * 100).toFixed(1));
}

function rate(numerator, denominator) {
  const bottom = Number(denominator) || 0;
  return bottom ? Number(((Number(numerator) || 0) / bottom * 100).toFixed(1)) : 0;
}

async function countInRange(model, dateField, from, to, extra = {}) {
  return model.countDocuments({ ...extra, [dateField]: { $gte: from, $lte: to } });
}

async function getAdminBI({ from, to } = {}) {
  const range = normalizeRange(from, to);
  const revenueFilter = (start, end) => ({ paymentStatus: { $in: ['paid', 'partially_paid'] }, createdAt: { $gte: start, $lte: end } });
  const [
    usersTotal, newUsers, previousNewUsers, activeUsers, previousActiveUsers,
    companiesTotal, newCompanies, previousNewCompanies,
    paidOrders, previousPaidOrders, revenueRows, previousRevenueRows,
    onboardedUsers, onboardedMerchants,
    referralsTotal, referralsRewarded,
    rewardsAccounts, pointsRows, gamificationUsers,
    campaignsTotal, aiJobsTotal, aiRecommendations,
    feedbackTotal, npsRows, betaTesters,
  ] = await Promise.all([
    User.countDocuments({}),
    countInRange(User, 'createdAt', range.from, range.to),
    countInRange(User, 'createdAt', range.previousFrom, range.previousTo),
    countInRange(User, 'lastActiveAt', range.from, range.to),
    countInRange(User, 'lastActiveAt', range.previousFrom, range.previousTo),
    Company.countDocuments({ 'archive.archivedAt': null }),
    countInRange(Company, 'createdAt', range.from, range.to, { 'archive.archivedAt': null }),
    countInRange(Company, 'createdAt', range.previousFrom, range.previousTo, { 'archive.archivedAt': null }),
    SalesOrder.countDocuments(revenueFilter(range.from, range.to)),
    SalesOrder.countDocuments(revenueFilter(range.previousFrom, range.previousTo)),
    SalesOrder.aggregate([{ $match: revenueFilter(range.from, range.to) }, { $group: { _id: null, total: { $sum: '$paidMinor' } } }]),
    SalesOrder.aggregate([{ $match: revenueFilter(range.previousFrom, range.previousTo) }, { $group: { _id: null, total: { $sum: '$paidMinor' } } }]),
    GrowthOnboarding.countDocuments({ completedAt: { $ne: null } }),
    MerchantOnboarding.countDocuments({ completedAt: { $ne: null } }),
    GrowthReferral.countDocuments({ createdAt: { $gte: range.from, $lte: range.to } }),
    GrowthReferral.countDocuments({ status: 'rewarded', createdAt: { $gte: range.from, $lte: range.to } }),
    GoOnRewardsAccount.countDocuments({}),
    GoOnRewardsTransaction.aggregate([
      { $match: { createdAt: { $gte: range.from, $lte: range.to } } },
      { $group: { _id: '$direction', total: { $sum: '$points' } } },
    ]),
    UserGamification.countDocuments({}),
    MerchantCampaign.countDocuments({ createdAt: { $gte: range.from, $lte: range.to } }),
    AIJob.countDocuments({ createdAt: { $gte: range.from, $lte: range.to } }),
    AIRecommendation.countDocuments({ createdAt: { $gte: range.from, $lte: range.to } }),
    FeedbackEntry.countDocuments({ createdAt: { $gte: range.from, $lte: range.to } }),
    FeedbackEntry.find({ type: 'nps', score: { $ne: null }, createdAt: { $gte: range.from, $lte: range.to } }).select('score').lean(),
    BetaTester.countDocuments({ status: { $in: ['invited', 'active'] } }),
  ]);
  const revenue = Number(revenueRows[0]?.total || 0);
  const previousRevenue = Number(previousRevenueRows[0]?.total || 0);
  const pointsEarned = Number(pointsRows.find((row) => row._id === 'credit')?.total || 0);
  const pointsSpent = Number(pointsRows.find((row) => row._id === 'debit')?.total || 0);
  const npsScores = npsRows.map((row) => Number(row.score)).filter(Number.isFinite);
  const promoters = npsScores.filter((score) => score >= 9).length;
  const detractors = npsScores.filter((score) => score <= 6).length;
  const nps = npsScores.length ? Math.round(((promoters - detractors) / npsScores.length) * 100) : null;
  const current = {
    users: usersTotal,
    newUsers,
    activeUsers,
    companies: companiesTotal,
    newCompanies,
    paidOrders,
    revenueMinor: revenue,
    onboardedUsers,
    onboardedMerchants,
    referrals: referralsTotal,
    referralsRewarded,
    rewardsAccounts,
    pointsEarned,
    pointsSpent,
    gamificationUsers,
    campaigns: campaignsTotal,
    aiJobs: aiJobsTotal,
    aiRecommendations,
    feedback: feedbackTotal,
    nps,
    betaTesters,
  };
  const previous = {
    newUsers: previousNewUsers,
    activeUsers: previousActiveUsers,
    newCompanies: previousNewCompanies,
    paidOrders: previousPaidOrders,
    revenueMinor: previousRevenue,
  };
  const comparisons = {
    newUsers: percentChange(newUsers, previousNewUsers),
    activeUsers: percentChange(activeUsers, previousActiveUsers),
    newCompanies: percentChange(newCompanies, previousNewCompanies),
    paidOrders: percentChange(paidOrders, previousPaidOrders),
    revenueMinor: percentChange(revenue, previousRevenue),
  };
  const conversion = {
    value: rate(paidOrders, companiesTotal),
    unit: '%',
    label: 'Commerces avec commande payée',
    comparison: null,
  };
  const aarrr = {
    acquisition: { value: newUsers, comparison: comparisons.newUsers, label: 'Nouveaux utilisateurs' },
    activation: { value: rate(onboardedUsers, usersTotal), unit: '%', comparison: null, label: 'Utilisateurs avec onboarding terminé' },
    retention: { value: rate(activeUsers, usersTotal), unit: '%', comparison: percentChange(activeUsers, previousActiveUsers), label: 'Utilisateurs actifs sur la période' },
    referral: { value: rate(referralsRewarded, referralsTotal), unit: '%', comparison: null, label: 'Parrainages récompensés' },
    revenue: { value: revenue, unit: 'minor', comparison: comparisons.revenueMinor, label: 'Revenu encaissé' },
  };
  return {
    range: { from: range.from, to: range.to, days: range.days },
    current,
    previous,
    comparisons,
    aarrr,
    conversion,
    funnel: {
      users: usersTotal,
      onboardedUsers,
      merchants: companiesTotal,
      onboardedMerchants,
      paidOrders,
    },
    generatedAt: new Date(),
  };
}

async function getMerchantBI({ companyId, from, to } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
  const range = normalizeRange(from, to);
  const companyObjectId = new mongoose.Types.ObjectId(String(companyId));
  const orderFilter = (start, end) => ({ companyId: companyObjectId, paymentStatus: { $in: ['paid', 'partially_paid'] }, createdAt: { $gte: start, $lte: end } });
  const [customers, newCustomers, orders, previousOrders, revenueRows, previousRevenueRows, rewards, campaigns, onboarding] = await Promise.all([
    Customer.countDocuments({ companyId: companyObjectId }),
    Customer.countDocuments({ companyId: companyObjectId, createdAt: { $gte: range.from, $lte: range.to } }),
    SalesOrder.countDocuments({ companyId: companyObjectId, createdAt: { $gte: range.from, $lte: range.to } }),
    SalesOrder.countDocuments({ companyId: companyObjectId, createdAt: { $gte: range.previousFrom, $lte: range.previousTo } }),
    SalesOrder.aggregate([{ $match: orderFilter(range.from, range.to) }, { $group: { _id: null, total: { $sum: '$paidMinor' } } }]),
    SalesOrder.aggregate([{ $match: orderFilter(range.previousFrom, range.previousTo) }, { $group: { _id: null, total: { $sum: '$paidMinor' } } }]),
    GoOnRewardOffer.countDocuments({ companyId: companyObjectId }),
    MerchantCampaign.countDocuments({ companyId: companyObjectId, createdAt: { $gte: range.from, $lte: range.to } }),
    MerchantOnboarding.findOne({ companyId: companyObjectId }).lean(),
  ]);
  return {
    range: { from: range.from, to: range.to, days: range.days },
    current: {
      customers,
      newCustomers,
      orders,
      revenueMinor: Number(revenueRows[0]?.total || 0),
      rewards,
      campaigns,
    },
    previous: {
      orders: previousOrders,
      revenueMinor: Number(previousRevenueRows[0]?.total || 0),
    },
    comparisons: {
      orders: percentChange(orders, previousOrders),
      revenueMinor: percentChange(Number(revenueRows[0]?.total || 0), Number(previousRevenueRows[0]?.total || 0)),
    },
    onboarding: {
      complete: Boolean(onboarding?.completedAt),
      steps: Array.isArray(onboarding?.steps) ? onboarding.steps.length : 0,
    },
  };
}

function getObservability() {
  const snapshot = metrics.getSnapshot();
  const alerts = [];
  if (snapshot.errorRate > 5) alerts.push({ key: 'http_error_rate', severity: 'critical', message: `Taux d’erreur HTTP ${snapshot.errorRate.toFixed(1)} %` });
  if (Object.values(snapshot.workers).some((up) => !up)) alerts.push({ key: 'worker_down', severity: 'warning', message: 'Un worker est arrêté.' });
  if (snapshot.memoryRssBytes > 900 * 1024 * 1024) alerts.push({ key: 'memory_high', severity: 'warning', message: 'Mémoire résidente supérieure à 900 Mo.' });
  return {
    ...snapshot,
    slo: { availabilityTarget: 99.9, errorBudgetPercent: 0.1, measuredErrorRate: Number(snapshot.errorRate.toFixed(2)) },
    sla: { responseTimeTargetMs: 1000, availabilityTarget: 99.9, crashTarget: 0 },
    alerts,
    generatedAt: new Date(),
  };
}

module.exports = {
  getAdminBI,
  getMerchantBI,
  getObservability,
  normalizeRange,
  percentChange,
  rate,
};
