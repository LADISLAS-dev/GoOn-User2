'use strict';

const GamificationChallenge = require('../models/GamificationChallenge');
const UserGamification = require('../models/UserGamification');
const Company = require('../models/company');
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

function windowOf(challenge, now) {
  const start = challenge.startsAt ? new Date(challenge.startsAt) : new Date(now.getTime() - 30 * 86400000);
  const end = challenge.expiresAt ? new Date(challenge.expiresAt) : new Date(now);
  return { start, end };
}

function inWindow(rows, start, end) {
  return (rows || []).filter((row) => {
    const at = new Date(row?.at).getTime();
    return Number.isFinite(at) && at >= start.getTime() && at <= end.getTime();
  });
}

function normalize(value) {
  return String(value || '').trim().toLowerCase();
}

function locationMatches(company, challenge) {
  if (!company) return false;
  const city = normalize(company.city || company.address?.city);
  const neighborhood = normalize(company.neighborhood || company.address?.neighborhood);
  if (challenge.city && city !== normalize(challenge.city)) return false;
  if (challenge.neighborhood && neighborhood !== normalize(challenge.neighborhood)) return false;
  return true;
}

async function queryRows(builder) {
  if (!builder) return [];
  const rows = builder.lean ? builder.lean() : builder;
  return (await rows) || [];
}

function createGamificationChallengeService({
  challenges = GamificationChallenge,
  userGamification = UserGamification,
  companies = Company,
  statsService = gamificationStatsService,
  rewardService = gamificationRewardService,
  notify = notifyGamificationEvent,
  profileService = gamificationProfileService,
  now = () => new Date(),
} = {}) {
  async function getDocument(userId, { live = false } = {}) {
    const builder = userGamification.findOne({ userId });
    const doc = builder?.lean && !live ? await builder.lean() : await builder;
    return doc || null;
  }

  async function getLiveDocument(userId) {
    let doc = await userGamification.findOne({ userId });
    if (doc) return doc;
    if (typeof userGamification.create === 'function') return userGamification.create({ userId });
    return { userId, challenges: [], history: [], claimedMissions: [], badges: [] };
  }

  async function companyMap(ids) {
    const unique = [...new Set((ids || []).map(String).filter((id) => /^[a-f0-9]{24}$/i.test(id)))].slice(0, 5000);
    if (!unique.length) return new Map();
    let builder;
    try {
      builder = companies.find({ _id: { $in: unique } });
    } catch (_error) {
      return new Map();
    }
    const selected = builder?.select ? builder.select('city address.city neighborhood address.neighborhood') : builder;
    const rows = await queryRows(selected);
    return new Map((rows || []).map((row) => [String(row._id), row]));
  }

  async function filterByScope(rows, challenge, cache) {
    if (!rows?.length) return [];
    if (challenge.scope === 'merchant') {
      const target = String(challenge.companyId || '');
      return target ? rows.filter((row) => String(row.companyId) === target) : [];
    }
    if (['city', 'neighborhood'].includes(challenge.scope) && (challenge.city || challenge.neighborhood)) {
      const ids = [...new Set(rows.map((row) => String(row.companyId)))];
      if (!cache.has(challenge.key)) cache.set(challenge.key, await companyMap(ids));
      const map = cache.get(challenge.key);
      return rows.filter((row) => locationMatches(map.get(String(row.companyId)), challenge));
    }
    return rows;
  }

  async function buildItem(challenge, doc, activity, cache) {
    const at = now();
    const { start, end } = windowOf(challenge, at);
    const joinedEntry = (doc?.challenges || []).find((entry) => entry.key === challenge.key);
    const visits = await filterByScope(inWindow(activity.visits, start, end), challenge, cache);
    const reviews = await filterByScope(inWindow(activity.reviews, start, end), challenge, cache);
    let value = 0;
    if (challenge.objectiveType === 'visits') value = visits.length;
    else if (challenge.objectiveType === 'new_businesses') value = new Set(visits.map((row) => String(row.companyId))).size;
    else if (challenge.objectiveType === 'reviews') value = reviews.length;
    const target = Math.max(1, Number(challenge.target || 1));
    const claimed = Boolean(joinedEntry?.claimedAt);
    const completed = value >= target || Boolean(joinedEntry?.completedAt);
    return {
      key: challenge.key,
      name: challenge.name,
      description: challenge.description || '',
      icon: challenge.icon || '🏆',
      scope: challenge.scope || 'personal',
      objectiveType: challenge.objectiveType,
      target,
      progress: Math.min(target, value),
      rawProgress: value,
      percent: Math.min(100, Math.round((value / target) * 100)),
      rewardPoints: Number(challenge.rewardPoints || 0),
      joined: Boolean(joinedEntry),
      joinedAt: joinedEntry?.joinedAt || null,
      completed,
      claimed,
      claimable: Boolean(joinedEntry) && completed && !claimed,
      startsAt: start,
      expiresAt: end,
      city: challenge.city || '',
      neighborhood: challenge.neighborhood || '',
      companyId: challenge.companyId ? String(challenge.companyId) : null,
    };
  }

  function isActive(challenge, at) {
    if (challenge.active === false) return false;
    if (challenge.startsAt && new Date(challenge.startsAt) > at) return false;
    if (challenge.expiresAt && new Date(challenge.expiresAt) < at) return false;
    return true;
  }

  async function listChallenges(userId) {
    if (!userId) throw fail(400, 'Utilisateur requis.');
    const at = now();
    const rows = await queryRows(challenges.find({ active: true }));
    const active = rows.filter((challenge) => isActive(challenge, at));
    const doc = await getDocument(userId);
    const windows = active.map((challenge) => windowOf(challenge, at));
    const earliest = windows.length
      ? new Date(Math.min(...windows.map((range) => range.start.getTime())))
      : new Date(at.getTime() - 30 * 86400000);
    const from = new Date(Math.max(earliest.getTime(), at.getTime() - MAX_LOOKBACK_DAYS * 86400000));
    const activity = await statsService.collectActivity({ userId, from, to: at });
    const cache = new Map();
    const data = [];
    for (const challenge of active) data.push(await buildItem(challenge, doc, activity, cache));
    return {
      data,
      summary: {
        total: data.length,
        joined: data.filter((challenge) => challenge.joined).length,
        completed: data.filter((challenge) => challenge.completed).length,
        claimed: data.filter((challenge) => challenge.claimed).length,
      },
    };
  }

  async function joinChallenge(userId, key) {
    if (!userId) throw fail(400, 'Utilisateur requis.');
    const at = now();
    const builder = challenges.findOne({ key: String(key || '').toLowerCase(), active: true });
    const challenge = builder?.lean ? await builder.lean() : await builder;
    if (!challenge) throw fail(404, 'Défi introuvable.');
    if (!isActive(challenge, at)) throw fail(409, 'Ce défi est terminé.');
    const doc = await getLiveDocument(userId);
    const joined = (doc.challenges || []).some((entry) => entry.key === challenge.key);
    if (!joined) {
      doc.challenges = [...(doc.challenges || []), { key: challenge.key, joinedAt: at, completedAt: null, claimedAt: null }];
      if (typeof doc.save === 'function') await doc.save();
      else if (typeof userGamification.updateOne === 'function') {
        await userGamification.updateOne({ userId }, { $set: { challenges: doc.challenges } });
      }
    }
    const list = await listChallenges(userId);
    const item = list.data.find((row) => row.key === challenge.key) || null;
    return { challenge: item, joined: true, alreadyJoined: joined };
  }

  async function claimChallenge(userId, key) {
    if (!userId) throw fail(400, 'Utilisateur requis.');
    const list = await listChallenges(userId);
    const item = list.data.find((challenge) => challenge.key === String(key || '').toLowerCase());
    if (!item) throw fail(404, 'Défi introuvable ou terminé.');
    if (!item.joined) throw fail(409, 'Rejoins ce défi avant de le réclamer.');
    if (item.claimed) throw fail(409, 'Ce défi est déjà réclamé.');
    if (!item.completed) throw fail(409, 'Ce défi n’est pas terminé.');

    const at = now();
    const doc = await getLiveDocument(userId);
    const entry = (doc.challenges || []).find((row) => row.key === item.key);
    if (!entry) throw fail(409, 'Rejoins ce défi avant de le réclamer.');
    const granted = await rewardService.grant({
      userId,
      points: item.rewardPoints,
      sourceType: 'gamification_challenge',
      sourceId: item.key,
      description: `Défi ${item.name}`,
    });
    entry.completedAt = entry.completedAt || at;
    entry.claimedAt = at;
    doc.history = [...(doc.history || []), {
      type: 'challenge',
      key: item.key,
      points: Number(granted?.granted || 0),
      at,
      title: `Défi terminé : ${item.name}`,
    }].slice(-MAX_HISTORY);
    if (typeof doc.save === 'function') await doc.save();
    else if (typeof userGamification.updateOne === 'function') {
      await userGamification.updateOne({ userId }, { $set: { challenges: doc.challenges, history: doc.history } });
    }

    await notify({
      userId,
      type: 'challenge',
      key: item.key,
      title: `Défi terminé : ${item.name}`,
      message: `${item.rewardPoints} GoOn Points ajoutés à ton solde.`,
      copy: (language) => buildGamificationNotificationCopy(language, 'challenge', {
        key: item.key,
        name: item.name,
        points: item.rewardPoints,
      }),
    }).catch(() => null);
    if (typeof profileService.invalidate === 'function') await profileService.invalidate(userId).catch(() => null);
    return { challenge: { ...item, claimed: true, claimable: false }, granted: Number(granted?.granted || 0) };
  }

  return { listChallenges, joinChallenge, claimChallenge, buildItem };
}

const gamificationChallengeService = createGamificationChallengeService();

module.exports = { createGamificationChallengeService, gamificationChallengeService };
