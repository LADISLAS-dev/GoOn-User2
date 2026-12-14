'use strict';

const GamificationLevel = require('../models/GamificationLevel');
const GamificationBadge = require('../models/GamificationBadge');
const GamificationMission = require('../models/GamificationMission');
const GamificationChallenge = require('../models/GamificationChallenge');
const GamificationSeason = require('../models/GamificationSeason');
const GamificationBonus = require('../models/GamificationBonus');

const DEFAULT_LEVELS = [
  { key: 'explorer', name: 'Explorer', icon: '🌱', color: '#16a34a', rank: 1, threshold: 0, benefits: ['Accès aux missions quotidiennes'] },
  { key: 'bronze', name: 'Bronze', icon: '🥉', color: '#b45309', rank: 2, threshold: 500, benefits: ['Badge Bronze', 'Accès aux défis personnels'] },
  { key: 'silver', name: 'Silver', icon: '🥈', color: '#64748b', rank: 3, threshold: 2000, benefits: ['Badge Silver', 'Défis de quartier'] },
  { key: 'gold', name: 'Gold', icon: '🥇', color: '#d97706', rank: 4, threshold: 5000, benefits: ['Badge Gold', 'Offres partenaires anticipées'] },
  { key: 'platinum', name: 'Platinum', icon: '💎', color: '#7c3aed', rank: 5, threshold: 10000, benefits: ['Badge Platinum', 'Accès prioritaire aux récompenses limitées'] },
  { key: 'diamond', name: 'Diamond', icon: '👑', color: '#0891b2', rank: 6, threshold: 25000, benefits: ['Badge Diamond', 'Reconnaissance VIP GoOn'] },
];

const DEFAULT_BADGES = [
  { key: 'first_purchase', name: 'Premier achat', description: 'Une première commande payée.', icon: '🛍️', rarity: 'common', condition: { type: 'orders', target: 1 }, pointsReward: 25, sortOrder: 1 },
  { key: 'first_review', name: 'Premier avis', description: 'Un premier avis publié.', icon: '⭐', rarity: 'common', condition: { type: 'reviews', target: 1 }, pointsReward: 15, sortOrder: 2 },
  { key: 'first_referral', name: 'Premier parrainage', description: 'Un premier ami parrainé.', icon: '🤝', rarity: 'rare', condition: { type: 'referrals', target: 1 }, pointsReward: 100, sortOrder: 3 },
  { key: 'visits_10', name: '10 visites', description: 'Dix commerces visités.', icon: '📍', rarity: 'common', condition: { type: 'visits', target: 10 }, pointsReward: 20, sortOrder: 4 },
  { key: 'visits_50', name: '50 visites', description: 'Cinquante commerces visités.', icon: '🗺️', rarity: 'rare', condition: { type: 'visits', target: 50 }, pointsReward: 75, sortOrder: 5 },
  { key: 'visits_100', name: '100 visites', description: 'Cent commerces visités.', icon: '🧭', rarity: 'epic', condition: { type: 'visits', target: 100 }, pointsReward: 150, sortOrder: 6 },
  { key: 'loyal_customer', name: 'Client fidèle', description: 'Dix commandes confirmées.', icon: '💛', rarity: 'rare', condition: { type: 'orders', target: 10 }, pointsReward: 80, sortOrder: 7 },
  { key: 'explorer', name: 'Explorateur', description: 'Cinq catégories de commerces découvertes.', icon: '🧭', rarity: 'rare', condition: { type: 'categories', target: 5 }, pointsReward: 60, sortOrder: 8 },
  { key: 'top_contributor', name: 'Top contributeur', description: 'Vingt avis publiés.', icon: '✍️', rarity: 'epic', condition: { type: 'reviews', target: 20 }, pointsReward: 120, sortOrder: 9 },
  { key: 'local_supporter', name: 'Supporter local', description: 'Cinq commerces suivis.', icon: '🏘️', rarity: 'common', condition: { type: 'follows', target: 5 }, pointsReward: 30, sortOrder: 10 },
  { key: 'reward_user', name: 'Utilisateur récompensé', description: 'Une récompense utilisée en boutique.', icon: '🎁', rarity: 'common', condition: { type: 'rewards_used', target: 1 }, pointsReward: 20, sortOrder: 11 },
  { key: 'streak_7', name: 'Série 7 jours', description: 'Sept jours actifs.', icon: '🔥', rarity: 'common', condition: { type: 'streak_days', target: 7 }, pointsReward: 50, sortOrder: 12 },
  { key: 'streak_30', name: 'Série 30 jours', description: 'Trente jours actifs.', icon: '🔥', rarity: 'rare', condition: { type: 'streak_days', target: 30 }, pointsReward: 150, sortOrder: 13 },
  { key: 'streak_100', name: 'Série 100 jours', description: 'Cent jours actifs.', icon: '🌋', rarity: 'legendary', condition: { type: 'streak_days', target: 100 }, pointsReward: 500, sortOrder: 14 },
  { key: 'mission_master', name: 'Maître des missions', description: 'Dix missions terminées.', icon: '🎖️', rarity: 'epic', condition: { type: 'missions', target: 10 }, pointsReward: 100, sortOrder: 15 },
];

const DEFAULT_MISSIONS = [
  { key: 'daily_visit', name: 'Découvrir un commerce', description: 'Visitez un commerce aujourd’hui.', icon: '📍', period: 'daily', objective: { type: 'visits', target: 1 }, rewardPoints: 10, sortOrder: 1 },
  { key: 'daily_review', name: 'Laisser un avis', description: 'Publiez un avis aujourd’hui.', icon: '✍️', period: 'daily', objective: { type: 'reviews', target: 1 }, rewardPoints: 20, sortOrder: 2 },
  { key: 'weekly_visits', name: 'Visiter 3 commerces', description: 'Visitez trois commerces cette semaine.', icon: '🗺️', period: 'weekly', objective: { type: 'visits', target: 3 }, rewardPoints: 50, sortOrder: 3 },
  { key: 'weekly_reward', name: 'Utiliser une récompense', description: 'Utilisez une récompense cette semaine.', icon: '🎁', period: 'weekly', objective: { type: 'rewards_used', target: 1 }, rewardPoints: 40, sortOrder: 4 },
  { key: 'monthly_reviews', name: 'Trois avis ce mois', description: 'Publiez trois avis ce mois-ci.', icon: '⭐', period: 'monthly', objective: { type: 'reviews', target: 3 }, rewardPoints: 80, sortOrder: 5 },
  { key: 'monthly_categories', name: 'Nouvelles catégories', description: 'Découvrez deux catégories ce mois-ci.', icon: '🧭', period: 'monthly', objective: { type: 'categories', target: 2 }, rewardPoints: 100, sortOrder: 6 },
  { key: 'profile_complete', name: 'Compléter le profil', description: 'Ajoutez un nom et une photo.', icon: '👤', period: 'monthly', objective: { type: 'profile_complete', target: 1 }, rewardPoints: 30, sortOrder: 7 },
  { key: 'seasonal_explorer', name: 'Explorateur de saison', description: 'Visitez dix commerces pendant la saison.', icon: '🏅', period: 'seasonal', objective: { type: 'visits', target: 10 }, rewardPoints: 300, sortOrder: 8 },
];

const DEFAULT_BONUSES = [
  { key: 'streak_7', name: 'Série de 7 jours', description: 'Bonus pour sept jours actifs.', icon: '🔥', threshold: 7, points: 50, sortOrder: 1 },
  { key: 'streak_30', name: 'Série de 30 jours', description: 'Bonus pour trente jours actifs.', icon: '🔥', threshold: 30, points: 200, sortOrder: 2 },
  { key: 'streak_100', name: 'Série de 100 jours', description: 'Bonus pour cent jours actifs.', icon: '🌋', threshold: 100, points: 500, sortOrder: 3 },
];

const DEFAULT_CHALLENGES = [
  { key: 'discover_5_monthly', name: 'Découvrir 5 nouveaux commerces', description: 'Visitez cinq commerces ce mois-ci.', icon: '🏆', scope: 'personal', objectiveType: 'new_businesses', target: 5, rewardPoints: 150 },
  { key: 'review_3_monthly', name: 'Trois avis ce mois', description: 'Publiez trois avis ce mois-ci.', icon: '✍️', scope: 'personal', objectiveType: 'reviews', target: 3, rewardPoints: 90 },
];

function currentSeasonRange(now = new Date()) {
  const year = now.getUTCFullYear();
  const quarter = Math.floor(now.getUTCMonth() / 3);
  const start = new Date(Date.UTC(year, quarter * 3, 1));
  const end = new Date(Date.UTC(year, quarter * 3 + 3, 1));
  return { key: `season-${year}-q${quarter + 1}`, startsAt: start, endsAt: new Date(end.getTime() - 1) };
}

function createGamificationConfigService({
  levels = GamificationLevel,
  badges = GamificationBadge,
  missions = GamificationMission,
  challenges = GamificationChallenge,
  seasons = GamificationSeason,
  bonuses = GamificationBonus,
  now = () => new Date(),
} = {}) {
  async function ensureDefaults() {
    const season = currentSeasonRange(now());
    await Promise.all([
      levels.bulkWrite(DEFAULT_LEVELS.map((row) => ({
        updateOne: { filter: { key: row.key }, update: { $setOnInsert: row }, upsert: true },
      }))),
      badges.bulkWrite(DEFAULT_BADGES.map((row) => ({
        updateOne: { filter: { key: row.key }, update: { $setOnInsert: row }, upsert: true },
      }))),
      missions.bulkWrite(DEFAULT_MISSIONS.map((row) => ({
        updateOne: { filter: { key: row.key }, update: { $setOnInsert: row }, upsert: true },
      }))),
      challenges.bulkWrite(DEFAULT_CHALLENGES.map((row) => ({
        updateOne: { filter: { key: row.key }, update: { $setOnInsert: row }, upsert: true },
      }))),
      bonuses.bulkWrite(DEFAULT_BONUSES.map((row) => ({
        updateOne: { filter: { key: row.key }, update: { $setOnInsert: row }, upsert: true },
      }))),
      seasons.updateOne(
        { key: season.key },
        { $setOnInsert: { key: season.key, name: `Saison ${season.key.slice(-4).toUpperCase()}`, startsAt: season.startsAt, endsAt: season.endsAt, active: true, rewardMultiplier: 1 } },
        { upsert: true },
      ),
    ]).catch((error) => {
      if (error?.code !== 11000) throw error;
    });
  }

  async function getActiveLevels() {
    return levels.find({ active: true }).sort({ threshold: 1, rank: 1 }).lean();
  }

  async function getActiveBadges() {
    return badges.find({ active: true }).sort({ sortOrder: 1, name: 1 }).lean();
  }

  async function getActiveMissions() {
    return missions.find({ active: true }).sort({ sortOrder: 1, name: 1 }).lean();
  }

  async function getActiveChallenges() {
    return challenges.find({ active: true }).sort({ createdAt: -1 }).lean();
  }

  async function getActiveBonuses() {
    return bonuses.find({ active: true }).sort({ threshold: 1 }).lean();
  }

  async function getCurrentSeason(at = now()) {
    const season = await seasons.findOne({ active: true, startsAt: { $lte: at }, endsAt: { $gte: at } }).sort({ startsAt: -1 }).lean();
    if (season) return season;
    const range = currentSeasonRange(at);
    return { key: range.key, name: `Saison ${range.key.slice(-4).toUpperCase()}`, startsAt: range.startsAt, endsAt: range.endsAt, rewardMultiplier: 1 };
  }

  return { ensureDefaults, getActiveLevels, getActiveBadges, getActiveMissions, getActiveChallenges, getActiveBonuses, getCurrentSeason };
}

const gamificationConfigService = createGamificationConfigService();

module.exports = {
  createGamificationConfigService,
  gamificationConfigService,
  currentSeasonRange,
  DEFAULT_LEVELS,
  DEFAULT_BADGES,
  DEFAULT_MISSIONS,
  DEFAULT_CHALLENGES,
  DEFAULT_BONUSES,
};
