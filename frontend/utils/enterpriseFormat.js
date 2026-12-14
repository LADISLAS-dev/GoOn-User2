const NUMBER_FORMATTER = new Intl.NumberFormat('fr-FR');

export function clampPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, number));
}

export function goalPercent(goal = {}) {
  if (!goal || typeof goal !== 'object') return 0;
  const target = Number(goal.targetValue);
  const current = Number(goal.currentValue);
  if (!Number.isFinite(target) || target <= 0 || !Number.isFinite(current)) return 0;
  return Math.round(clampPercent((current / target) * 100) * 10) / 10;
}

export function formatMoneyMinor(value, currency = 'USD') {
  const minor = Number(value);
  if (!Number.isFinite(minor)) return '—';
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(minor / 100);
  } catch (_) {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

export function formatNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? NUMBER_FORMATTER.format(number) : '0';
}

export function formatShortDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch (_) {
    return date.toISOString().slice(0, 10);
  }
}

export function timelineTitle(entry = {}) {
  const type = String(entry.type || '');
  const labels = {
    order: 'Commande',
    appointment: 'Rendez-vous',
    reward: 'Récompense',
    badge: 'Badge',
    ticket: 'Support',
  };
  const label = labels[type] || 'Activité';
  const title = String(entry.title || '').trim();
  return title ? `${label} · ${title}` : label;
}

export function segmentLabel(segment) {
  const labels = {
    champion: 'Champion',
    loyal: 'Fidèle',
    regular: 'Régulier',
    at_risk: 'À reconquérir',
    new: 'Nouveau',
  };
  return labels[String(segment || '')] || 'Client';
}

export function safeArray(value) {
  return Array.isArray(value) ? value : [];
}
