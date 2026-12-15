const mongoose = require('mongoose');
const GrowthOnboarding = require('../models/GrowthOnboarding');
const MerchantOnboarding = require('../models/MerchantOnboarding');
const Company = require('../models/company');
const Product = require('../models/Product');
const Employee = require('../models/Employee');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const MerchantCampaign = require('../models/MerchantCampaign');
const MarketingAutomation = require('../models/MarketingAutomation');
const User = require('../models/User');

const USER_STEPS = [
  { key: 'welcome', label: 'Bienvenue', description: 'Découvrir GoOn en quelques secondes.' },
  { key: 'interests', label: 'Centres d’intérêt', description: 'Choisir ce qui vous plaît.' },
  { key: 'categories', label: 'Catégories favorites', description: 'Garder vos catégories préférées.' },
  { key: 'location', label: 'Localisation', description: 'Voir les commerces proches.' },
  { key: 'notifications', label: 'Notifications', description: 'Recevoir les offres utiles.' },
  { key: 'profile', label: 'Profil', description: 'Importer votre nom et votre photo.' },
  { key: 'tutorial', label: 'Tutoriel', description: 'Apprendre les gestes essentiels.' },
];

const MERCHANT_STEPS = [
  { key: 'business', label: 'Créer le commerce', description: 'Nom, catégorie et adresse.' },
  { key: 'logo', label: 'Importer le logo', description: 'Ajouter l’identité visuelle.' },
  { key: 'photos', label: 'Importer les photos', description: 'Montrer le lieu ou les produits.' },
  { key: 'hours', label: 'Ajouter les horaires', description: 'Indiquer quand vous êtes ouvert.' },
  { key: 'services', label: 'Créer les services', description: 'Décrire les prestations.' },
  { key: 'catalog', label: 'Créer le catalogue', description: 'Ajouter les produits.' },
  { key: 'reward', label: 'Créer la première récompense', description: 'Donner une raison de revenir.' },
  { key: 'campaign', label: 'Créer la première campagne', description: 'Préparer un message approuvé.' },
  { key: 'notifications', label: 'Configurer les notifications', description: 'Choisir les alertes utiles.' },
  { key: 'payments', label: 'Configurer les paiements', description: 'Connecter Stripe ou PayPal.' },
  { key: 'employee', label: 'Créer le premier employé', description: 'Inviter votre équipe.' },
  { key: 'launch', label: 'Vérifier et lancer', description: 'Contrôler la checklist finale.' },
];

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function normalizeArray(value, { max = 20, maxLength = 36 } = {}) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item || '').trim()).filter(Boolean))]
    .slice(0, max)
    .map((item) => item.slice(0, maxLength));
}

function buildSteps(definitions, existing = []) {
  const byKey = new Map((Array.isArray(existing) ? existing : []).map((step) => [step.key, step]));
  return definitions.map((definition) => {
    const saved = byKey.get(definition.key);
    return {
      ...definition,
      status: ['completed', 'skipped'].includes(saved?.status) ? saved.status : 'pending',
      completedAt: saved?.completedAt || null,
    };
  });
}

function progressOf(steps) {
  const total = steps.length;
  const done = steps.filter((step) => step.status !== 'pending').length;
  return {
    total,
    completed: steps.filter((step) => step.status === 'completed').length,
    skipped: steps.filter((step) => step.status === 'skipped').length,
    done,
    percent: total ? Math.round((done / total) * 100) : 0,
  };
}

function serializeUserOnboarding(record) {
  const steps = buildSteps(USER_STEPS, record?.steps);
  const progress = progressOf(steps);
  return {
    id: record?._id ? String(record._id) : null,
    interests: Array.isArray(record?.interests) ? record.interests : [],
    favoriteCategories: Array.isArray(record?.favoriteCategories) ? record.favoriteCategories : [],
    hiddenCategories: Array.isArray(record?.hiddenCategories) ? record.hiddenCategories : [],
    locationPermission: record?.locationPermission || 'unknown',
    notificationsPermission: record?.notificationsPermission || 'unknown',
    profileImported: Boolean(record?.profileImported),
    steps,
    progress,
    complete: progress.percent === 100,
    completedAt: record?.completedAt || null,
    tutorialCompletedAt: record?.tutorialCompletedAt || null,
    lastStep: record?.lastStep || '',
    updatedAt: record?.updatedAt || null,
  };
}

async function getUserOnboarding(userId) {
  if (!mongoose.Types.ObjectId.isValid(String(userId))) throw invalid('Identifiant utilisateur invalide.');
  let record = await GrowthOnboarding.findOne({ userId }).lean();
  if (!record) record = await GrowthOnboarding.create({ userId, steps: buildSteps(USER_STEPS) });
  else {
    const steps = buildSteps(USER_STEPS, record.steps);
    if (steps.some((step, index) => !record.steps?.[index] || record.steps[index].key !== step.key)) {
      record = await GrowthOnboarding.findOneAndUpdate({ userId }, { $set: { steps } }, { new: true }).lean();
    }
  }
  return serializeUserOnboarding(record);
}

async function updateUserOnboarding(userId, input = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(userId))) throw invalid('Identifiant utilisateur invalide.');
  const current = await getUserOnboarding(userId);
  const patch = {};
  if (input.interests !== undefined) patch.interests = normalizeArray(input.interests);
  if (input.favoriteCategories !== undefined) patch.favoriteCategories = normalizeArray(input.favoriteCategories);
  if (input.hiddenCategories !== undefined) patch.hiddenCategories = normalizeArray(input.hiddenCategories, { max: 100, maxLength: 48 });
  if (input.locationPermission !== undefined) {
    if (!['unknown', 'granted', 'denied', 'skipped'].includes(input.locationPermission)) throw invalid('Autorisation de localisation invalide.');
    patch.locationPermission = input.locationPermission;
  }
  if (input.notificationsPermission !== undefined) {
    if (!['unknown', 'granted', 'denied', 'skipped'].includes(input.notificationsPermission)) throw invalid('Autorisation de notifications invalide.');
    patch.notificationsPermission = input.notificationsPermission;
  }
  if (input.profileImported !== undefined) patch.profileImported = Boolean(input.profileImported);

  let steps = current.steps;
  if (input.step) {
    const key = String(input.step);
    if (!USER_STEPS.some((step) => step.key === key)) throw invalid('Étape d’onboarding inconnue.');
    const status = input.status === 'completed' ? 'completed' : input.status === 'skipped' ? 'skipped' : null;
    if (!status) throw invalid('Statut d’étape invalide.');
    steps = steps.map((step) => step.key === key
      ? { ...step, status, completedAt: new Date() }
      : step);
    patch.lastStep = key;
    if (key === 'tutorial' && status === 'completed') patch.tutorialCompletedAt = new Date();
  }
  if (input.skipAll === true) {
    steps = steps.map((step) => step.status === 'pending' ? { ...step, status: 'skipped', completedAt: new Date() } : step);
    patch.skippedAllAt = new Date();
  }
  patch.steps = steps;
  const progress = progressOf(steps);
  patch.completedAt = progress.percent === 100 ? (current.completedAt ? new Date(current.completedAt) : new Date()) : null;

  if (input.profile && typeof input.profile === 'object') {
    const safeProfile = {};
    if (input.profile.name !== undefined) safeProfile.name = String(input.profile.name || '').trim().slice(0, 120);
    if (input.profile.bio !== undefined) safeProfile.bio = String(input.profile.bio || '').trim().slice(0, 500);
    if (input.profile.avatar !== undefined) safeProfile.avatar = String(input.profile.avatar || '').trim().slice(0, 2048);
    if (Object.keys(safeProfile).length) {
      await User.updateOne({ _id: userId }, { $set: safeProfile });
      patch.profileImported = true;
    }
  }

  const record = await GrowthOnboarding.findOneAndUpdate(
    { userId },
    { $set: patch },
    { new: true, upsert: true, runValidators: true },
  ).lean();
  return serializeUserOnboarding(record);
}

function companyHasPayment(company) {
  const accounts = company?.paymentAccounts || {};
  return Boolean(
    accounts.stripe?.accountId || accounts.stripe?.chargesEnabled || accounts.stripe?.onboardingStatus === 'connected'
    || accounts.paypal?.merchantId || accounts.paypal?.onboardingStatus === 'connected'
  );
}

async function computeMerchantChecklist(company) {
  const companyId = company._id;
  const [productCount, employeeCount, rewardCount, campaignCount, automationCount] = await Promise.all([
    Product.countDocuments({ companyId, status: 'active' }),
    Employee.countDocuments({ companyId, status: 'active' }),
    GoOnRewardOffer.countDocuments({ companyId, status: 'active' }),
    MerchantCampaign.countDocuments({ companyId }),
    MarketingAutomation.countDocuments({ companyId }),
  ]);
  const services = Array.isArray(company.services) ? company.services.filter((service) => String(service?.name || '').trim()) : [];
  const gallery = Array.isArray(company.galleryImages) ? company.galleryImages.filter(Boolean) : [];
  return [
    { key: 'business', label: MERCHANT_STEPS[0].label, complete: Boolean(String(company.name || '').trim() && (company.categoryId || company.categoryIds?.length)), value: company.name || '' },
    { key: 'logo', label: MERCHANT_STEPS[1].label, complete: Boolean(company.logo), value: company.logo ? 'Logo ajouté' : '' },
    { key: 'photos', label: MERCHANT_STEPS[2].label, complete: Boolean(company.backgroundImage || gallery.length), value: gallery.length ? `${gallery.length} photo(s)` : '' },
    { key: 'hours', label: MERCHANT_STEPS[3].label, complete: Boolean(company.openingHours), value: company.openingHours || '' },
    { key: 'services', label: MERCHANT_STEPS[4].label, complete: services.length > 0, value: services.length ? `${services.length} service(s)` : '' },
    { key: 'catalog', label: MERCHANT_STEPS[5].label, complete: productCount > 0, value: `${productCount} produit(s)` },
    { key: 'reward', label: MERCHANT_STEPS[6].label, complete: rewardCount > 0, value: `${rewardCount} récompense(s)` },
    { key: 'campaign', label: MERCHANT_STEPS[7].label, complete: campaignCount + automationCount > 0, value: `${campaignCount + automationCount} campagne(s)` },
    { key: 'notifications', label: MERCHANT_STEPS[8].label, complete: Boolean(company.notificationSettings?.enabled || company.notificationsEnabled), value: '' },
    { key: 'payments', label: MERCHANT_STEPS[9].label, complete: companyHasPayment(company), value: companyHasPayment(company) ? 'Paiement connecté' : '' },
    { key: 'employee', label: MERCHANT_STEPS[10].label, complete: employeeCount > 0, value: `${employeeCount} employé(s)` },
    { key: 'launch', label: MERCHANT_STEPS[11].label, complete: company.setupStatus === 'ready' || Boolean(company.profileValidatedAt), value: company.setupStatus || '' },
  ];
}

async function getMerchantOnboarding(companyId) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
  const company = await Company.findById(companyId)
    .select('name logo backgroundImage galleryImages openingHours services categoryId categoryIds setupStatus profileValidatedAt paymentAccounts notificationSettings notificationsEnabled')
    .lean();
  if (!company) throw Object.assign(new Error('Entreprise introuvable.'), { status: 404 });
  const checklist = await computeMerchantChecklist(company);
  let record = await MerchantOnboarding.findOne({ companyId }).lean();
  if (!record) record = await MerchantOnboarding.create({ companyId, steps: buildSteps(MERCHANT_STEPS) });
  const existing = new Map((record.steps || []).map((step) => [step.key, step]));
  const steps = MERCHANT_STEPS.map((definition) => {
    const saved = existing.get(definition.key);
    const auto = checklist.find((row) => row.key === definition.key)?.complete;
    if (saved?.status === 'skipped') return { ...definition, status: 'skipped', completedAt: saved.completedAt || null };
    if (auto || saved?.status === 'completed') return { ...definition, status: 'completed', completedAt: saved?.completedAt || new Date() };
    return { ...definition, status: 'pending', completedAt: null };
  });
  const progress = progressOf(steps);
  record = await MerchantOnboarding.findOneAndUpdate(
    { companyId },
    { $set: { steps, checklist, completedAt: progress.percent === 100 ? (record.completedAt || new Date()) : null } },
    { new: true, upsert: true },
  ).lean();
  return { companyId: String(companyId), steps, checklist, progress, complete: progress.percent === 100, completedAt: record.completedAt };
}

async function updateMerchantOnboarding(companyId, input = {}, actorId = null) {
  const current = await getMerchantOnboarding(companyId);
  let steps = current.steps;
  if (input.step) {
    const key = String(input.step);
    if (!MERCHANT_STEPS.some((step) => step.key === key)) throw invalid('Étape d’onboarding inconnue.');
    const status = input.status === 'completed' ? 'completed' : input.status === 'skipped' ? 'skipped' : null;
    if (!status) throw invalid('Statut d’étape invalide.');
    steps = steps.map((step) => step.key === key ? { ...step, status, completedAt: new Date() } : step);
  }
  if (input.skipAll === true) {
    steps = steps.map((step) => step.status === 'pending' ? { ...step, status: 'skipped', completedAt: new Date() } : step);
  }
  const progress = progressOf(steps);
  const record = await MerchantOnboarding.findOneAndUpdate(
    { companyId },
    { $set: { steps, checklist: current.checklist, completedAt: progress.percent === 100 ? new Date() : null, updatedBy: actorId || null, ...(input.skipAll ? { skippedAllAt: new Date() } : {}) } },
    { new: true, upsert: true },
  ).lean();
  return { companyId: String(companyId), steps, checklist: current.checklist, progress, complete: progress.percent === 100, completedAt: record.completedAt };
}

module.exports = {
  MERCHANT_STEPS,
  USER_STEPS,
  buildSteps,
  computeMerchantChecklist,
  getMerchantOnboarding,
  getUserOnboarding,
  progressOf,
  serializeUserOnboarding,
  updateMerchantOnboarding,
  updateUserOnboarding,
};
