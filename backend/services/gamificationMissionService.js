'use strict';

const GamificationMission = require('../models/GamificationMission');
const UserGamification = require('../models/UserGamification');
const { gamificationConfigService, currentSeasonRange } = require('./gamificationConfigService');
const { gamificationStatsService } = require('./gamificationStatsService');
const { gamificationRewardService } = require('./gamificationRewardService');
const { notifyGamificationEvent } = require('./gamificationNotificationService');
const { buildGamificationNotificationCopy } = require('../utils/notificationLocalization');
const { gamificationProfileService } = require('./gamificationProfileService');

const MAX_HISTORY = 100;
const MAX_LOOKBACK_DAYS = 366;

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function utcStart(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function isoWeekKey(date) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function fallbackSeason(now) {
  const range = currentSeasonRange(now);
  return {
    key: range.key,
    startsAt: range.startsAt,
    endsAt: range.endsAt,
    rewardMultiplier: 1,
  };
}

function periodRange(period, now = new Date(), season = null) {
  const at = new Date(now);
  if (period === 'daily') {
    const start = utcStart(at);
    return { start, end: new Date(start.getTime() + 86400000 - 1) };
  }
  if (period === 'weekly') {
    const start = utcStart(at);
    const shift = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - shift);
    return { start, end: new Date(start.getTime() + 7 * 86400000 - 1) };
  }
  if (period === 'monthly') {
    const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
    const end = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
    return { start, end: new Date(end.getTime() - 1) };
  }
  if (period === 'seasonal') {
    const active = season || fallbackSeason(at);
    const start = new Date(active.startsAt || fallbackSeason(at).startsAt);
    const end = new Date(active.endsAt || fallbackSeason(at).endsAt);
    return { start, end };
  }
  throw fail(400, 'Période de mission invalide.');
}

function periodKey(period, now = new Date(), season = null) {
  const at = new Date(now);
  if (period === 'daily') return at.toISOString().slice(0, 10);
  if (period === 'weekly') return isoWeekKey(at);
  if (period === 'monthly') return at.toISOString().slice(0, 7);
  if (period === 'seasonal') return (season || fallbackSeason(at)).key;
  throw fail(400, 'Période de mission invalide.');
}

async function resolveSeason(configService, now) {
  try {
    if (configService?.getCurrentSeason) {
      const season = await configService.getCurrentSeason(now);
      if (season?.key && season?.startsAt && season?.endsAt) return season;
    }
  } catch (_error) {
    // Fall through to the calendar quarter.
  }
  return fallbackSeason(now);
}

async function queryList(builder) {
  if (!builder) return [];
  const sorted = builder.sort ? builder.sort({ sortOrder: 1, name: 1 }) : builder;
  const rows = sorted.lean ? sorted.lean() : sorted;
  return (await rows) || [];
}

function inWindow(rows, start, end) {
  return (rows || []).filter((row) => {
    const at = new Date(row?.at).getTime();
    return Number.isFinite(at) && at >= start.getTime() && at <= end.getTime();
  });
}

function countVisits(visits) {
  return (visits || []).length;
}

function createGamificationMissionService({
  missions = GamificationMission,
  userGamification = UserGamification,
  configService = gamificationConfigService,
  statsService = gamificationStatsService,
  rewardService = gamificationRewardService,
  notify = notifyGamificationEvent,
  profileService = gamificationProfileService,
  now = () => new Date(),
} = {}) {
  async function getDocument(userId) {
    const builder = userGamification.findOne({ userId });
    if (builder?.lean) return (await builder.lean()) || null;
    return (await builder) || null;
  }

  async function getLiveDocument(userId) {
    let doc = await userGamification.findOne({ userId });
    if (doc) return doc;
    if (typeof userGamification.create === 'function') {
      return userGamification.create({ userId });
    }
    return { userId, claimedMissions: [], badges: [], challenges: [], history: [] };
  }

  async function resolvePeriodCategories(visits) {
    if (!visits.length) return 0;
    if (typeof statsService.resolveCategories === 'function') {
      const categories = await statsService.resolveCategories(visits.map((row) => row.companyId));
      return categories?.size || 0;
    }
    return 0;
  }

  async function progressValue(mission, { doc, activity, counts, season }) {
    const range = periodRange(mission.period, now(), season);
    const start = mission.startsAt && new Date(mission.startsAt) > range.start ? new Date(mission.startsAt) : range.start;
    const end = mission.expiresAt && new Date(mission.expiresAt) < range.end ? new Date(mission.expiresAt) : range.end;
    const type = mission.objective?.type;
    const visits = inWindow(activity.visits, start, end);
    if (type === 'visits') return countVisits(visits);
    if (type === 'reviews') return inWindow(activity.reviews, start, end).length;
    if (type === 'orders') return inWindow(activity.orders, start, end).length;
    if (type === 'rewards_used') return inWindow(activity.rewards, start, end).length;
    if (type === 'follows') return inWindow(activity.follows, start, end).length;
    if (type === 'categories') return resolvePeriodCategories(visits);
    if (type === 'profile_complete') return counts?.profileComplete ? 1 : 0;
    if (type === 'referrals') return Number(counts?.referrals || 0);
    if (type === 'badges') return (doc?.badges || []).length;
    if (type === 'missions') return (doc?.claimedMissions || []).length;
    return 0;
  }

  async function buildItem(mission, doc, season, activity, counts) {
    const at = now();
    const range = periodRange(mission.period, at, season);
    const key = periodKey(mission.period, at, season);
    const value = Math.max(0, Number(await progressValue(mission, { doc, activity, counts, season })) || 0);
    const target = Math.max(1, Number(mission.objective?.target || 1));
    const claimed = (doc?.claimedMissions || []).some((entry) => entry.key === mission.key && entry.periodKey === key);
    const startsAt = mission.startsAt && new Date(mission.startsAt) > range.start ? new Date(mission.startsAt) : range.start;
    const expiresAt = mission.expiresAt && new Date(mission.expiresAt) < range.end ? new Date(mission.expiresAt) : range.end;
    return {
      key: mission.key,
      name: mission.name,
      description: mission.description || '',
      icon: mission.icon || '🎯',
      period: mission.period,
      seasonKey: mission.seasonKey || '',
      objective: { type: mission.objective?.type, target },
      rewardPoints: Number(mission.rewardPoints || 0),
      progress: Math.min(target, value),
      rawProgress: value,
      target,
      percent: Math.min(100, Math.round((value / target) * 100)),
      completed: value >= target,
      claimed,
      claimable: value >= target && !claimed,
      startsAt,
      expiresAt,
      periodKey: key,
    };
  }

  function isEligible(mission, at, season) {
    if (mission.active === false) return false;
    if (mission.startsAt && new Date(mission.startsAt) > at) return false;
    if (mission.expiresAt && new Date(mission.expiresAt) < at) return false;
    if (mission.seasonKey && season?.key && mission.seasonKey !== season.key) return false;
    return true;
  }

  async function listMissions(userId) {
    if (!userId) throw fail(400, 'Utilisateur requis.');
    const at = now();
    const season = await resolveSeason(configService, at);
    const rows = await queryList(missions.find({ active: true }));
    const eligible = rows.filter((mission) => isEligible(mission, at, season));
    const doc = await getDocument(userId);
    const ranges = eligible.map((mission) => periodRange(mission.period, at, season));
    const earliest = ranges.length
      ? new Date(Math.min(...ranges.map((range) => range.start.getTime())))
      : new Date(at.getTime() - 86400000);
    const from = new Date(Math.max(earliest.getTime(), at.getTime() - MAX_LOOKBACK_DAYS * 86400000));
    const activity = await statsService.collectActivity({ userId, from, to: at });
    const needsCounts = eligible.some((mission) => ['profile_complete', 'referrals'].includes(mission.objective?.type));
    const counts = needsCounts ? await statsService.collectCounts(userId) : {};
    const data = [];
    for (const mission of eligible) {
      data.push(await buildItem(mission, doc, season, activity, counts));
    }
    const claimed = data.filter((mission) => mission.claimed).length;
    const completed = data.filter((mission) => mission.completed).length;
    return {
      data,
      summary: {
        completed,
        claimed,
        available: Math.max(0, data.length - claimed),
        total: data.length,
        season: { key: season.key, name: season.name || season.key, endsAt: season.endsAt || null },
      },
    };
  }

  async function claimMission(userId, key) {
    if (!userId) throw fail(400, 'Utilisateur requis.');
    const at = now();
    const season = await resolveSeason(configService, at);
    const builder = missions.findOne({ key: String(key || '').toLowerCase(), active: true });
    const mission = builder?.lean ? await builder.lean() : await builder;
    if (!mission) throw fail(404, 'Mission introuvable.');
    if (!isEligible(mission, at, season)) throw fail(409, 'Cette mission est terminée.');
    const doc = await getLiveDocument(userId);
    const activity = await statsService.collectActivity({
      userId,
      from: Math.max(new Date(mission.startsAt || periodRange(mission.period, at, season).start).getTime(), at.getTime() - MAX_LOOKBACK_DAYS * 86400000),
      to: at,
    });
    const needsCounts = ['profile_complete', 'referrals'].includes(mission.objective?.type);
    const counts = needsCounts ? await statsService.collectCounts(userId) : {};
    const item = await buildItem(mission, doc, season, activity, counts);
    if (item.claimed) throw fail(409, 'Cette mission est déjà réclamée.');
    if (!item.completed) throw fail(409, 'Cette mission n’est pas terminée.');

    const granted = await rewardService.grant({
      userId,
      points: item.rewardPoints,
      sourceType: 'gamification_mission',
      sourceId: `${mission.key}:${item.periodKey}`,
      description: `Mission ${mission.name}`,
    });

    doc.claimedMissions = [...(doc.claimedMissions || []), {
      key: mission.key,
      periodKey: item.periodKey,
      claimedAt: at,
      points: Number(granted?.granted || item.rewardPoints),
    }];
    doc.history = [...(doc.history || []), {
      type: 'mission',
      key: mission.key,
      points: Number(granted?.granted || 0),
      at,
      title: `Mission terminée : ${mission.name}`,
    }].slice(-MAX_HISTORY);
    doc.stats = { ...(doc.stats || {}), missions: doc.claimedMissions.length };
    if (typeof doc.save === 'function') await doc.save();
    else if (typeof userGamification.updateOne === 'function') {
      await userGamification.updateOne({ userId }, {
        $set: { claimedMissions: doc.claimedMissions, history: doc.history, 'stats.missions': doc.claimedMissions.length },
      });
    }

    await notify({
      userId,
      type: 'mission',
      key: `${mission.key}:${item.periodKey}`,
      title: `Mission terminée : ${mission.name}`,
      message: `${item.rewardPoints} GoOn Points ajoutés à ton solde.`,
      copy: (language) => buildGamificationNotificationCopy(language, 'mission', {
        key: mission.key,
        name: mission.name,
        points: item.rewardPoints,
      }),
    }).catch(() => null);
    if (typeof profileService.invalidate === 'function') await profileService.invalidate(userId).catch(() => null);

    return { mission: { ...item, claimed: true, claimable: false }, granted: Number(granted?.granted || 0) };
  }

  return { listMissions, claimMission, progressValue, buildItem };
}

const gamificationMissionService = createGamificationMissionService();

module.exports = {
  createGamificationMissionService,
  gamificationMissionService,
  periodRange,
  periodKey,
  isoWeekKey,
};
