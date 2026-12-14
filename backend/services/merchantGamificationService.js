'use strict';

const Customer = require('../models/Customer');
const User = require('../models/User');
const Company = require('../models/company');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const UserGamification = require('../models/UserGamification');
const GamificationLevel = require('../models/GamificationLevel');
const GamificationBadge = require('../models/GamificationBadge');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const SalesOrder = require('../models/SalesOrder');
const BusinessEvent = require('../models/BusinessEvent');

const CUSTOMER_LIMIT = 5000;

function normalizedEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function dayKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function levelForPoints(levelRows, lifetimePoints) {
  const points = Math.max(0, Number(lifetimePoints) || 0);
  let current = levelRows[0]?.key || 'explorer';
  for (const level of levelRows) if (points >= Number(level.threshold || 0)) current = level.key;
  return current;
}

function createMerchantGamificationService({
  customers = Customer,
  users = User,
  companies = Company,
  accounts = GoOnRewardsAccount,
  userGamification = UserGamification,
  levels = GamificationLevel,
  badges = GamificationBadge,
  redemptions = GoOnRewardRedemption,
  orders = SalesOrder,
  businessEvents = BusinessEvent,
  now = () => new Date(),
} = {}) {
  async function getSummary(companyId, { days = 30 } = {}) {
    const windowDays = Math.max(1, Math.min(365, Number(days) || 30));
    const end = now();
    const start = new Date(new Date(end).getTime() - windowDays * 24 * 60 * 60 * 1000);

    const [company, customerRows, levelRows, badgeRows] = await Promise.all([
      companies.findById(companyId).select('_id name').lean(),
      customers.find({ companyId }).select('name email').limit(CUSTOMER_LIMIT).lean(),
      levels.find({ active: true }).sort({ threshold: 1, rank: 1 }).lean(),
      badges.find({}).select('key name icon').lean(),
    ]);
    if (!company) {
      const error = new Error('Entreprise introuvable.');
      error.status = 404;
      throw error;
    }

    const emails = [...new Set(customerRows.map((row) => normalizedEmail(row.email)).filter(Boolean))];
    const linkedUsers = emails.length
      ? await users.find({ email: { $in: emails } }).select('_id name email').limit(CUSTOMER_LIMIT).lean()
      : [];
    const userById = new Map(linkedUsers.map((row) => [String(row._id), row]));
    const userIds = [...userById.keys()];

    const [accountRows, profileRows, redeemedCount, orderRows, redemptionRows, visitRows] = await Promise.all([
      userIds.length ? accounts.find({ userId: { $in: userIds } }).select('userId lifetimeEarnedPoints').lean() : [],
      userIds.length ? userGamification.find({ userId: { $in: userIds } }).lean() : [],
      redemptions.countDocuments({ companyId, status: 'redeemed', confirmedAt: { $gte: start, $lte: end } }),
      orders.find({
        companyId, createdBy: { $in: userIds },
        status: { $in: ['confirmed', 'ready', 'fulfilled'] },
        createdAt: { $gte: start, $lte: end },
      }).select('createdBy createdAt').limit(20000).lean(),
      redemptions.find({
        companyId, userId: { $in: userIds }, status: 'redeemed',
        confirmedAt: { $gte: start, $lte: end },
      }).select('userId confirmedAt').limit(20000).lean(),
      businessEvents.find({
        businessId: companyId, eventType: 'USER_VISITED_BUSINESS',
        occurredAt: { $gte: start, $lte: end },
      }).select('userId occurredAt').limit(20000).lean(),
    ]);

    const accountById = new Map(accountRows.map((row) => [String(row.userId), row]));
    const profileById = new Map(profileRows.map((row) => [String(row.userId), row]));
    const levelByKey = new Map(levelRows.map((row) => [row.key, row]));
    const levelCounts = new Map(levelRows.map((row) => [row.key, 0]));
    const badgeCounts = new Map();
    const activityDays = new Map();
    const activityUsers = new Set();
    const addActivity = (userId, at) => {
      const id = String(userId || '');
      if (!id || !userById.has(id)) return;
      activityUsers.add(id);
      const day = dayKey(at);
      if (!day) return;
      if (!activityDays.has(id)) activityDays.set(id, new Set());
      activityDays.get(id).add(day);
    };
    for (const row of orderRows) addActivity(row.createdBy, row.createdAt);
    for (const row of redemptionRows) addActivity(row.userId, row.confirmedAt);
    for (const row of visitRows) addActivity(row.userId, row.occurredAt);

    let missionsClaimed = 0;
    let streakTotal = 0;
    let streakUsers = 0;
    const top = [];
    for (const [id, user] of userById) {
      const profile = profileById.get(id);
      const account = accountById.get(id);
      const levelKey = profile?.levelKey && levelByKey.has(profile.levelKey)
        ? profile.levelKey
        : levelForPoints(levelRows, account?.lifetimeEarnedPoints);
      levelCounts.set(levelKey, (levelCounts.get(levelKey) || 0) + 1);
      const badges = Array.isArray(profile?.badges) ? profile.badges : [];
      for (const badge of badges) {
        badgeCounts.set(badge.key, (badgeCounts.get(badge.key) || 0) + 1);
      }
      const claims = (profile?.claimedMissions || []).filter((claim) => {
        if (!claim.claimedAt) return false;
        const at = new Date(claim.claimedAt).getTime();
        return at >= start.getTime() && at <= end.getTime();
      }).length;
      missionsClaimed += claims;
      const streak = Number(profile?.streak?.current || 0);
      if (streak > 0) {
        streakTotal += streak;
        streakUsers += 1;
      }
      top.push({
        name: user.name || customerRows.find((row) => normalizedEmail(row.email) === normalizedEmail(user.email))?.name || 'Client GoOn',
        levelKey,
        levelName: levelByKey.get(levelKey)?.name || levelKey,
        badgesCount: badges.length,
        missionsCount: (profile?.claimedMissions || []).length,
        lifetimePoints: Number(account?.lifetimeEarnedPoints || 0),
      });
    }

    const linkedCount = linkedUsers.length;
    const levelList = levelRows.map((row) => {
      const count = levelCounts.get(row.key) || 0;
      return {
        key: row.key, name: row.name, icon: row.icon, color: row.color,
        count, percent: linkedCount ? Math.round((count / linkedCount) * 100) : 0,
      };
    });
    const badgeDefinitions = new Map(badgeRows.map((row) => [row.key, row]));
    const badgeList = [...badgeCounts.entries()]
      .map(([key, count]) => ({ key, count, name: badgeDefinitions.get(key)?.name || key, icon: badgeDefinitions.get(key)?.icon || '🏅' }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    const returning = [...activityDays.values()].filter((set) => set.size >= 2).length;
    top.sort((a, b) => b.badgesCount - a.badgesCount || b.missionsCount - a.missionsCount || b.lifetimePoints - a.lifetimePoints);

    return {
      companyId: String(company._id),
      days: windowDays,
      customers: customerRows.length,
      linkedCustomers: linkedCount,
      levels: levelList,
      gold: levelCounts.get('gold') || 0,
      platinum: levelCounts.get('platinum') || 0,
      diamond: levelCounts.get('diamond') || 0,
      badges: badgeList,
      missionsClaimed,
      engagedCustomers: activityUsers.size,
      badgesAwarded: [...badgeCounts.values()].reduce((sum, value) => sum + value, 0),
      rewardsUsed: redeemedCount,
      engagementRate: linkedCount ? Math.round((activityUsers.size / linkedCount) * 100) : 0,
      returnRate: linkedCount ? Math.round((returning / linkedCount) * 100) : 0,
      avgStreak: streakUsers ? Math.round((streakTotal / streakUsers) * 10) / 10 : 0,
      topCustomers: top.slice(0, 20).map(({ lifetimePoints, ...row }) => row),
      computedAt: end.toISOString(),
    };
  }

  return { getSummary };
}

const merchantGamificationService = createMerchantGamificationService();

module.exports = { createMerchantGamificationService, merchantGamificationService };
