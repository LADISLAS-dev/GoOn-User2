'use strict';

const WEIGHTS = {
  growth: 25,
  retention: 25,
  monetization: 15,
  engagement: 20,
  acquisition: 15,
};

function clamp(value, min = 0, max = 100) {
  return Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : 0));
}

function gradeFor(score) {
  if (score >= 80) return { key: 'excellent', label: 'Excellent' };
  if (score >= 60) return { key: 'good', label: 'Solide' };
  if (score >= 40) return { key: 'watch', label: 'À surveiller' };
  return { key: 'critical', label: 'Critique' };
}

function buildPlatformHealth(input = {}) {
  const factors = Object.entries(WEIGHTS).map(([key, weight]) => {
    const value = Math.round(clamp(input[key]));
    return { key, value, weight, contribution: Math.round((value * weight) / 100 * 10) / 10 };
  });
  const score = Math.round(factors.reduce((sum, row) => sum + row.contribution, 0));
  const priorities = [...factors].sort((left, right) => left.value - right.value).slice(0, 3);
  const suggestions = priorities.map((row) => {
    const copy = {
      growth: 'Relancer les commerces sans vente récente et suivre les revenus chaque semaine.',
      retention: 'Cibler les clients à risque avec une campagne de réactivation contrôlée.',
      monetization: 'Vérifier les abonnements en retard et proposer une offre adaptée.',
      engagement: 'Analyser les jours actifs et envoyer des rappels aux comptes inactifs.',
      acquisition: 'Renforcer l’acquisition locale et mesurer la conversion des nouveaux comptes.',
    };
    return { factor: row.key, value: row.value, text: copy[row.key] };
  });
  return {
    scope: 'platform',
    score,
    grade: gradeFor(score),
    factors,
    priorities,
    suggestions,
    explanation: `Score calculé avec ${Object.values(WEIGHTS).reduce((sum, value) => sum + value, 0)} points de poids : croissance, rétention, monétisation, engagement et acquisition.`,
  };
}

function healthFromMetrics({ healthScore = 0, revenueChangePercent = 0, repeatCustomers = 0, totalCustomers = 0, conversionRate = 0, averageRating = null, activeOffers = 0, rewardsUsed = 0 } = {}) {
  const retention = totalCustomers ? (Number(repeatCustomers) / Number(totalCustomers)) * 100 : 0;
  const reviews = averageRating == null ? 0 : (Number(averageRating) / 5) * 100;
  const rewards = activeOffers > 0 ? 100 : rewardsUsed > 0 ? 50 : 0;
  const score = Math.round(clamp(
    clamp(50 + Number(revenueChangePercent || 0)) * 0.25
    + clamp(retention) * 0.25
    + clamp(conversionRate) * 0.2
    + clamp(reviews) * 0.15
    + rewards * 0.15,
  ));
  const finalScore = healthScore == null ? score : Math.max(0, Math.min(100, Math.round(Number(healthScore) || score)));
  const factors = [
    { key: 'growth', value: Math.round(clamp(50 + Number(revenueChangePercent || 0))) },
    { key: 'retention', value: Math.round(clamp(retention)) },
    { key: 'conversion', value: Math.round(clamp(conversionRate)) },
    { key: 'satisfaction', value: Math.round(clamp(reviews)) },
    { key: 'rewards', value: Math.round(clamp(rewards)) },
  ];
  return {
    scope: 'merchant',
    score: finalScore,
    grade: gradeFor(finalScore),
    factors,
    priorities: [...factors].sort((left, right) => left.value - right.value).slice(0, 3),
    explanation: 'Score basé sur la croissance, la rétention, la conversion, la satisfaction et l’usage des récompenses.',
  };
}

function buildCampaignHealth(stats = {}) {
  const targeted = Math.max(0, Number(stats.targeted) || 0);
  const sent = Math.max(0, Number(stats.sent) || 0);
  const failed = Math.max(0, Number(stats.failed) || 0);
  const delivery = sent + failed ? (sent / (sent + failed)) * 100 : 0;
  const coverage = targeted ? Math.min(100, (sent / targeted) * 100) : 0;
  const score = Math.round(clamp(coverage * 0.5 + delivery * 0.5));
  return {
    scope: 'campaign',
    score,
    grade: gradeFor(score),
    factors: [
      { key: 'coverage', value: Math.round(coverage), weight: 50 },
      { key: 'delivery', value: Math.round(delivery), weight: 50 },
    ],
    explanation: 'Score d’une campagne basé sur la couverture de l’audience et le taux de livraison. Le revenu attribué n’est pas mesuré.',
  };
}

function buildRewardHealth({ redeemed = 0, capacity = null, active = true } = {}) {
  const rated = capacity ? Math.min(100, (Number(redeemed) / Number(capacity)) * 100) : (Number(redeemed) > 0 ? 70 : 0);
  const score = Math.round(clamp((active ? 20 : 0) + rated * 0.8));
  return {
    scope: 'reward',
    score,
    grade: gradeFor(score),
    factors: [{ key: 'redemption', value: Math.round(rated), weight: 80 }, { key: 'active', value: active ? 100 : 0, weight: 20 }],
    explanation: 'Score d’une récompense basé sur son activation et son taux d’utilisation. Aucun coût unitaire n’est disponible.',
  };
}

function buildAiHealth({ acceptanceRate = 0, errors = 0, completedJobs = 0 } = {}) {
  const reliability = completedJobs + errors ? (completedJobs / (completedJobs + errors)) * 100 : 0;
  const score = Math.round(clamp(Number(acceptanceRate || 0) * 0.6 + reliability * 0.4));
  return {
    scope: 'ai',
    score,
    grade: gradeFor(score),
    factors: [
      { key: 'acceptance', value: Math.round(clamp(acceptanceRate)), weight: 60 },
      { key: 'reliability', value: Math.round(clamp(reliability)), weight: 40 },
    ],
    explanation: 'Score IA basé sur l’acceptation des recommandations et la fiabilité des jobs. Aucun revenu attribué n’est utilisé.',
  };
}

module.exports = {
  WEIGHTS,
  buildAiHealth,
  buildCampaignHealth,
  buildPlatformHealth,
  buildRewardHealth,
  clamp,
  gradeFor,
  healthFromMetrics,
};
