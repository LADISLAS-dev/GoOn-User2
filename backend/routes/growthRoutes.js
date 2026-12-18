'use strict';

const express = require('express');
const mongoose = require('mongoose');
const QRCode = require('qrcode');
const authMiddleware = require('../middleware/authMiddleware');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const User = require('../models/User');
const FeedbackEntry = require('../models/FeedbackEntry');
const GrowthReferralCode = require('../models/GrowthReferralCode');
const GrowthReferral = require('../models/GrowthReferral');
const { resolveCompanyAccess } = require('../services/rbacService');
const {
  getMerchantOnboarding,
  getUserOnboarding,
  updateMerchantOnboarding,
  updateUserOnboarding,
} = require('../services/growthOnboardingService');
const {
  acceptReferral,
  createReferralCode,
  listReferralCodes,
  revokeReferralCode,
} = require('../services/growthReferralService');
const {
  adjustReferralWallet,
  approveReferral,
  approveReferralPayoutRequest,
  attemptAutomaticReferralPayout,
  backfillQualifiedReferrals,
  cancelReferralPayout,
  cancelReferralPayoutRequest,
  createReferralPayout,
  createReferralPayoutRequest,
  exportReferralCsv,
  getAdminReferralDetails,
  getAdminReferralOverview,
  getReferralPayoutOptions,
  markReferralPayoutPaid,
  rejectReferral,
  rejectReferralPayoutRequest,
} = require('../services/growthReferralRewardService');
const { getReferralSettings, updateReferralSettings } = require('../services/referralSettingsService');
const { getAutoPayoutProviders } = require('../services/referralPayoutProviderService');
const { logAuditEvent } = require('../services/auditLogService');
const {
  exportCompanyData,
  importCompanyData,
} = require('../services/growthDataTransferService');
const {
  approveAutomation,
  cancelAutomation,
  createAutomation,
  listAutomations,
  sendAutomation,
  updateAutomation,
} = require('../services/growthMarketingService');
const {
  getAdminBI,
  getMerchantBI,
  getObservability,
} = require('../services/growthBusinessIntelligenceService');
const {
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
  setFeatureFlag,
  updateAnnouncement,
  updateBetaTester,
  updateFeedbackStatus,
} = require('../services/growthPlatformService');

const router = express.Router();

function sendError(res, error, fallback) {
  const status = Number(error?.status) || 500;
  return res.status(status).json({ error: status < 500 ? error.message : fallback });
}

async function currentUser(req, res) {
  const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id name email language').lean();
  if (!user) {
    res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    return null;
  }
  return user;
}

function readMoneyMinor(body = {}) {
  if (body.amountMinor !== undefined && body.amountMinor !== null && body.amountMinor !== '') {
    return Number(body.amountMinor);
  }
  if (body.amount !== undefined && body.amount !== null && body.amount !== '') {
    const amount = Number(body.amount);
    return Number.isFinite(amount) ? Math.round(amount * 100) : NaN;
  }
  return NaN;
}

function readSignedMoneyMinor(body = {}) {
  const minor = readMoneyMinor(body);
  if (!Number.isFinite(minor)) return minor;
  if (body.direction === 'debit' && minor > 0) return -minor;
  if (body.direction === 'credit' && minor < 0) return Math.abs(minor);
  return minor;
}

async function recordReferralAudit(req, adminId, { action, entityType, entityId, reason = '', changedFields = [] }) {
  const base = {
    scope: 'platform',
    actorId: adminId,
    entityType,
    entityId: String(entityId || '').slice(0, 80),
    reason,
    changedFields,
  };
  if (!await logAuditEvent(req, { ...base, action: `${action}_attempt` })) {
    throw Object.assign(new Error('Action refusée : journal d’audit indisponible.'), { status: 503 });
  }
  if (!await logAuditEvent(req, { ...base, action })) {
    throw Object.assign(new Error('Action enregistrée, mais son audit de résultat a échoué.'), { status: 500 });
  }
}

async function resolveMerchant(req, res, companyId, permission) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const permissions = Array.isArray(permission) ? permission : [permission];
  let lastError = null;
  for (const key of permissions) {
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId, permission: key });
    if (!access.error) {
      const user = await currentUser(req, res);
      return user ? { access, user } : null;
    }
    lastError = access.error;
    if (access.error.status !== 403) break;
  }
  res.status(lastError?.status || 403).json({ error: lastError?.message || 'Accès refusé.' });
  return null;
}

function featureGate(key) {
  return async (req, res, next) => {
    try {
      if (await isFeatureEnabled(key)) return next();
      return res.status(403).json({ error: 'Cette fonctionnalité est désactivée par l’administration.', code: 'FEATURE_DISABLED' });
    } catch {
      return next();
    }
  };
}

/* ---------------- public ---------------- */

router.get('/health', async (req, res) => {
  try {
    const [flags, articles] = await Promise.all([listFeatureFlags(), listHelpArticles({ limit: 1 })]);
    return res.json({ success: true, data: { enabled: true, flags: flags.length, helpArticles: articles.length, version: 'growth-v1' } });
  } catch {
    return res.status(503).json({ error: 'Plateforme Growth indisponible.' });
  }
});

router.get('/help', async (req, res) => {
  try {
    const data = await listHelpArticles({
      q: req.query.q,
      category: req.query.category,
      audience: req.query.audience || 'all',
      limit: req.query.limit,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger le centre d’aide.');
  }
});

router.get('/help/:slug', async (req, res) => {
  try {
    return res.json({ success: true, data: await getHelpArticle(req.params.slug) });
  } catch (error) {
    return sendError(res, error, 'Article introuvable.');
  }
});

router.get('/announcements', async (req, res) => {
  try {
    const now = new Date();
    const data = await listAnnouncements({ activeOnly: true, now });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les annonces.');
  }
});

router.get('/invite/:code/qr', async (req, res) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6,16}$/.test(code)) return res.status(400).json({ error: 'Code d’invitation invalide.' });
    const png = await QRCode.toBuffer(`goon://invite/${code}`, { type: 'png', width: 512, margin: 1 });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(png);
  } catch (error) {
    return sendError(res, error, 'Impossible de générer le QR code.');
  }
});

router.get('/invite/:code', async (req, res) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    const row = await GrowthReferralCode.findOne({ code, status: 'active' }).select('code ownerType companyId rewardDescription rewardPoints inviteeRewardPoints maxUses uses expiresAt').lean();
    if (!row) return res.status(404).json({ error: 'Invitation introuvable.' });
    return res.json({ success: true, data: { ...row, availableUses: Math.max(0, row.maxUses - row.uses) } });
  } catch (error) {
    return sendError(res, error, 'Invitation introuvable.');
  }
});

/* ---------------- user onboarding, feedback, referrals ---------------- */

router.use(authMiddleware);

router.get('/features', async (req, res) => {
  try {
    const flags = await listFeatureFlags();
    return res.json({ success: true, data: flags.map((flag) => ({ key: flag.key, label: flag.label, enabled: flag.enabled })) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les fonctionnalités.');
  }
});

router.get('/onboarding', featureGate('growth_onboarding'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await getUserOnboarding(user._id) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger votre onboarding.');
  }
});

router.patch('/onboarding', featureGate('growth_onboarding'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const data = await updateUserOnboarding(user._id, req.body || {});
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de mettre à jour votre onboarding.');
  }
});

router.get('/invites', featureGate('growth_referrals'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await listReferralCodes({ ownerType: 'user', ownerId: user._id }) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger vos invitations.');
  }
});

router.post('/invites', featureGate('growth_referrals'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const code = await createReferralCode({
      ownerType: 'user',
      ownerId: user._id,
      maxUses: req.body?.maxUses,
      rewardPoints: req.body?.rewardPoints,
      inviteeRewardPoints: req.body?.inviteeRewardPoints,
      rewardDescription: req.body?.rewardDescription,
      expiresAt: req.body?.expiresAt,
    });
    return res.status(201).json({ success: true, data: code, shareUrl: `goon://invite/${code.code}`, qrPath: `/growth/invite/${code.code}/qr` });
  } catch (error) {
    return sendError(res, error, 'Impossible de créer votre invitation.');
  }
});

router.post('/invites/accept', featureGate('growth_referrals'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const referral = await acceptReferral({
      code: req.body?.code,
      inviteeUserId: user._id,
      inviteeEmail: user.email,
      ip: req.ip,
      country: req.body?.country || req.headers?.['x-country-code'] || '',
      timezone: req.body?.timezone || req.headers?.['x-timezone'] || '',
      deviceId: req.headers?.['x-device-id'] || '',
      userAgent: req.get?.('user-agent') || '',
      inviteeVerified: Boolean(req.user?.email_verified === true || req.user?.phone_number),
    });
    return res.status(201).json({ success: true, data: referral });
  } catch (error) {
    return sendError(res, error, 'Impossible d’accepter cette invitation.');
  }
});

router.get('/referral-payouts', featureGate('growth_referrals'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await getReferralPayoutOptions(user._id) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger vos paiements de parrainage.');
  }
});

router.post('/referral-payouts', featureGate('growth_referrals'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const request = await createReferralPayoutRequest({
      userId: user._id,
      amountMinor: readMoneyMinor(req.body || {}),
      method: req.body?.method,
      destination: req.body?.destination,
      note: req.body?.note,
    });
    return res.status(201).json({ success: true, data: request });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer votre demande de paiement.');
  }
});

router.post('/referral-payouts/:requestId/cancel', featureGate('growth_referrals'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const request = await cancelReferralPayoutRequest({ requestId: req.params.requestId, userId: user._id });
    return res.json({ success: true, data: request });
  } catch (error) {
    return sendError(res, error, 'Impossible d’annuler cette demande de paiement.');
  }
});

router.post('/invites/:codeId/revoke', featureGate('growth_referrals'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const data = await revokeReferralCode({ codeId: req.params.codeId, ownerId: user._id, ownerType: 'user' });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de révoquer cette invitation.');
  }
});

router.get('/feedback/mine', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const rows = await FeedbackEntry.find({ userId: user._id }).sort({ createdAt: -1 }).limit(50).lean();
    return res.json({ success: true, data: rows });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger vos retours.');
  }
});

router.post('/feedback', featureGate('growth_feedback'), async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const data = await createFeedback({ userId: user._id, audience: 'user', input: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer votre retour.');
  }
});

/* ---------------- merchant onboarding, BI, marketing, import/export ---------------- */

router.get('/merchant/:companyId/onboarding', featureGate('growth_merchant_onboarding'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:read');
    if (!resolved) return;
    return res.json({ success: true, data: await getMerchantOnboarding(resolved.access.company._id) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la checklist commerçant.');
  }
});

router.patch('/merchant/:companyId/onboarding', featureGate('growth_merchant_onboarding'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await updateMerchantOnboarding(resolved.access.company._id, req.body || {}, resolved.user._id);
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de mettre à jour la checklist.');
  }
});

router.get('/merchant/:companyId/bi', featureGate('growth_onboarding'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    return res.json({ success: true, data: await getMerchantBI({ companyId: resolved.access.company._id, from: req.query.from, to: req.query.to }) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les indicateurs de croissance.');
  }
});

router.get('/merchant/:companyId/automations', featureGate('growth_marketing'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:read');
    if (!resolved) return;
    return res.json({ success: true, data: await listAutomations({ companyId: resolved.access.company._id, status: req.query.status }) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les automatisations.');
  }
});

router.post('/merchant/:companyId/automations', featureGate('growth_marketing'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:manage');
    if (!resolved) return;
    const data = await createAutomation({ companyId: resolved.access.company._id, actorId: resolved.user._id, input: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de créer l’automatisation.');
  }
});

router.patch('/merchant/:companyId/automations/:automationId', featureGate('growth_marketing'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:manage');
    if (!resolved) return;
    const data = await updateAutomation({ companyId: resolved.access.company._id, automationId: req.params.automationId, actorId: resolved.user._id, input: req.body || {} });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier l’automatisation.');
  }
});

router.post('/merchant/:companyId/automations/:automationId/approve', featureGate('growth_marketing'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:manage');
    if (!resolved) return;
    const data = await approveAutomation({ companyId: resolved.access.company._id, automationId: req.params.automationId, actorId: resolved.user._id });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible d’approuver l’automatisation.');
  }
});

router.post('/merchant/:companyId/automations/:automationId/send', featureGate('growth_marketing'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:manage');
    if (!resolved) return;
    const data = await sendAutomation({ companyId: resolved.access.company._id, automationId: req.params.automationId, actorId: resolved.user._id });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible d’envoyer l’automatisation.');
  }
});

router.post('/merchant/:companyId/automations/:automationId/cancel', featureGate('growth_marketing'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:manage');
    if (!resolved) return;
    const data = await cancelAutomation({ companyId: resolved.access.company._id, automationId: req.params.automationId, actorId: resolved.user._id });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible d’annuler l’automatisation.');
  }
});

router.get('/merchant/:companyId/export', featureGate('growth_onboarding'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const file = await exportCompanyData({
      companyId: resolved.access.company._id,
      entity: String(req.query.entity || req.query.type || 'customers'),
      format: String(req.query.format || 'csv').toLowerCase(),
    });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('X-GoOn-Rows', String(file.rowCount));
    return res.send(file.body);
  } catch (error) {
    return sendError(res, error, 'Impossible d’exporter les données.');
  }
});

router.post('/merchant/:companyId/import', featureGate('growth_onboarding'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'customers:create');
    if (!resolved) return;
    const data = await importCompanyData({
      companyId: resolved.access.company._id,
      actorId: resolved.user._id,
      entity: String(req.body?.entity || 'products').toLowerCase(),
      format: String(req.body?.format || 'csv').toLowerCase(),
      content: req.body?.content,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible d’importer ces données.');
  }
});

router.get('/merchant/:companyId/referrals', featureGate('growth_referrals'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:read');
    if (!resolved) return;
    return res.json({ success: true, data: await listReferralCodes({ ownerType: 'merchant', ownerId: resolved.user._id }) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les parrainages.');
  }
});

router.post('/merchant/:companyId/referrals', featureGate('growth_referrals'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:manage');
    if (!resolved) return;
    const data = await createReferralCode({
      ownerType: 'merchant',
      ownerId: resolved.user._id,
      companyId: resolved.access.company._id,
      maxUses: req.body?.maxUses,
      rewardPoints: req.body?.rewardPoints,
      inviteeRewardPoints: req.body?.inviteeRewardPoints,
      rewardDescription: req.body?.rewardDescription || 'Invitation commerçant GoOn',
      expiresAt: req.body?.expiresAt,
    });
    return res.status(201).json({ success: true, data, shareUrl: `goon://invite/${data.code}`, qrPath: `/growth/invite/${data.code}/qr` });
  } catch (error) {
    return sendError(res, error, 'Impossible de créer le parrainage.');
  }
});

router.post('/merchant/:companyId/referrals/:codeId/revoke', featureGate('growth_referrals'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:manage');
    if (!resolved) return;
    const data = await revokeReferralCode({ codeId: req.params.codeId, ownerId: resolved.user._id, ownerType: 'merchant' });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de révoquer ce code.');
  }
});

router.post('/merchant/:companyId/feedback', featureGate('growth_feedback'), async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:read');
    if (!resolved) return;
    const data = await createFeedback({ userId: resolved.user._id, companyId: resolved.access.company._id, audience: 'merchant', input: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer ce retour.');
  }
});

/* ---------------- admin ---------------- */

router.use('/admin', superAdminMiddleware);

router.post('/admin/defaults', async (req, res) => {
  try {
    return res.json({ success: true, data: await ensureGrowthDefaults() });
  } catch (error) {
    return sendError(res, error, 'Impossible d’initialiser la plateforme Growth.');
  }
});

router.get('/admin/bi', async (req, res) => {
  try {
    return res.json({ success: true, data: await getAdminBI({ from: req.query.from, to: req.query.to }) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les indicateurs Growth.');
  }
});

router.get('/admin/observability', async (req, res) => {
  try {
    return res.json({ success: true, data: getObservability() });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger l’observabilité.');
  }
});

router.get('/admin/flags', async (req, res) => {
  try {
    return res.json({ success: true, data: await listFeatureFlags() });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les feature flags.');
  }
});

router.patch('/admin/flags/:key', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    return res.json({ success: true, data: await setFeatureFlag(req.params.key, req.body || {}, admin._id) });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier ce feature flag.');
  }
});

router.get('/admin/announcements', async (req, res) => {
  try {
    return res.json({ success: true, data: await listAnnouncements({ activeOnly: false }) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les annonces.');
  }
});

router.post('/admin/announcements', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    return res.status(201).json({ success: true, data: await createAnnouncement({ input: req.body || {}, actorId: admin._id }) });
  } catch (error) {
    return sendError(res, error, 'Impossible de créer l’annonce.');
  }
});

router.patch('/admin/announcements/:id', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    return res.json({ success: true, data: await updateAnnouncement(req.params.id, req.body || {}, admin._id) });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier l’annonce.');
  }
});

router.get('/admin/beta-testers', async (req, res) => {
  try {
    return res.json({ success: true, data: await listBetaTesters() });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les bêta-testeurs.');
  }
});

router.post('/admin/beta-testers', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    return res.status(201).json({ success: true, data: await addBetaTester({ input: req.body || {}, actorId: admin._id }) });
  } catch (error) {
    return sendError(res, error, 'Impossible d’ajouter ce bêta-testeur.');
  }
});

router.patch('/admin/beta-testers/:id', async (req, res) => {
  try {
    return res.json({ success: true, data: await updateBetaTester(req.params.id, req.body || {}) });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier ce bêta-testeur.');
  }
});

router.get('/admin/feedback', async (req, res) => {
  try {
    return res.json({ success: true, data: await listFeedback({ type: req.query.type, status: req.query.status, audience: req.query.audience, page: req.query.page, limit: req.query.limit }) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les feedbacks.');
  }
});

router.patch('/admin/feedback/:id', async (req, res) => {
  try {
    return res.json({ success: true, data: await updateFeedbackStatus(req.params.id, req.body?.status) });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier ce feedback.');
  }
});

router.post('/admin/invites', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const data = await createReferralCode({
      ownerType: 'admin',
      ownerId: admin._id,
      companyId: req.body?.companyId,
      maxUses: req.body?.maxUses,
      rewardPoints: req.body?.rewardPoints,
      inviteeRewardPoints: req.body?.inviteeRewardPoints,
      rewardDescription: req.body?.rewardDescription || 'Invitation GoOn',
      expiresAt: req.body?.expiresAt,
    });
    return res.status(201).json({ success: true, data, shareUrl: `goon://invite/${data.code}`, qrPath: `/growth/invite/${data.code}/qr` });
  } catch (error) {
    return sendError(res, error, 'Impossible de créer l’invitation.');
  }
});

router.get('/admin/referrals', async (req, res) => {
  try {
    const data = await getAdminReferralOverview({ limit: req.query.limit });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les parrainages.');
  }
});

router.get('/admin/referrals/settings', async (req, res) => {
  try {
    const settings = await getReferralSettings();
    return res.json({ success: true, data: { settings, providers: getAutoPayoutProviders() } });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les réglages de parrainage.');
  }
});

router.patch('/admin/referrals/settings', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const settings = await updateReferralSettings({ input: req.body || {}, actorId: admin._id });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.settings.update',
      entityType: 'referral_settings',
      entityId: 'default',
      reason: req.body?.reason || 'Mise à jour des réglages de parrainage',
      changedFields: Object.keys(req.body || {}).filter((key) => key !== 'reason'),
    });
    return res.json({ success: true, data: { settings, providers: getAutoPayoutProviders() } });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier les réglages de parrainage.');
  }
});

router.get('/admin/referrals/users/:userId', async (req, res) => {
  try {
    const data = await getAdminReferralDetails({ userId: req.params.userId, limit: req.query.limit });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la fiche de ce parrain.');
  }
});

router.get('/admin/referrals/export', async (req, res) => {
  try {
    const file = await exportReferralCsv({ type: req.query.type });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    return res.send(file.csv);
  } catch (error) {
    return sendError(res, error, 'Impossible d’exporter les parrainages.');
  }
});

router.post('/admin/referrals/backfill-qualified', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await backfillQualifiedReferrals({ actorId: admin._id, limit: req.body?.limit });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.backfill',
      entityType: 'growth_referral',
      entityId: 'qualified-backfill',
      reason: 'Crédit des anciens parrainages qualifiés',
      changedFields: ['status', 'rewardAmountMinor'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de créditer les anciens parrainages.');
  }
});

router.post('/admin/referrals/payout-requests/:requestId/approve', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await approveReferralPayoutRequest({
      requestId: req.params.requestId,
      actorId: admin._id,
      markPaid: req.body?.markPaid === true,
    });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.payout_request.approve',
      entityType: 'referral_payout_request',
      entityId: req.params.requestId,
      reason: req.body?.reason || 'Validation de la demande de paiement',
      changedFields: ['status', 'payoutId'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de valider cette demande de paiement.');
  }
});

router.post('/admin/referrals/payout-requests/:requestId/reject', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await rejectReferralPayoutRequest({
      requestId: req.params.requestId,
      reason: req.body?.reason,
      actorId: admin._id,
    });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.payout_request.reject',
      entityType: 'referral_payout_request',
      entityId: req.params.requestId,
      reason: req.body?.reason,
      changedFields: ['status'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de refuser cette demande de paiement.');
  }
});

router.post('/admin/referrals/:referralId/approve', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await approveReferral({ referralId: req.params.referralId, actorId: admin._id });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.approve',
      entityType: 'growth_referral',
      entityId: req.params.referralId,
      reason: 'Validation manuelle du parrainage et crédit de la récompense',
      changedFields: ['status', 'rewardAmountMinor'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de valider ce parrainage.');
  }
});

router.post('/admin/referrals/:referralId/reject', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await rejectReferral({ referralId: req.params.referralId, reason: req.body?.reason, actorId: admin._id });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.reject',
      entityType: 'growth_referral',
      entityId: req.params.referralId,
      reason: req.body?.reason,
      changedFields: ['status'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de refuser ce parrainage.');
  }
});

router.post('/admin/referrals/wallets/:userId/adjust', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await adjustReferralWallet({
      userId: req.params.userId,
      amountMinor: readSignedMoneyMinor(req.body || {}),
      reason: req.body?.reason,
      actorId: admin._id,
      requestId: String(req.get('Idempotency-Key') || req.body?.requestId || '').trim(),
    });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.wallet.adjust',
      entityType: 'referral_wallet',
      entityId: req.params.userId,
      reason: req.body?.reason,
      changedFields: ['availableMinor', 'amountMinor'],
    });
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible d’ajuster ce solde de parrainage.');
  }
});

router.post('/admin/referrals/payouts', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await createReferralPayout({
      userId: req.body?.userId,
      amountMinor: readMoneyMinor(req.body || {}),
      method: req.body?.method,
      destination: req.body?.destination,
      reference: req.body?.reference,
      note: req.body?.note,
      markPaid: req.body?.markPaid !== false,
      actorId: admin._id,
      requestId: String(req.get('Idempotency-Key') || req.body?.requestId || '').trim(),
    });
    let autoPayout = null;
    if (result.payout?.status === 'pending' && ['paypal', 'stripe'].includes(result.payout.method)) {
      autoPayout = await attemptAutomaticReferralPayout({ payoutId: result.payout._id, actorId: admin._id });
      if (autoPayout?.status === 'paid' && autoPayout.payout) result.payout = autoPayout.payout;
    }
    await recordReferralAudit(req, admin._id, {
      action: 'referral.payout.create',
      entityType: 'referral_payout',
      entityId: result.payout?._id || req.body?.userId,
      reason: req.body?.note || 'Paiement de parrainage',
      changedFields: ['amountMinor', 'method', 'status'],
    });
    return res.status(201).json({ success: true, data: { ...result, autoPayout } });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer ce paiement.');
  }
});

router.patch('/admin/referrals/payouts/:payoutId/paid', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await markReferralPayoutPaid({ payoutId: req.params.payoutId, actorId: admin._id });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.payout.paid',
      entityType: 'referral_payout',
      entityId: req.params.payoutId,
      reason: 'Paiement de parrainage marqué comme payé',
      changedFields: ['status'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de marquer ce paiement comme payé.');
  }
});

router.post('/admin/referrals/payouts/:payoutId/cancel', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await cancelReferralPayout({
      payoutId: req.params.payoutId,
      reason: req.body?.reason,
      actorId: admin._id,
    });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.payout.cancel',
      entityType: 'referral_payout',
      entityId: req.params.payoutId,
      reason: req.body?.reason,
      changedFields: ['status'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible d’annuler ce paiement.');
  }
});

router.post('/admin/referrals/payouts/:payoutId/auto-pay', async (req, res) => {
  try {
    const admin = await currentUser(req, res);
    if (!admin) return;
    const result = await attemptAutomaticReferralPayout({ payoutId: req.params.payoutId, actorId: admin._id });
    await recordReferralAudit(req, admin._id, {
      action: 'referral.payout.auto',
      entityType: 'referral_payout',
      entityId: req.params.payoutId,
      reason: req.body?.reason || 'Paiement automatique du parrainage',
      changedFields: ['status', 'providerPayoutId'],
    });
    if (result.status === 'failed') {
      return res.status(502).json({ error: result.error || 'Paiement automatique impossible.', data: result });
    }
    if (!result.attempted) {
      return res.status(409).json({ error: result.reason || 'Paiement automatique indisponible.' });
    }
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de lancer le paiement automatique.');
  }
});

router.get('/admin/system-changes', async (req, res) => {
  try {
    return res.json({ success: true, data: await listSystemChanges(req.query.limit) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger le journal des changements.');
  }
});

module.exports = router;
