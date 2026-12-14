const mongoose = require('mongoose');
const HelpArticle = require('../models/HelpArticle');
const FeedbackEntry = require('../models/FeedbackEntry');
const FeatureFlag = require('../models/FeatureFlag');
const PlatformAnnouncement = require('../models/PlatformAnnouncement');
const BetaTester = require('../models/BetaTester');
const SystemChange = require('../models/SystemChange');

const HELP_ARTICLES = [
  {
    slug: 'bienvenue-sur-goon', category: 'getting_started', audience: 'all', title: 'Bienvenue sur GoOn',
    summary: 'Découvrez les bases de l’application en quelques minutes.',
    body: 'GoOn rassemble les commerces, les rendez-vous, les commandes, les récompenses et les offres près de vous.',
    steps: ['Créez votre compte.', 'Choisissez vos catégories favorites.', 'Activez la localisation si vous le souhaitez.', 'Ouvrez l’onglet Pour vous.'],
    sortOrder: 1,
  },
  {
    slug: 'personnaliser-pour-vous', category: 'getting_started', audience: 'user', title: 'Personnaliser la page Pour vous',
    summary: 'Choisissez vos centres d’intérêt et masquez les suggestions inutiles.',
    body: 'La page Pour vous apprend de vos choix. Vous pouvez masquer une suggestion à tout moment.',
    steps: ['Ouvrez Mon profil.', 'Choisissez Personnaliser mon accueil.', 'Sélectionnez vos catégories.', 'Masquez les suggestions qui ne vous intéressent pas.'],
    sortOrder: 2,
  },
  {
    slug: 'creer-son-commerce', category: 'business', audience: 'merchant', title: 'Créer et lancer son commerce',
    summary: 'La checklist complète pour publier un commerce prêt à vendre.',
    body: 'Un commerce prêt à vendre a un logo, des photos, des horaires, un catalogue, une récompense et un moyen de paiement.',
    steps: ['Créer le commerce.', 'Ajouter le logo et les photos.', 'Renseigner les horaires.', 'Ajouter les services et le catalogue.', 'Créer une récompense et une campagne.', 'Inviter un employé.', 'Vérifier la checklist de lancement.'],
    sortOrder: 3,
  },
  {
    slug: 'premiere-campagne', category: 'marketing', audience: 'merchant', title: 'Préparer sa première campagne',
    summary: 'Créer, relire, approuver et envoyer un message.',
    body: 'Une campagne GoOn n’est jamais envoyée sans validation du commerçant. Vous pouvez la garder en brouillon, la modifier, l’annuler ou l’envoyer après approbation.',
    steps: ['Choisir le type de campagne.', 'Sélectionner l’audience.', 'Écrire le titre et le message.', 'Prévisualiser.', 'Approuver.', 'Envoyer ou programmer.'],
    sortOrder: 4,
  },
  {
    slug: 'comprendre-les-recompenses', category: 'rewards', audience: 'all', title: 'Comprendre GoOn Rewards',
    summary: 'Gagner et utiliser des points.',
    body: 'Les points sont crédités après une commande payée, un rendez-vous honoré, un avis vérifié ou un parrainage.',
    steps: ['Consulter son solde.', 'Choisir une récompense.', 'Réserver la récompense.', 'La présenter au commerce.'],
    sortOrder: 5,
  },
  {
    slug: 'gamification', category: 'gamification', audience: 'all', title: 'Missions, badges et niveaux',
    summary: 'Comprendre la progression gamification.',
    body: 'Les missions et défis donnent des points bonus. Les badges marquent les étapes importantes.',
    steps: ['Ouvrir Gamification.', 'Choisir une mission.', 'Suivre la progression.', 'Réclamer la récompense.'],
    sortOrder: 6,
  },
  {
    slug: 'paiements-et-factures', category: 'payments', audience: 'merchant', title: 'Configurer les paiements',
    summary: 'Connecter Stripe ou PayPal et suivre les paiements.',
    body: 'Les paiements sont traités par Stripe ou PayPal. GoOn ne stocke pas les numéros de carte.',
    steps: ['Ouvrir Paiements.', 'Choisir Stripe ou PayPal.', 'Terminer la vérification du compte.', 'Vérifier une commande payée.'],
    sortOrder: 7,
  },
  {
    slug: 'ia-et-donnees', category: 'ai', audience: 'all', title: 'Comment fonctionne l’IA GoOn',
    summary: 'Des recommandations explicables, sans données sensibles.',
    body: 'L’IA utilise des catégories, des agrégats et des signaux d’usage. Elle ne lit pas les messages privés et ne s’entraîne pas sur vos données.',
    steps: ['Consulter la raison d’une recommandation.', 'Vérifier la date de calcul.', 'Masquer une suggestion.', 'Désactiver un module depuis l’administration.'],
    sortOrder: 8,
  },
];

const DEFAULT_FLAGS = [
  { key: 'growth_onboarding', label: 'Onboarding utilisateur', description: 'Parcours d’accueil guidé.', enabled: true },
  { key: 'growth_merchant_onboarding', label: 'Onboarding commerçant', description: 'Checklist de lancement du commerce.', enabled: true },
  { key: 'growth_help', label: 'Centre d’aide', description: 'FAQ, guides et recherche.', enabled: true },
  { key: 'growth_referrals', label: 'Parrainage', description: 'Codes, invitations et suivi.', enabled: true },
  { key: 'growth_marketing', label: 'Marketing automation', description: 'Campagnes programmées avec validation.', enabled: true },
  { key: 'growth_feedback', label: 'Feedback', description: 'Notes, avis, suggestions et NPS.', enabled: true },
];

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function dbReady() {
  return mongoose.connection.readyState === 1;
}

async function ensureGrowthDefaults() {
  if (!dbReady()) return { articles: HELP_ARTICLES.length, flags: DEFAULT_FLAGS.length };
  await Promise.all([
    HelpArticle.bulkWrite(HELP_ARTICLES.map((article) => ({
      updateOne: { filter: { slug: article.slug }, update: { $setOnInsert: article }, upsert: true },
    })), { ordered: false }),
    FeatureFlag.bulkWrite(DEFAULT_FLAGS.map((flag) => ({
      updateOne: { filter: { key: flag.key }, update: { $setOnInsert: flag }, upsert: true },
    })), { ordered: false }),
  ]);
  return { articles: HELP_ARTICLES.length, flags: DEFAULT_FLAGS.length };
}

async function listHelpArticles({ q = '', category = '', audience = 'all', limit = 50 } = {}) {
  if (!dbReady()) {
    const needle = String(q || '').trim().toLowerCase();
    return HELP_ARTICLES.filter((article) => (!category || article.category === category)
      && (audience === 'all' || article.audience === 'all' || article.audience === audience)
      && (!needle || `${article.title} ${article.summary} ${article.body}`.toLowerCase().includes(needle)))
      .slice(0, Math.min(100, Math.max(1, Number(limit) || 50)));
  }
  const filter = { published: true };
  if (category) filter.category = String(category).slice(0, 40);
  if (audience && audience !== 'all') filter.audience = { $in: ['all', audience] };
  const query = String(q || '').trim().slice(0, 120);
  if (query) filter.$or = [
    { title: new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
    { summary: new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
    { body: new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
  ];
  const rows = await HelpArticle.find(filter).sort({ sortOrder: 1, title: 1 }).limit(Math.min(100, Math.max(1, Number(limit) || 50))).lean();
  return rows;
}

async function getHelpArticle(slug) {
  if (!dbReady()) {
    const row = HELP_ARTICLES.find((article) => article.slug === String(slug).slice(0, 120));
    if (!row) throw invalid('Article introuvable.', 404);
    return row;
  }
  const row = await HelpArticle.findOne({ slug: String(slug).slice(0, 120), published: true }).lean();
  if (!row) throw invalid('Article introuvable.', 404);
  return row;
}

function normalizeFeedbackInput(input = {}) {
  const type = String(input.type || '').trim().toLowerCase();
  if (!['rating', 'review', 'suggestion', 'bug', 'nps', 'satisfaction', 'feature_vote'].includes(type)) throw invalid('Type de feedback invalide.');
  const title = String(input.title || '').trim().slice(0, 160);
  const message = String(input.message || '').trim().slice(0, 4000);
  if (message.length < 3 && !['rating', 'feature_vote', 'nps', 'satisfaction'].includes(type)) throw invalid('Le message doit contenir au moins 3 caractères.');
  let score = input.score === null || input.score === undefined || input.score === '' ? null : Number(input.score);
  if (score !== null && (!Number.isFinite(score) || score < 0 || score > 10)) throw invalid('La note doit être comprise entre 0 et 10.');
  return { type, title, message, score, featureKey: String(input.featureKey || '').trim().slice(0, 80) };
}

async function createFeedback({ userId = null, companyId = null, audience = 'user', input = {} }) {
  const normalized = normalizeFeedbackInput(input);
  const record = await FeedbackEntry.create({
    ...normalized,
    userId,
    companyId: companyId && mongoose.Types.ObjectId.isValid(String(companyId)) ? companyId : null,
    audience: ['user', 'merchant', 'admin'].includes(audience) ? audience : 'user',
    status: 'new',
    votes: normalized.type === 'feature_vote' ? 1 : 0,
  });
  return record.toObject ? record.toObject() : record;
}

async function listFeedback({ type = '', status = '', audience = '', page = 1, limit = 25 } = {}) {
  const filter = {};
  if (type) filter.type = type;
  if (status) filter.status = status;
  if (audience) filter.audience = audience;
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const [rows, total] = await Promise.all([
    FeedbackEntry.find(filter).sort({ createdAt: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).lean(),
    FeedbackEntry.countDocuments(filter),
  ]);
  return { data: rows, pagination: { page: safePage, limit: safeLimit, total, pages: Math.ceil(total / safeLimit) || 1 } };
}

async function updateFeedbackStatus(id, status) {
  if (!['new', 'reviewing', 'planned', 'resolved', 'closed'].includes(status)) throw invalid('Statut de feedback invalide.');
  if (!mongoose.Types.ObjectId.isValid(String(id))) throw invalid('Feedback invalide.');
  const row = await FeedbackEntry.findByIdAndUpdate(id, { $set: { status } }, { new: true }).lean();
  if (!row) throw invalid('Feedback introuvable.', 404);
  return row;
}

async function listFeatureFlags() {
  if (!dbReady()) return DEFAULT_FLAGS;
  return FeatureFlag.find({}).sort({ key: 1 }).lean();
}

async function isFeatureEnabled(key) {
  if (!key) return true;
  if (mongoose.connection.readyState !== 1) return true;
  const row = await FeatureFlag.findOne({ key }).select('enabled rolloutPercent').lean();
  if (!row) return true;
  if (!row.enabled) return false;
  if (Number(row.rolloutPercent) >= 100) return true;
  return Math.random() * 100 < Number(row.rolloutPercent);
}

async function setFeatureFlag(key, input = {}, actorId = null) {
  const before = await FeatureFlag.findOne({ key }).lean();
  if (!before) throw invalid('Feature flag introuvable.', 404);
  const patch = {};
  if (input.enabled !== undefined) patch.enabled = Boolean(input.enabled);
  if (input.rolloutPercent !== undefined) {
    const value = Number(input.rolloutPercent);
    if (!Number.isFinite(value) || value < 0 || value > 100) throw invalid('Le déploiement doit être compris entre 0 et 100.');
    patch.rolloutPercent = value;
  }
  if (input.audience !== undefined) {
    if (!['all', 'users', 'professionals', 'admins'].includes(input.audience)) throw invalid('Audience invalide.');
    patch.audience = input.audience;
  }
  if (!Object.keys(patch).length) throw invalid('Aucune modification valide.');
  patch.updatedBy = actorId || null;
  const after = await FeatureFlag.findOneAndUpdate({ key }, { $set: patch }, { new: true }).lean();
  await recordSystemChange({ actorId, area: 'feature_flag', action: 'feature_flag.update', target: key, before, after });
  return after;
}

async function recordSystemChange({ actorId = null, area, action, target = '', before = null, after = null, reason = '' }) {
  return SystemChange.create({ actorId, area, action, target, before, after, reason });
}

async function listSystemChanges(limit = 100) {
  if (!dbReady()) return [];
  return SystemChange.find({}).sort({ createdAt: -1 }).limit(Math.min(200, Math.max(1, Number(limit) || 100))).lean();
}

async function createAnnouncement({ input = {}, actorId = null }) {
  const title = String(input.title || '').trim().slice(0, 160);
  const body = String(input.body || '').trim().slice(0, 5000);
  if (title.length < 2 || body.length < 3) throw invalid('Titre et message requis.');
  const audience = ['all', 'users', 'professionals', 'admins'].includes(input.audience) ? input.audience : 'all';
  const severity = ['info', 'success', 'warning', 'critical'].includes(input.severity) ? input.severity : 'info';
  const row = await PlatformAnnouncement.create({
    title, body, audience, severity,
    startsAt: input.startsAt ? new Date(input.startsAt) : new Date(),
    endsAt: input.endsAt ? new Date(input.endsAt) : null,
    published: Boolean(input.published),
    createdBy: actorId,
  });
  await recordSystemChange({ actorId, area: 'announcement', action: 'announcement.create', target: String(row._id), after: row.toObject ? row.toObject() : row });
  return row;
}

async function listAnnouncements({ activeOnly = false, now = new Date() } = {}) {
  if (!dbReady()) return [];
  const filter = activeOnly
    ? { published: true, startsAt: { $lte: now }, $or: [{ endsAt: null }, { endsAt: { $gte: now } }] }
    : {};
  return PlatformAnnouncement.find(filter).sort({ startsAt: -1 }).limit(100).lean();
}

async function updateAnnouncement(id, input = {}, actorId = null) {
  if (!mongoose.Types.ObjectId.isValid(String(id))) throw invalid('Annonce invalide.');
  const before = await PlatformAnnouncement.findById(id).lean();
  if (!before) throw invalid('Annonce introuvable.', 404);
  const patch = {};
  if (input.title !== undefined) patch.title = String(input.title).trim().slice(0, 160);
  if (input.body !== undefined) patch.body = String(input.body).trim().slice(0, 5000);
  if (input.published !== undefined) patch.published = Boolean(input.published);
  if (input.audience !== undefined && ['all', 'users', 'professionals', 'admins'].includes(input.audience)) patch.audience = input.audience;
  if (input.severity !== undefined && ['info', 'success', 'warning', 'critical'].includes(input.severity)) patch.severity = input.severity;
  if (input.startsAt !== undefined) patch.startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
  if (input.endsAt !== undefined) patch.endsAt = input.endsAt ? new Date(input.endsAt) : null;
  const after = await PlatformAnnouncement.findByIdAndUpdate(id, { $set: patch }, { new: true }).lean();
  await recordSystemChange({ actorId, area: 'announcement', action: 'announcement.update', target: id, before, after });
  return after;
}

async function addBetaTester({ input = {}, actorId = null }) {
  const email = String(input.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid('Adresse e-mail invalide.');
  const existing = await BetaTester.findOne({ email }).lean();
  if (existing) return existing;
  const row = await BetaTester.create({
    email,
    userId: input.userId && mongoose.Types.ObjectId.isValid(String(input.userId)) ? input.userId : null,
    companyId: input.companyId && mongoose.Types.ObjectId.isValid(String(input.companyId)) ? input.companyId : null,
    status: ['invited', 'active', 'removed'].includes(input.status) ? input.status : 'invited',
    cohort: String(input.cohort || 'launch').slice(0, 40),
    notes: String(input.notes || '').slice(0, 1000),
    invitedBy: actorId,
  });
  await recordSystemChange({ actorId, area: 'beta', action: 'beta_tester.add', target: email, after: row.toObject ? row.toObject() : row });
  return row;
}

async function listBetaTesters() {
  return BetaTester.find({}).sort({ createdAt: -1 }).limit(500).lean();
}

async function updateBetaTester(id, input = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(id))) throw invalid('Bêta-testeur invalide.');
  const patch = {};
  if (input.status !== undefined) {
    if (!['invited', 'active', 'removed'].includes(input.status)) throw invalid('Statut bêta invalide.');
    patch.status = input.status;
    if (input.status === 'active') patch.activatedAt = new Date();
  }
  if (input.notes !== undefined) patch.notes = String(input.notes || '').slice(0, 1000);
  if (!Object.keys(patch).length) throw invalid('Aucune modification valide.');
  const row = await BetaTester.findByIdAndUpdate(id, { $set: patch }, { new: true }).lean();
  if (!row) throw invalid('Bêta-testeur introuvable.', 404);
  return row;
}

module.exports = {
  DEFAULT_FLAGS,
  HELP_ARTICLES,
  addBetaTester,
  createAnnouncement,
  createFeedback,
  ensureGrowthDefaults,
  getHelpArticle,
  isFeatureEnabled,
  listAnnouncements,
  listBetaTesters,
  listFeatureFlags,
  listFeedback,
  listHelpArticles,
  listSystemChanges,
  normalizeFeedbackInput,
  recordSystemChange,
  setFeatureFlag,
  updateAnnouncement,
  updateBetaTester,
  updateFeedbackStatus,
};
