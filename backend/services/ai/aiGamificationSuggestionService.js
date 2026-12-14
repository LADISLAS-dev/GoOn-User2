'use strict';

const mongoose = require('mongoose');
const AIInsight = require('../../models/AIInsight');
const { merchantGamificationService } = require('../merchantGamificationService');

const FREQUENCY_DAYS = 7;

function buildSuggestionTemplates(summary = {}) {
  const suggestions = [];
  const engagementRate = Number(summary.engagementRate) || 0;
  const linked = Number(summary.linkedCustomers) || 0;
  const missions = Number(summary.missionsClaimed) || 0;
  const rewardsUsed = Number(summary.rewardsUsed) || 0;

  if (linked === 0 || engagementRate < 25) {
    suggestions.push({
      key: 'mission-first-visit',
      kind: 'mission',
      title: 'Mission : première visite',
      body: 'Proposez une mission simple aux clients qui n’ont pas encore interagi avec votre programme.',
      reason: `${linked} client(s) lié(s) au programme et ${engagementRate} % d’engagement.`,
      target: 1,
      rewardPoints: 20,
      confidence: 0.62,
    });
  }
  if (missions < Math.max(3, linked * 0.2)) {
    suggestions.push({
      key: 'mission-three-visits',
      kind: 'mission',
      title: 'Mission : 3 visites cette semaine',
      body: 'Une mission hebdomadaire courte peut augmenter la fréquence de visite sans lasser les clients.',
      reason: `${missions} mission(s) terminée(s) sur la période.`,
      target: 3,
      rewardPoints: 50,
      confidence: 0.6,
    });
  }
  if (rewardsUsed === 0) {
    suggestions.push({
      key: 'bonus-double-points',
      kind: 'bonus',
      title: 'Bonus : double points le week-end',
      body: 'Activez un bonus limité au week-end pour relancer l’utilisation des récompenses.',
      reason: 'Aucune récompense utilisée sur la période analysée.',
      target: 2,
      rewardPoints: 0,
      confidence: 0.58,
    });
  }
  suggestions.push({
    key: 'challenge-loyalty-week',
    kind: 'challenge',
    title: 'Défi : semaine fidélité',
    body: 'Deux commandes ou visites dans la semaine donnent un badge temporaire.',
    reason: `${summary.returnRate || 0} % de clients revenus sur la période.`,
    target: 2,
    rewardPoints: 80,
    confidence: 0.57,
  });
  suggestions.push({
    key: 'badge-regular-customer',
    kind: 'badge',
    title: 'Badge : client régulier',
    body: 'Récompensez les clients qui atteignent cinq interactions avec votre commerce.',
    reason: `${summary.badgesAwarded || 0} badge(s) attribué(s) sur la période.`,
    target: 5,
    rewardPoints: 0,
    confidence: 0.55,
  });
  const nextLevel = (summary.levels || []).find((level) => Number(level.count) === 0);
  if (nextLevel) {
    suggestions.push({
      key: `level-${nextLevel.key}`,
      kind: 'level',
      title: `Palier à promouvoir : ${nextLevel.name || nextLevel.key}`,
      body: 'Communiquez sur ce palier pour donner un objectif visible aux clients.',
      reason: 'Aucun client n’a encore atteint ce palier.',
      target: 1,
      rewardPoints: 0,
      confidence: 0.52,
    });
  }
  return suggestions.slice(0, 4);
}

async function buildGamificationSuggestions({ companyId } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
    throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
  }
  const now = new Date();
  const since = new Date(now.getTime() - FREQUENCY_DAYS * 24 * 60 * 60 * 1000);
  const recent = await AIInsight.find({
    companyId,
    moduleKey: 'gamification_suggestions',
    kind: 'gamification',
    computedAt: { $gte: since },
  }).sort({ computedAt: -1 }).limit(6).lean();
  if (recent.length) {
    return {
      frequencyLimited: true,
      nextRefreshAt: new Date(new Date(recent[0].computedAt).getTime() + FREQUENCY_DAYS * 24 * 60 * 60 * 1000),
      suggestions: recent.map((row) => ({
        key: row.key,
        kind: row.metric || 'suggestion',
        title: row.title,
        body: row.body,
        reason: row.explanation,
        confidence: row.confidence,
        dataSources: row.dataSources,
        expiresAt: row.expiresAt,
      })),
    };
  }

  const summary = await merchantGamificationService.getSummary(companyId, { days: 30 });
  const suggestions = buildSuggestionTemplates(summary);
  const expiresAt = new Date(now.getTime() + FREQUENCY_DAYS * 24 * 60 * 60 * 1000);
  const persisted = [];
  for (const suggestion of suggestions) {
    try {
      const row = await AIInsight.create({
        companyId,
        moduleKey: 'gamification_suggestions',
        kind: 'gamification',
        key: suggestion.key,
        title: suggestion.title,
        body: suggestion.body,
        severity: 'info',
        metric: suggestion.kind,
        value: suggestion.target,
        confidence: suggestion.confidence,
        dataSources: ['gamification', 'customers', 'orders'],
        explanation: suggestion.reason,
        computedAt: now,
        expiresAt,
      });
      persisted.push({
        key: row.key,
        kind: row.metric,
        title: row.title,
        body: row.body,
        reason: row.explanation,
        confidence: row.confidence,
        dataSources: row.dataSources,
        expiresAt: row.expiresAt,
      });
    } catch {
      // Keep the other suggestions if one write fails.
    }
  }
  return {
    frequencyLimited: false,
    nextRefreshAt: expiresAt,
    suggestions: persisted,
    summary: {
      linkedCustomers: summary.linkedCustomers,
      engagementRate: summary.engagementRate,
      returnRate: summary.returnRate,
      rewardsUsed: summary.rewardsUsed,
    },
  };
}

module.exports = { FREQUENCY_DAYS, buildGamificationSuggestions, buildSuggestionTemplates };
