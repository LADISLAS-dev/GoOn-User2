export const PERIOD_ORDER = ['daily', 'weekly', 'monthly', 'seasonal'];

const PERIOD_LABELS = {
  daily: { fr: 'Quotidienne', en: 'Daily' },
  weekly: { fr: 'Hebdomadaire', en: 'Weekly' },
  monthly: { fr: 'Mensuelle', en: 'Monthly' },
  seasonal: { fr: 'Saisonnière', en: 'Seasonal' },
};

const RARITY_LABELS = {
  common: { fr: 'Commune', en: 'Common' },
  rare: { fr: 'Rare', en: 'Rare' },
  epic: { fr: 'Épique', en: 'Epic' },
  legendary: { fr: 'Légendaire', en: 'Legendary' },
};

export function clampPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}

export function pointsRemaining(lifetimePoints, nextThreshold) {
  const points = Number(lifetimePoints) || 0;
  const target = Number(nextThreshold);
  if (!Number.isFinite(target)) return 0;
  return Math.max(0, Math.round(target - points));
}

export function periodLabel(period, french = true) {
  const entry = PERIOD_LABELS[String(period || '').toLowerCase()];
  if (!entry) return french ? 'Mission' : 'Mission';
  return french ? entry.fr : entry.en;
}

export function rarityLabel(rarity, french = true) {
  const entry = RARITY_LABELS[String(rarity || '').toLowerCase()];
  if (!entry) return french ? 'Commune' : 'Common';
  return french ? entry.fr : entry.en;
}

export function missionProgress(mission = {}) {
  const target = Math.max(1, Number(mission?.objective?.target ?? mission?.target) || 1);
  const current = Math.max(0, Number(mission?.progress?.current ?? mission?.current) || 0);
  const percent = clampPercent(mission?.progress?.percent ?? (current / target) * 100);
  const complete = typeof mission?.progress?.complete === 'boolean' ? mission.progress.complete : current >= target;
  return { current: Math.min(current, target), rawCurrent: current, target, percent, complete };
}

export function challengeProgress(challenge = {}) {
  return missionProgress({ objective: { target: challenge.target }, progress: challenge.progress, current: challenge.current });
}

export function badgeState(badge = {}) {
  return {
    earned: Boolean(badge.earned || badge.earnedAt),
    earnedAt: badge.earnedAt || null,
    locked: !(badge.earned || badge.earnedAt),
  };
}

export function nextStreakMilestone(current, milestones = [7, 30, 100]) {
  const value = Math.max(0, Number(current) || 0);
  const candidates = (Array.isArray(milestones) ? milestones : [7, 30, 100])
    .map(Number).filter((entry) => Number.isFinite(entry) && entry > value).sort((a, b) => a - b);
  return candidates[0] || null;
}

export function formatShortDate(value, french = true) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleDateString(french ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'short' });
  } catch (_) {
    return date.toISOString().slice(0, 10);
  }
}

export function formatNumber(value, french = true) {
  try {
    return Number(value || 0).toLocaleString(french ? 'fr-FR' : 'en-US');
  } catch (_) {
    return String(Number(value || 0));
  }
}
