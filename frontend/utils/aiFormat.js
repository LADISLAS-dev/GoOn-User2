export const AI_KIND_ORDER = ['business', 'restaurant', 'merchant', 'reward', 'promotion', 'product', 'event', 'service', 'trend'];

const KIND_LABELS = {
  business: { fr: 'Commerces', en: 'Businesses' },
  restaurant: { fr: 'Restaurants', en: 'Restaurants' },
  merchant: { fr: 'Nouveaux commerçants', en: 'New merchants' },
  reward: { fr: 'Récompenses', en: 'Rewards' },
  promotion: { fr: 'Promotions', en: 'Promotions' },
  product: { fr: 'Produits', en: 'Products' },
  event: { fr: 'Événements', en: 'Events' },
  service: { fr: 'Services', en: 'Services' },
  trend: { fr: 'Tendances', en: 'Trends' },
};

export function kindLabel(kind, isFrench = true) {
  const entry = KIND_LABELS[String(kind || '').toLowerCase()];
  if (!entry) return isFrench ? 'Suggestions' : 'Suggestions';
  return isFrench ? entry.fr : entry.en;
}

export function confidenceLabel(value, isFrench = true) {
  if (value === null || value === undefined || value === '') return isFrench ? 'Confiance inconnue' : 'Unknown confidence';
  const number = Number(value);
  if (!Number.isFinite(number)) return isFrench ? 'Confiance inconnue' : 'Unknown confidence';
  const percent = Math.round(Math.max(0, Math.min(1, number)) * 100);
  return isFrench ? `Confiance ${percent} %` : `Confidence ${percent}%`;
}

export function safeReason(item = {}) {
  const reason = String(item.reason || '').trim();
  if (reason) return reason.slice(0, 400);
  return 'Suggestion calculée à partir de votre activité GoOn.';
}

export function groupRecommendations(items = []) {
  const groups = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    const kind = String(item?.kind || '').toLowerCase();
    if (!kind) continue;
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(item);
  }
  return [...groups.entries()]
    .sort((left, right) => {
      const leftIndex = AI_KIND_ORDER.indexOf(left[0]);
      const rightIndex = AI_KIND_ORDER.indexOf(right[0]);
      return (leftIndex < 0 ? 99 : leftIndex) - (rightIndex < 0 ? 99 : rightIndex);
    })
    .map(([kind, rows]) => ({ kind, items: rows }));
}
