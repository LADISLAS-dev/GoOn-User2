'use strict';

const GamificationLevel = require('../models/GamificationLevel');
const GamificationBadge = require('../models/GamificationBadge');
const GamificationMission = require('../models/GamificationMission');
const GamificationChallenge = require('../models/GamificationChallenge');
const GamificationSeason = require('../models/GamificationSeason');
const GamificationBonus = require('../models/GamificationBonus');
const UserGamification = require('../models/UserGamification');
const { gamificationConfigService } = require('./gamificationConfigService');
const { CONDITION_TYPES } = require('../models/GamificationBadge');
const { OBJECTIVE_TYPES, PERIODS } = require('../models/GamificationMission');

const KINDS = ['level', 'badge', 'mission', 'challenge', 'season', 'bonus'];
const MODEL_BY_KIND = {
  level: GamificationLevel,
  badge: GamificationBadge,
  mission: GamificationMission,
  challenge: GamificationChallenge,
  season: GamificationSeason,
  bonus: GamificationBonus,
};
const RARITIES = ['common', 'rare', 'epic', 'legendary'];
const SCOPES = ['personal', 'city', 'neighborhood', 'merchant', 'friends'];
const CHALLENGE_OBJECTIVES = ['visits', 'new_businesses', 'reviews'];
const KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{1,39}$/;

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function text(value, max = 300) {
  return String(value ?? '').trim().slice(0, max);
}

function integer(value, { min = 0, max = Number.MAX_SAFE_INTEGER, fallback = 0 } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function dateValue(value) {
  if (value === null || value === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw fail('Date invalide.');
  return date;
}

function keyValue(value) {
  const key = text(value, 40).toLowerCase();
  if (!KEY_PATTERN.test(key)) throw fail('La clé doit contenir 2 à 40 caractères : lettres minuscules, chiffres, tiret ou tiret bas.');
  return key;
}

function normalizeByKind(kind, payload = {}, existing = null) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw fail('Données invalides.');
  const data = {};
  const has = (field) => Object.hasOwn(payload, field);
  const fallback = (field) => existing?.[field];

  if (kind === 'level') {
    if (has('key') || !existing) data.key = keyValue(payload.key ?? existing?.key ?? '');
    if (has('name') || !existing) {
      data.name = text(payload.name ?? existing?.name, 60);
      if (!data.name) throw fail('Le nom est requis.');
    }
    if (has('icon')) data.icon = text(payload.icon, 16) || '🌱';
    if (has('color')) data.color = text(payload.color, 20) || '#6b7280';
    if (has('rank') || !existing) data.rank = integer(payload.rank ?? existing?.rank, { min: 1, max: 999, fallback: 1 });
    if (has('threshold') || !existing) data.threshold = integer(payload.threshold ?? existing?.threshold, { min: 0, max: 10000000, fallback: 0 });
    if (has('benefits')) {
      if (!Array.isArray(payload.benefits)) throw fail('Les avantages doivent être une liste.');
      data.benefits = payload.benefits.map((item) => text(item, 120)).filter(Boolean).slice(0, 12);
    }
    if (has('active')) data.active = Boolean(payload.active);
  }

  if (kind === 'badge') {
    if (has('key') || !existing) data.key = keyValue(payload.key ?? existing?.key ?? '');
    if (has('name') || !existing) {
      data.name = text(payload.name ?? existing?.name, 60);
      if (!data.name) throw fail('Le nom est requis.');
    }
    if (has('description')) data.description = text(payload.description, 300);
    if (has('icon')) data.icon = text(payload.icon, 16) || '🏅';
    if (has('rarity')) {
      data.rarity = text(payload.rarity, 20);
      if (!RARITIES.includes(data.rarity)) throw fail('Rareté invalide.');
    }
    if (has('condition') || !existing) {
      const condition = payload.condition || existing?.condition || {};
      const type = text(condition.type, 30);
      const target = integer(condition.target, { min: 1, max: 10000, fallback: 1 });
      if (!CONDITION_TYPES.includes(type)) throw fail('Type de condition invalide.');
      data.condition = { type, target };
    }
    if (has('pointsReward')) data.pointsReward = integer(payload.pointsReward, { min: 0, max: 10000, fallback: 0 });
    if (has('sortOrder')) data.sortOrder = integer(payload.sortOrder, { min: 0, max: 100000, fallback: 0 });
    if (has('active')) data.active = Boolean(payload.active);
  }

  if (kind === 'mission') {
    if (has('key') || !existing) data.key = keyValue(payload.key ?? existing?.key ?? '');
    if (has('name') || !existing) {
      data.name = text(payload.name ?? existing?.name, 80);
      if (!data.name) throw fail('Le nom est requis.');
    }
    if (has('description')) data.description = text(payload.description, 300);
    if (has('icon')) data.icon = text(payload.icon, 16) || '🎯';
    if (has('period') || !existing) {
      data.period = text(payload.period ?? existing?.period, 20);
      if (!PERIODS.includes(data.period)) throw fail('Période invalide.');
    }
    if (has('objective') || !existing) {
      const objective = payload.objective || existing?.objective || {};
      const type = text(objective.type, 30);
      const target = integer(objective.target, { min: 1, max: 10000, fallback: 1 });
      if (!OBJECTIVE_TYPES.includes(type)) throw fail('Type d’objectif invalide.');
      data.objective = { type, target };
    }
    if (has('rewardPoints') || !existing) {
      data.rewardPoints = integer(payload.rewardPoints ?? existing?.rewardPoints, { min: 1, max: 10000, fallback: 1 });
    }
    if (has('sortOrder')) data.sortOrder = integer(payload.sortOrder, { min: 0, max: 100000, fallback: 0 });
    if (has('seasonKey')) data.seasonKey = text(payload.seasonKey, 40);
    if (has('startsAt')) data.startsAt = dateValue(payload.startsAt);
    if (has('expiresAt')) data.expiresAt = dateValue(payload.expiresAt);
    if (has('active')) data.active = Boolean(payload.active);
  }

  if (kind === 'challenge') {
    if (has('key') || !existing) data.key = keyValue(payload.key ?? existing?.key ?? '');
    if (has('name') || !existing) {
      data.name = text(payload.name ?? existing?.name, 100);
      if (!data.name) throw fail('Le nom est requis.');
    }
    if (has('description')) data.description = text(payload.description, 300);
    if (has('icon')) data.icon = text(payload.icon, 16) || '🏆';
    if (has('scope')) {
      data.scope = text(payload.scope, 20);
      if (!SCOPES.includes(data.scope)) throw fail('Portée de défi invalide.');
    }
    if (has('objectiveType') || !existing) {
      data.objectiveType = text(payload.objectiveType ?? existing?.objectiveType, 30);
      if (!CHALLENGE_OBJECTIVES.includes(data.objectiveType)) throw fail('Objectif de défi invalide.');
    }
    if (has('target') || !existing) data.target = integer(payload.target ?? existing?.target, { min: 1, max: 10000, fallback: 1 });
    if (has('rewardPoints') || !existing) {
      data.rewardPoints = integer(payload.rewardPoints ?? existing?.rewardPoints, { min: 1, max: 10000, fallback: 1 });
    }
    if (has('companyId')) data.companyId = payload.companyId || null;
    if (has('city')) data.city = text(payload.city, 100);
    if (has('neighborhood')) data.neighborhood = text(payload.neighborhood, 100);
    if (has('startsAt')) data.startsAt = dateValue(payload.startsAt);
    if (has('expiresAt')) data.expiresAt = dateValue(payload.expiresAt);
    if (has('active')) data.active = Boolean(payload.active);
  }

  if (kind === 'bonus') {
    if (has('key') || !existing) data.key = keyValue(payload.key ?? existing?.key ?? '');
    if (has('name') || !existing) {
      data.name = text(payload.name ?? existing?.name, 80);
      if (!data.name) throw fail('Le nom est requis.');
    }
    if (has('description')) data.description = text(payload.description, 300);
    if (has('icon')) data.icon = text(payload.icon, 16) || '🔥';
    if (has('threshold') || !existing) data.threshold = integer(payload.threshold ?? existing?.threshold, { min: 1, max: 3650, fallback: 7 });
    if (has('points') || !existing) data.points = integer(payload.points ?? existing?.points, { min: 1, max: 10000, fallback: 50 });
    if (has('sortOrder')) data.sortOrder = integer(payload.sortOrder, { min: 0, max: 9999, fallback: 0 });
    if (has('active')) data.active = Boolean(payload.active);
  }

  if (kind === 'season') {
    if (has('key') || !existing) data.key = keyValue(payload.key ?? existing?.key ?? '');
    if (has('name') || !existing) {
      data.name = text(payload.name ?? existing?.name, 80);
      if (!data.name) throw fail('Le nom est requis.');
    }
    if (has('description')) data.description = text(payload.description, 300);
    if (has('startsAt') || !existing) {
      data.startsAt = dateValue(payload.startsAt ?? existing?.startsAt);
      if (!data.startsAt) throw fail('La date de début est requise.');
    }
    if (has('endsAt') || !existing) {
      data.endsAt = dateValue(payload.endsAt ?? existing?.endsAt);
      if (!data.endsAt) throw fail('La date de fin est requise.');
    }
    if (has('rewardMultiplier')) data.rewardMultiplier = integer(payload.rewardMultiplier, { min: 1, max: 5, fallback: 1 });
    if (has('active')) data.active = Boolean(payload.active);
  }

  return data;
}

function assertDates(data, existing) {
  const start = data.startsAt ?? existing?.startsAt;
  const end = data.endsAt ?? data.expiresAt ?? existing?.endsAt ?? existing?.expiresAt;
  if (start && end && new Date(end).getTime() <= new Date(start).getTime()) throw fail('La date de fin doit être après la date de début.');
}

function createGamificationAdminService({
  models = MODEL_BY_KIND,
  configService = gamificationConfigService,
  userGamification = UserGamification,
  now = () => new Date(),
} = {}) {
  async function ensureDefaults() {
    return configService.ensureDefaults();
  }

  async function listAll() {
    const [levels, badges, missions, challenges, seasons, bonuses] = await Promise.all([
      models.level.find({}).sort({ threshold: 1, rank: 1 }).lean(),
      models.badge.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
      models.mission.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
      models.challenge.find({}).sort({ createdAt: -1 }).lean(),
      models.season.find({}).sort({ startsAt: -1 }).lean(),
      models.bonus.find({}).sort({ threshold: 1 }).lean(),
    ]);
    return {
      levels, badges, missions, challenges, seasons, bonuses,
      counts: {
        levels: levels.length, badges: badges.length, missions: missions.length,
        challenges: challenges.length, seasons: seasons.length, bonuses: bonuses.length,
      },
    };
  }

  async function getOverview() {
    const today = now().toISOString().slice(0, 10);
    const [participants, badgeAggregation, missionAggregation, activeToday] = await Promise.all([
      userGamification.countDocuments({}),
      userGamification.aggregate([
        { $project: { count: { $size: { $ifNull: ['$badges', []] } } } },
        { $group: { _id: null, total: { $sum: '$count' } } },
      ]),
      userGamification.aggregate([
        { $project: { count: { $size: { $ifNull: ['$claimedMissions', []] } } } },
        { $group: { _id: null, total: { $sum: '$count' } } },
      ]),
      userGamification.countDocuments({ 'streak.lastActiveDay': today }),
    ]);
    return {
      participants: Number(participants || 0),
      badgesEarned: Number(badgeAggregation?.[0]?.total || 0),
      missionsCompleted: Number(missionAggregation?.[0]?.total || 0),
      activeToday: Number(activeToday || 0),
    };
  }

  async function create(kind, payload) {
    if (!KINDS.includes(kind)) throw fail('Type de configuration invalide.');
    const model = models[kind];
    const data = normalizeByKind(kind, payload, null);
    assertDates(data, null);
    if (kind === 'challenge' && (data.scope || 'personal') === 'merchant' && !data.companyId) {
      throw fail('Un défi commerçant doit cibler une entreprise.');
    }
    if (await model.findOne({ key: data.key }).lean()) throw fail('Cette clé existe déjà.', 409);
    if (kind === 'level') {
      if (!Object.hasOwn(payload, 'rank')) data.rank = (await model.countDocuments({})) + 1;
      if (await model.findOne({ threshold: data.threshold }).lean()) throw fail('Ce seuil existe déjà.', 409);
      if (await model.findOne({ rank: data.rank }).lean()) throw fail('Ce rang existe déjà.', 409);
    }
    const created = await model.create(data);
    return created?.toObject ? created.toObject() : created;
  }

  async function update(kind, id, payload) {
    if (!KINDS.includes(kind)) throw fail('Type de configuration invalide.');
    const model = models[kind];
    const existing = await model.findById(id);
    if (!existing) throw fail('Configuration introuvable.', 404);
    const data = normalizeByKind(kind, payload, existing);
    assertDates(data, existing);
    const scope = data.scope ?? existing.scope;
    const companyId = data.companyId ?? existing.companyId;
    if (kind === 'challenge' && scope === 'merchant' && !companyId) {
      throw fail('Un défi commerçant doit cibler une entreprise.');
    }
    if (data.key && data.key !== existing.key && await model.findOne({ key: data.key, _id: { $ne: existing._id } }).lean()) {
      throw fail('Cette clé existe déjà.', 409);
    }
    if (kind === 'level') {
      if (data.threshold != null && await model.findOne({ threshold: data.threshold, _id: { $ne: existing._id } }).lean()) {
        throw fail('Ce seuil existe déjà.', 409);
      }
      if (data.rank != null && await model.findOne({ rank: data.rank, _id: { $ne: existing._id } }).lean()) {
        throw fail('Ce rang existe déjà.', 409);
      }
    }
    Object.assign(existing, data);
    await existing.save();
    return existing?.toObject ? existing.toObject() : existing;
  }

  async function remove(kind, id) {
    if (!KINDS.includes(kind)) throw fail('Type de configuration invalide.');
    const model = models[kind];
    const existing = await model.findById(id);
    if (!existing) throw fail('Configuration introuvable.', 404);
    if (kind === 'level') {
      const activeCount = await model.countDocuments({ active: true });
      if (existing.active !== false && activeCount <= 1) throw fail('Le dernier niveau actif ne peut pas être supprimé.', 400);
    }
    await model.deleteOne({ _id: existing._id });
    return { _id: existing._id, key: existing.key };
  }

  return { ensureDefaults, listAll, getOverview, create, update, remove };
}

const gamificationAdminService = createGamificationAdminService();

module.exports = {
  createGamificationAdminService,
  gamificationAdminService,
  KINDS,
  normalizeByKind,
};
