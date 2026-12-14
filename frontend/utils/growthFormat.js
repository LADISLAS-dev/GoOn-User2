export const HELP_CATEGORY_ORDER = ['getting_started', 'account', 'business', 'rewards', 'gamification', 'payments', 'marketing', 'ai'];

const HELP_CATEGORY_LABELS = {
  getting_started: { fr: 'Premiers pas', en: 'Getting started' },
  account: { fr: 'Compte', en: 'Account' },
  business: { fr: 'Commerce', en: 'Business' },
  rewards: { fr: 'Récompenses', en: 'Rewards' },
  gamification: { fr: 'Gamification', en: 'Gamification' },
  payments: { fr: 'Paiements', en: 'Payments' },
  marketing: { fr: 'Marketing', en: 'Marketing' },
  ai: { fr: 'IA', en: 'AI' },
  technical: { fr: 'Technique', en: 'Technical' },
};

const STEP_STATUS = {
  completed: { fr: 'Terminé', en: 'Done' },
  skipped: { fr: 'Ignoré', en: 'Skipped' },
  pending: { fr: 'À faire', en: 'To do' },
};

const REFERRAL_STATUS = {
  active: { fr: 'Actif', en: 'Active' },
  paused: { fr: 'En pause', en: 'Paused' },
  revoked: { fr: 'Révoqué', en: 'Revoked' },
  pending: { fr: 'En attente', en: 'Pending' },
  qualified: { fr: 'Qualifié', en: 'Qualified' },
  rewarded: { fr: 'Récompensé', en: 'Rewarded' },
  rejected: { fr: 'Refusé', en: 'Rejected' },
};

export function progressLabel(progress = {}, isFrench = true) {
  const total = Math.max(0, Number(progress.total) || 0);
  const done = Math.max(0, Number(progress.done ?? (Number(progress.completed) || 0) + (Number(progress.skipped) || 0)));
  const percent = Math.max(0, Math.min(100, Number(progress.percent) || (total ? Math.round((done / total) * 100) : 0)));
  if (!total) return isFrench ? 'Aucune étape' : 'No steps';
  return isFrench ? `${done} sur ${total} étapes · ${percent} %` : `${done} of ${total} steps · ${percent}%`;
}

export function stepStatusLabel(status, isFrench = true) {
  const entry = STEP_STATUS[String(status || '').toLowerCase()] || STEP_STATUS.pending;
  return isFrench ? entry.fr : entry.en;
}

export function helpCategoryLabel(category, isFrench = true) {
  const entry = HELP_CATEGORY_LABELS[String(category || '').toLowerCase()];
  if (!entry) return isFrench ? 'Aide' : 'Help';
  return isFrench ? entry.fr : entry.en;
}

export function referralStatusLabel(status, isFrench = true) {
  const entry = REFERRAL_STATUS[String(status || '').toLowerCase()];
  if (!entry) return isFrench ? 'Inconnu' : 'Unknown';
  return isFrench ? entry.fr : entry.en;
}

export function normalizeInviteCode(value = '') {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
}

export function inviteShareText(code = '', isFrench = true) {
  const safe = normalizeInviteCode(code);
  if (!safe) return '';
  return isFrench
    ? `Rejoins GoOn avec mon code ${safe} : goon://invite/${safe}`
    : `Join GoOn with my code ${safe}: goon://invite/${safe}`;
}

export function filterHelpArticles(articles = [], query = '') {
  const needle = String(query || '').trim().toLowerCase();
  const rows = Array.isArray(articles) ? articles : [];
  if (!needle) return rows;
  return rows.filter((article) => [article?.title, article?.summary, article?.body, ...(Array.isArray(article?.steps) ? article.steps : [])]
    .join(' ')
    .toLowerCase()
    .includes(needle));
}

export function articleSteps(article = {}) {
  return Array.isArray(article?.steps) ? article.steps.filter(Boolean).slice(0, 8) : [];
}

export function safeArticleSummary(article = {}, isFrench = true) {
  const summary = String(article?.summary || '').trim();
  if (summary) return summary.slice(0, 220);
  const body = String(article?.body || '').trim();
  if (body) return body.slice(0, 220);
  return isFrench ? 'Ouvrez cet article pour consulter les détails.' : 'Open this article to read the details.';
}
