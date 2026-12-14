'use strict';

function money(minor, currency = 'USD') {
  const value = Number(minor) || 0;
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(value / 100);
  } catch {
    return `${(value / 100).toFixed(2)} ${currency}`;
  }
}

function formatPercent(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'non disponible';
  return `${Number(value).toFixed(1).replace('.', ',')} %`;
}

function proposal(label, action, reason) {
  return { label, action, reason, executable: false, requiresConfirmation: true };
}

function adminResponse(question, overview = {}, health = {}) {
  const kpis = overview.kpis || {};
  const text = String(question || '').toLowerCase();
  const evidence = [
    { label: 'Revenu de la période', value: money(kpis.revenueMinor), source: 'sales_orders + appointments' },
    { label: 'Croissance du revenu', value: formatPercent(kpis.revenueGrowthPercent), source: 'période précédente' },
    { label: 'MRR', value: money(kpis.mrrMinor), source: 'abonnements actifs' },
    { label: 'Clients actifs mensuels', value: String(kpis.mau || 0), source: 'users.lastActiveAt' },
    { label: 'Rétention', value: formatPercent(kpis.retentionRate), source: 'commandes payées' },
  ];
  if (/campagne|marketing|growth/.test(text)) {
    return {
      answer: `Les campagnes récentes ont atteint ${kpis.campaignReach || 0} destinataires. Le ROI financier n’est pas calculable, car le revenu attribué à chaque campagne n’est pas stocké.`,
      why: 'Le système enregistre les envois, les échecs et la portée. Il ne relie pas encore une commande à une campagne.',
      evidence: evidence.slice(0, 4),
      proposals: [
        proposal('Ouvrir les campagnes Growth', 'open_growth', 'Comparer la portée et les échecs.'),
        proposal('Créer une campagne de réactivation', 'create_campaign', 'Nécessite une validation du commerçant.'),
      ],
      requiresConfirmation: true,
      autoExecute: false,
    };
  }
  if (/santé|score|risque/.test(text)) {
    return {
      answer: `Le score de santé de la plateforme est ${health.score ?? 'non disponible'}/100 (${health.grade?.label || 'non calculé'}). La priorité est : ${health.priorities?.[0]?.key || 'données insuffisantes'}.`,
      why: health.explanation || 'Le score combine croissance, rétention, monétisation, engagement et acquisition.',
      evidence: (health.factors || []).map((row) => ({ label: row.key, value: `${row.value}/100`, source: 'enterprise_health' })),
      proposals: (health.suggestions || []).map((row) => proposal(row.text, `fix_${row.factor}`, 'Action à valider par un administrateur.')),
      requiresConfirmation: true,
      autoExecute: false,
    };
  }
  if (/gold|fidèle|segment/.test(text)) {
    return {
      answer: 'Le revenu par segment Gold n’est pas mesuré de façon fiable dans les données actuelles. Je ne peux pas confirmer un écart de revenu entre les clients Gold et les autres.',
      why: 'Les segments existent, mais aucune table ne relie chaque commande au segment du client au moment de l’achat.',
      evidence: [{ label: 'Sources vérifiées', value: 'users, orders, subscriptions', source: 'enterprise_metrics' }],
      proposals: [proposal('Ajouter l’attribution du segment aux commandes', 'enable_segment_attribution', 'Nécessite une modification du modèle de commande.')],
      requiresConfirmation: true,
      autoExecute: false,
    };
  }
  const growth = kpis.revenueGrowthPercent;
  const direction = growth === null ? 'La croissance ne peut pas être comparée.' : growth < 0
    ? `Le revenu baisse de ${formatPercent(Math.abs(growth))} par rapport à la période précédente.`
    : `Le revenu progresse de ${formatPercent(growth)} par rapport à la période précédente.`;
  return {
    answer: `${direction} ${kpis.paidOrders || 0} commandes payées et ${kpis.newCustomers || 0} nouveaux clients sur la période.`,
    why: 'Comparaison des commandes payées et des rendez-vous encaissés avec la période précédente de même durée.',
    evidence,
    proposals: [
      proposal('Examiner les commerces en baisse', 'open_businesses', 'Identifier les commerces à aider en priorité.'),
      proposal('Préparer une action de rétention', 'prepare_retention', 'Aucune action ne sera envoyée sans confirmation.'),
    ],
    requiresConfirmation: true,
    autoExecute: false,
  };
}

function merchantResponse(question, merchant = {}) {
  const metrics = merchant.metrics || {};
  const insights = Array.isArray(merchant.insights) ? merchant.insights : [];
  const topInsight = insights[0];
  const text = String(question || '').toLowerCase();
  if (/récompense|reward/.test(text)) {
    const reward = (merchant.effectiveRewards || [])[0];
    return {
      answer: reward ? `La récompense « ${reward.title} » a été utilisée ${reward.redeemed} fois.` : 'Aucune récompense utilisée n’est disponible pour conclure.',
      why: reward ? 'Classement par utilisations confirmées.' : 'Les récompenses sans utilisation ne permettent pas de mesurer l’intérêt.',
      evidence: reward ? [{ label: 'Utilisations', value: String(reward.redeemed), source: 'rewards' }] : [],
      proposals: [proposal('Comparer les récompenses', 'open_rewards', 'Vérifier le taux d’utilisation avant de remplacer une offre.')],
      requiresConfirmation: true,
      autoExecute: false,
    };
  }
  if (/campagne|client|inactif/.test(text)) {
    return {
      answer: metrics.lostCustomers > 0
        ? `${metrics.lostCustomers} client(s) n’ont pas commandé depuis plus de 90 jours.`
        : 'Aucun client inactif n’est détecté avec les données actuelles.',
      why: 'Dernière commande payée et date de création du client.',
      evidence: [
        { label: 'Clients perdus', value: String(metrics.lostCustomers || 0), source: 'customers + orders' },
        { label: 'Clients fidèles', value: String(metrics.loyalCustomers || 0), source: 'orders' },
      ],
      proposals: [proposal('Préparer une campagne de réactivation', 'create_campaign', 'Le commerçant doit approuver le message et l’audience.')],
      requiresConfirmation: true,
      autoExecute: false,
    };
  }
  return {
    answer: topInsight?.title || 'Les données ne suffisent pas encore pour une recommandation fiable.',
    why: topInsight?.body || 'Ajoutez des commandes, des rendez-vous ou des récompenses.',
    evidence: [
      { label: 'Revenu 30 jours', value: money(metrics.revenueMinor), source: 'orders' },
      { label: 'Panier moyen', value: money(metrics.averageBasketMinor), source: 'orders' },
      { label: 'Clients', value: String(metrics.customers || 0), source: 'customers' },
    ],
    proposals: [proposal('Ouvrir les insights', 'open_insights', 'Aucune action automatique.')],
    requiresConfirmation: true,
    autoExecute: false,
  };
}

function customerResponse(question, customer = {}) {
  const text = String(question || '').toLowerCase();
  const summary = customer.summary || {};
  if (/départ|churn|risque/.test(text)) {
    return {
      answer: `Votre probabilité de départ estimée est ${formatPercent(summary.churnProbability)}.`,
      why: 'Estimation basée sur la récence de votre dernière commande et votre activité. Ce n’est pas une décision.',
      evidence: [{ label: 'Dernière activité', value: customer.lastActivityAt || 'aucune', source: 'orders + rewards' }],
      proposals: [proposal('Voir mes avantages', 'open_rewards', 'Vous choisissez ce que vous voulez utiliser.')],
      requiresConfirmation: true,
      autoExecute: false,
    };
  }
  return {
    answer: `Votre score d’engagement est ${summary.engagementScore ?? 0}/100. Votre valeur cumulée est ${money(summary.lifetimeValueMinor)}.`,
    why: 'Calcul basé sur vos commandes, rendez-vous, récompenses et badges.',
    evidence: [
      { label: 'Commandes', value: String(summary.orders || 0), source: 'orders' },
      { label: 'Récompenses', value: String(summary.rewardsUsed || 0), source: 'rewards' },
      { label: 'Badges', value: String(summary.badges || 0), source: 'gamification' },
    ],
    proposals: [proposal('Voir mes objectifs', 'open_goals', 'Aucune action automatique.')],
    requiresConfirmation: true,
    autoExecute: false,
  };
}

function buildCopilotResponse({ role = 'admin', question = '', overview = {}, health = {}, merchant = {}, customer = {} } = {}) {
  const normalizedRole = ['admin', 'merchant', 'customer'].includes(role) ? role : 'admin';
  const response = normalizedRole === 'merchant'
    ? merchantResponse(question, merchant)
    : normalizedRole === 'customer'
      ? customerResponse(question, customer)
      : adminResponse(question, overview, health);
  return {
    version: 1,
    role: normalizedRole,
    generatedAt: new Date(),
    question: String(question || '').slice(0, 500),
    ...response,
    privacy: 'Réponse calculée sur des agrégats. Aucune action n’est exécutée automatiquement.',
  };
}

module.exports = {
  adminResponse,
  buildCopilotResponse,
  customerResponse,
  merchantResponse,
  money,
};
