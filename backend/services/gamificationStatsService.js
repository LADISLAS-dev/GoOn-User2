'use strict';

const BusinessEvent = require('../models/BusinessEvent');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const BusinessFollower = require('../models/BusinessFollower');
const Company = require('../models/company');
const User = require('../models/User');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');

const ACTIVITY_LIMIT = 5000;
const V = (value) => String(value || '');

function toPoint(companyId, at) {
  if (!at) return null;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  return { companyId: V(companyId), at: date.toISOString() };
}

function dayOf(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function createGamificationStatsService({
  businessEvents = BusinessEvent,
  orders = SalesOrder,
  appointments = Appointment,
  appreciations = AppointmentAppreciation,
  redemptions = GoOnRewardRedemption,
  followers = BusinessFollower,
  companies = Company,
  users = User,
  accounts = GoOnRewardsAccount,
  now = () => new Date(),
} = {}) {
  function range(from, to = now()) {
    const clause = {};
    if (from) clause.$gte = new Date(from);
    clause.$lte = new Date(to);
    return clause;
  }

  async function collectPoints(userId) {
    const account = await accounts.findOne({ userId }).select('lifetimeEarnedPoints lifetimeSpentPoints').lean();
    return {
      points: Number(account?.lifetimeEarnedPoints || 0),
      pointsSpent: Number(account?.lifetimeSpentPoints || 0),
    };
  }

  async function collectProfileExtras(userId) {
    const user = await users.findById(userId).select('name avatar avatarMediaAssetId bio homeBusinessId createdAt').lean();
    return {
      name: String(user?.name || ''),
      avatar: String(user?.avatar || ''),
      bio: String(user?.bio || ''),
      memberSince: user?.createdAt || null,
      profileComplete: Boolean(user?.name && (user?.avatar || user?.avatarMediaAssetId)),
    };
  }

  async function resolveCategories(companyIds = []) {
    const ids = [...new Set(companyIds.map(V).filter((id) => /^[a-f0-9]{24}$/i.test(id)))].slice(0, ACTIVITY_LIMIT);
    if (!ids.length) return new Set();
    const list = await companies.find({ _id: { $in: ids } }).select('categoryId categoryIds').lean();
    const categories = new Set();
    for (const company of list) {
      const values = [company?.categoryId, ...(Array.isArray(company?.categoryIds) ? company.categoryIds : [])];
      for (const value of values) {
        const key = String(value || '').trim();
        if (key) categories.add(key);
      }
    }
    return categories;
  }

  async function collectCounts(userId) {
    const [orderCount, reviewCount, visitCount, rewardCount, followCount, extras, points, visitRows] = await Promise.all([
      orders.countDocuments({ createdBy: userId, status: { $in: ['confirmed', 'ready', 'fulfilled'] } }),
      appreciations.countDocuments({ reviewerId: userId }),
      businessEvents.countDocuments({ userId, eventType: 'USER_VISITED_BUSINESS' }),
      redemptions.countDocuments({ userId, status: 'redeemed' }),
      followers.countDocuments({ userId }),
      collectProfileExtras(userId),
      collectPoints(userId),
      businessEvents.aggregate([
        { $match: { userId, eventType: 'USER_VISITED_BUSINESS' } },
        { $group: { _id: '$businessId' } },
        { $limit: ACTIVITY_LIMIT },
      ]),
    ]);
    const categories = await resolveCategories(visitRows.map((row) => row._id));
    return {
      orders: Number(orderCount || 0),
      reviews: Number(reviewCount || 0),
      visits: Number(visitCount || 0),
      rewardsUsed: Number(rewardCount || 0),
      follows: Number(followCount || 0),
      referrals: 0,
      categories: categories.size,
      profileComplete: extras.profileComplete,
      ...points,
    };
  }

  async function collectActivity({ userId, from, to = now() } = {}) {
    if (!userId) return { visits: [], orders: [], reviews: [], rewards: [], follows: [], activeDays: [], categories: new Set() };
    const clause = range(from, to);
    const [visitRows, orderRows, reviewRows, rewardRows, followRows] = await Promise.all([
      businessEvents.find({ userId, eventType: 'USER_VISITED_BUSINESS', occurredAt: clause })
        .select('businessId occurredAt').sort({ occurredAt: -1 }).limit(ACTIVITY_LIMIT).lean(),
      orders.find({ createdBy: userId, status: { $in: ['confirmed', 'ready', 'fulfilled'] }, createdAt: clause })
        .select('companyId createdAt').sort({ createdAt: -1 }).limit(ACTIVITY_LIMIT).lean(),
      appreciations.find({ reviewerId: userId, createdAt: clause })
        .select('companyId createdAt').sort({ createdAt: -1 }).limit(ACTIVITY_LIMIT).lean(),
      redemptions.find({ userId, status: 'redeemed', confirmedAt: clause })
        .select('companyId confirmedAt').sort({ confirmedAt: -1 }).limit(ACTIVITY_LIMIT).lean(),
      followers.find({ userId, createdAt: clause })
        .select('companyId createdAt').sort({ createdAt: -1 }).limit(ACTIVITY_LIMIT).lean(),
    ]);
    const visits = visitRows.map((row) => toPoint(row.businessId, row.occurredAt)).filter(Boolean);
    const orderPoints = orderRows.map((row) => toPoint(row.companyId, row.createdAt)).filter(Boolean);
    const reviewPoints = reviewRows.map((row) => toPoint(row.companyId, row.createdAt)).filter(Boolean);
    const rewardPoints = rewardRows.map((row) => toPoint(row.companyId, row.confirmedAt)).filter(Boolean);
    const followPoints = followRows.map((row) => toPoint(row.companyId, row.createdAt)).filter(Boolean);
    const days = new Set();
    for (const row of [...visits, ...orderPoints, ...reviewPoints, ...rewardPoints, ...followPoints]) {
      const day = dayOf(row.at);
      if (day) days.add(day);
    }
    const categories = await resolveCategories(visits.map((row) => row.companyId));
    return {
      visits,
      orders: orderPoints,
      reviews: reviewPoints,
      rewards: rewardPoints,
      follows: followPoints,
      activeDays: [...days].sort(),
      categories,
    };
  }

  async function collectStreakDays(userId, days = 180) {
    const to = now();
    const from = new Date(new Date(to).getTime() - Math.max(1, Number(days) || 180) * 24 * 60 * 60 * 1000);
    const activity = await collectActivity({ userId, from, to });
    return activity.activeDays;
  }

  return { collectCounts, collectActivity, collectStreakDays, collectProfileExtras, collectPoints, resolveCategories };
}

const gamificationStatsService = createGamificationStatsService();

module.exports = { createGamificationStatsService, gamificationStatsService, ACTIVITY_LIMIT };
