'use strict';

const UserGamification = require('../models/UserGamification');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GamificationLevel = require('../models/GamificationLevel');
const GamificationBadge = require('../models/GamificationBadge');
const GamificationBonus = require('../models/GamificationBonus');
const { DEFAULT_LEVELS, DEFAULT_BADGES, DEFAULT_BONUSES } = require('./gamificationConfigService');
const { gamificationStatsService } = require('./gamificationStatsService');
const { gamificationRewardService } = require('./gamificationRewardService');
const { notifyGamificationEvent } = require('./gamificationNotificationService');
const { buildGamificationNotificationCopy } = require('../utils/notificationLocalization');

const CACHE_MS = 5 * 60 * 1000;
const MILESTONES = [7, 30, 100];
const STREAK_BONUS = { 7: 50, 30: 200, 100: 500 };

function utcDay(date) {
  return new Date(date).toISOString().slice(0, 10);
}

function shiftDay(day, amount) {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/**
 * Counts a streak backwards from today (or yesterday when today is inactive).
 * One skipped day is tolerated: a short absence does not reset the streak.
 */
function computeStreak(days = [], today = new Date(), { graceDays = 1 } = {}) {
  const todayKey = utcDay(today);
  const valid = [...new Set((Array.isArray(days) ? days : [])
    .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(String(day)))
    .filter((day) => String(day) <= todayKey))]
    .sort();
  if (!valid.length) return { current: 0, best: 0, lastActiveDay: '' };
  const active = new Set(valid);
  const lastActiveDay = valid[valid.length - 1];
  let best = 1;
  let run = 1;
  for (let index = 1; index < valid.length; index += 1) {
    if (shiftDay(valid[index - 1], 1) === valid[index]) run += 1;
    else run = 1;
    if (run > best) best = run;
  }
  let cursor = active.has(todayKey) ? todayKey : shiftDay(todayKey, -1);
  let current = 0;
  let misses = 0;
  for (let index = 0; index < 4000; index += 1) {
    if (active.has(cursor)) {
      current += 1;
    } else {
      misses += 1;
      if (misses > Math.max(0, Number(graceDays) || 0)) break;
    }
    cursor = shiftDay(cursor, -1);
  }
  return { current, best, lastActiveDay };
}

function sortedLevels(levels = []) {
  return [...levels].filter((level) => level && level.active !== false)
    .sort((a, b) => Number(a.threshold) - Number(b.threshold) || Number(a.rank) - Number(b.rank));
}

function resolveLevel(levels, lifetimePoints = 0) {
  const list = sortedLevels(levels.length ? levels : DEFAULT_LEVELS);
  const points = Math.max(0, Number(lifetimePoints) || 0);
  let current = list[0] || DEFAULT_LEVELS[0];
  for (const level of list) if (points >= Number(level.threshold || 0)) current = level;
  const index = list.findIndex((level) => level.key === current.key);
  const next = index >= 0 ? list[index + 1] || null : null;
  const threshold = Number(current.threshold || 0);
  const span = next ? Math.max(1, Number(next.threshold) - threshold) : 0;
  const into = Math.max(0, points - threshold);
  return {
    level: current,
    nextLevel: next,
    thresholds: list.map((level) => ({ key: level.key, name: level.name, threshold: Number(level.threshold || 0) })),
    progress: {
      percent: next ? Math.min(100, Math.round((into / span) * 100)) : 100,
      pointsIntoLevel: into,
      pointsForNext: next ? span : 0,
      remaining: next ? Math.max(0, Number(next.threshold) - points) : 0,
    },
  };
}

function conditionValue(type, { counts = {}, streak = {}, claimedMissions = 0 } = {}) {
  if (type === 'streak_days') return Number(streak.current || 0);
  if (type === 'missions') return Number(claimedMissions || 0);
  if (type === 'profile_complete') return counts.profileComplete ? 1 : 0;
  if (type === 'rewards_used') return Number(counts.rewardsUsed || 0);
  return Number(counts[type] || 0);
}

function createGamificationProfileService({
  userGamification = UserGamification,
  levels = GamificationLevel,
  badges = GamificationBadge,
  bonuses = GamificationBonus,
  accounts = GoOnRewardsAccount,
  statsService = gamificationStatsService,
  rewardService = gamificationRewardService,
  notify = notifyGamificationEvent,
  now = () => new Date(),
} = {}) {
  async function loadConfig() {
    const [levelRows, badgeRows, bonusRows] = await Promise.all([
      levels.find({ active: true }).sort({ threshold: 1, rank: 1 }).lean().catch(() => []),
      badges.find({ active: true }).sort({ sortOrder: 1 }).lean().catch(() => []),
      bonuses.find({ active: true }).sort({ threshold: 1 }).lean().catch(() => []),
    ]);
    return {
      levelList: levelRows.length ? levelRows : DEFAULT_LEVELS,
      badgeList: badgeRows.length ? badgeRows : DEFAULT_BADGES,
      bonusList: bonusRows.length ? bonusRows : DEFAULT_BONUSES,
    };
  }

  function buildProfile(doc, levelList, badgeList, extraOrBonus = {}, maybeExtras = {}) {
    const bonusList = Array.isArray(extraOrBonus) ? extraOrBonus : DEFAULT_BONUSES;
    const extras = Array.isArray(extraOrBonus) ? maybeExtras : (extraOrBonus || {});
    const points = Number(doc.lifetimePoints || 0);
    const resolved = resolveLevel(levelList, points);
    const earned = new Map((doc.badges || []).map((badge) => [badge.key, badge.earnedAt]));
    const claimedMissions = (doc.claimedMissions || []).length;
    const streak = {
      current: Number(doc.streak?.current || 0),
      best: Number(doc.streak?.best || 0),
      lastActiveDay: doc.streak?.lastActiveDay || '',
      milestones: doc.streak?.milestones || [],
      nextMilestone: bonusList.map((bonus) => Number(bonus.threshold)).filter((value) => value > Number(doc.streak?.current || 0)).sort((a, b) => a - b)[0] || null,
    };
    const nextBadge = bonusList.map((bonus) => Number(bonus.threshold)).filter((value) => !(doc.streak?.milestones || []).includes(value) && value > streak.current).sort((a, b) => a - b)[0];
    return {
      userId: doc.userId,
      lifetimePoints: points,
      level: {
        key: resolved.level.key,
        name: resolved.level.name,
        icon: resolved.level.icon,
        color: resolved.level.color,
        rank: resolved.level.rank,
        threshold: Number(resolved.level.threshold || 0),
        benefits: resolved.level.benefits || [],
        progress: resolved.progress,
      },
      nextLevel: resolved.nextLevel ? {
        key: resolved.nextLevel.key,
        name: resolved.nextLevel.name,
        icon: resolved.nextLevel.icon,
        color: resolved.nextLevel.color,
        threshold: Number(resolved.nextLevel.threshold || 0),
        remaining: resolved.progress.remaining,
      } : null,
      thresholds: resolved.thresholds,
      levelSince: doc.levelSince,
      streak: { ...streak, nextBadge: nextBadge || null },
      badges: badgeList.map((badge) => ({
        ...badge,
        earned: earned.has(badge.key),
        earnedAt: earned.get(badge.key) || null,
      })),
      stats: {
        ...(doc.stats || {}),
        missions: claimedMissions,
        badges: earned.size,
      },
      history: [...(doc.history || [])].slice(-10).reverse(),
      memberSince: extras.memberSince || doc.createdAt || null,
      computedAt: doc.computedAt,
    };
  }

  async function syncProfile(userId) {
    if (!userId) throw new Error('Utilisateur requis.');
    const today = now();
    const [{ levelList, badgeList, bonusList }, counts, streakDays, extras, account, existing] = await Promise.all([
      loadConfig(),
      statsService.collectCounts(userId),
      statsService.collectStreakDays(userId, 400),
      statsService.collectProfileExtras(userId),
      accounts.findOne({ userId }).select('lifetimeEarnedPoints lifetimeSpentPoints').lean(),
      userGamification.findOne({ userId }),
    ]);
    const points = Number(account?.lifetimeEarnedPoints || 0);
    const streak = computeStreak(streakDays, today, { graceDays: 1 });
    const doc = existing || new userGamification({
      userId, levelKey: 'explorer', levelSince: today,
      streak: { current: 0, best: 0, lastActiveDay: '', milestones: [] },
    });
    const history = [...(doc.history || [])];
    const earnedKeys = new Set((doc.badges || []).map((badge) => badge.key));
    const newBadges = [];
    let grantedPoints = 0;

    for (const badge of badgeList) {
      if (earnedKeys.has(badge.key)) continue;
      const value = conditionValue(badge.condition?.type, {
        counts, streak, claimedMissions: (doc.claimedMissions || []).length,
      });
      if (value < Number(badge.condition?.target || 1)) continue;
      const granted = badge.pointsReward > 0
        ? await rewardService.grant({
          userId, points: badge.pointsReward, sourceType: 'gamification_badge', sourceId: badge.key,
          description: `Badge ${badge.name}`,
        })
        : { granted: 0 };
      newBadges.push({ key: badge.key, earnedAt: today });
      grantedPoints += Number(granted?.granted || 0);
      history.push({
        type: 'badge', key: badge.key, points: granted?.granted || 0, at: today,
        title: `Badge débloqué : ${badge.name}`,
      });
    }

    const previousLevel = doc.levelKey || 'explorer';
    const milestones = [...new Set(doc.streak?.milestones || [])];
    const newMilestones = [];
    for (const bonus of bonusList) {
      const milestone = Number(bonus.threshold);
      if (!Number.isFinite(milestone) || streak.current < milestone || milestones.includes(milestone)) continue;
      const granted = await rewardService.grant({
        userId, points: Number(bonus.points || 0), sourceType: 'gamification_streak', sourceId: `streak-${milestone}`,
        description: bonus.name || `Série de ${milestone} jours`,
      });
      milestones.push(milestone);
      newMilestones.push({ milestone, points: Number(bonus.points || 0), name: bonus.name || `Série de ${milestone} jours` });
      grantedPoints += Number(granted?.granted || 0);
      history.push({
        type: 'streak', key: `streak-${milestone}`, points: granted?.granted || 0, at: today,
        title: bonus.name || `Série de ${milestone} jours atteinte`,
      });
    }

    const resolved = resolveLevel(levelList, points + grantedPoints);
    if (resolved.level.key !== previousLevel) {
      doc.levelKey = resolved.level.key;
      doc.levelSince = today;
      history.push({
        type: 'level', key: resolved.level.key, points: 0, at: today,
        title: `Nouveau niveau : ${resolved.level.name}`,
      });
    }

    doc.lifetimePoints = points + grantedPoints;
    doc.streak = {
      current: streak.current,
      best: Math.max(Number(doc.streak?.best || 0), streak.best),
      lastActiveDay: streak.lastActiveDay,
      milestones,
    };
    doc.badges = [...(doc.badges || []), ...newBadges];
    doc.stats = {
      orders: counts.orders, reviews: counts.reviews, visits: counts.visits,
      rewardsUsed: counts.rewardsUsed, follows: counts.follows, categories: counts.categories,
      referrals: counts.referrals, missions: (doc.claimedMissions || []).length,
      pointsSpent: Number(account?.lifetimeSpentPoints || 0), profileComplete: counts.profileComplete,
    };
    doc.history = history.slice(-100);
    doc.computedAt = today;
    await doc.save();

    for (const badge of newBadges) {
      const definition = badgeList.find((row) => row.key === badge.key);
      if (!definition) continue;
      await notify({
        userId, type: 'badge', key: definition.key,
        title: `Nouveau badge : ${definition.name}`,
        message: `${definition.icon || '🏅'} ${definition.description || 'Badge débloqué.'}`,
        copy: (language) => buildGamificationNotificationCopy(language, 'badge', {
          key: definition.key,
          name: definition.name,
          description: definition.description,
          icon: definition.icon,
        }),
      }).catch(() => null);
    }
    if (resolved.level.key !== previousLevel) {
      await notify({
        userId, type: 'level', key: resolved.level.key,
        title: `Nouveau niveau : ${resolved.level.name}`,
        message: `Tu progresses dans GoOn. Découvre tes nouveaux avantages.`,
        copy: (language) => buildGamificationNotificationCopy(language, 'level', {
          key: resolved.level.key,
          name: resolved.level.name,
        }),
      }).catch(() => null);
    }
    for (const entry of newMilestones) {
      await notify({
        userId, type: 'streak', key: `streak_${entry.milestone}`,
        title: `${entry.name} 🔥`,
        message: `Tu restes actif. Un bonus de ${entry.points} points a été ajouté.`,
        copy: (language) => buildGamificationNotificationCopy(language, 'streak', {
          key: `streak_${entry.milestone}`,
          name: entry.name,
          points: entry.points,
        }),
      }).catch(() => null);
    }
    return { doc, levelList, badgeList, bonusList, extras };
  }

  async function getProfile(userId) {
    const existing = await userGamification.findOne({ userId }).lean();
    const at = now();
    const stale = !existing || !existing.computedAt
      || at.getTime() - new Date(existing.computedAt).getTime() > CACHE_MS;
    let doc = existing;
    let levelList;
    let badgeList;
    let bonusList;
    let extras = {};
    if (stale) {
      const result = await syncProfile(userId);
      doc = result.doc.toObject ? result.doc.toObject() : result.doc;
      levelList = result.levelList;
      badgeList = result.badgeList;
      bonusList = result.bonusList;
      extras = result.extras;
    }
    if (!levelList || !badgeList || !bonusList) {
      const config = await loadConfig();
      levelList = config.levelList;
      badgeList = config.badgeList;
      bonusList = config.bonusList;
      extras = await statsService.collectProfileExtras(userId);
    }
    return buildProfile(doc, levelList, badgeList, bonusList, extras);
  }

  async function getHistory(userId, { page = 1, limit = 30 } = {}) {
    const doc = await userGamification.findOne({ userId }).select('history').lean();
    const entries = [...(doc?.history || [])].reverse();
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
    const safePage = Math.max(1, Number(page) || 1);
    const start = (safePage - 1) * safeLimit;
    return {
      data: entries.slice(start, start + safeLimit),
      pagination: { page: safePage, limit: safeLimit, total: entries.length, pages: Math.ceil(entries.length / safeLimit) },
    };
  }

  async function listLevels() {
    const rows = await levels.find({ active: true }).sort({ threshold: 1, rank: 1 }).lean().catch(() => []);
    return rows.length ? rows : DEFAULT_LEVELS;
  }

  async function invalidate(userId) {
    await userGamification.updateOne({ userId }, { $set: { computedAt: null } }).catch(() => {});
  }

  return { getProfile, syncProfile, getHistory, listLevels, invalidate, buildProfile, resolveLevel, computeStreak };
}

const gamificationProfileService = createGamificationProfileService();

module.exports = {
  createGamificationProfileService,
  gamificationProfileService,
  computeStreak,
  resolveLevel,
  conditionValue,
  CACHE_MS,
  MILESTONES,
};
