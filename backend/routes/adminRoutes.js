const express = require('express');
const fs = require('fs').promises;
const AuditLog = require('../models/AuditLog');
const Banner = require('../models/Banner');
const HeaderDecoration = require('../models/HeaderDecoration');
const {
  normalizeHeaderDecorationPayload,
  serializeHeaderDecoration,
} = require('../services/headerDecorationService');
const PublicationView = require('../models/PublicationView');
const SupportTicket = require('../models/SupportTicket');
const AdminAssistanceSession = require('../models/AdminAssistanceSession');
const AdminCommunicationCampaign = require('../models/AdminCommunicationCampaign');
const SalesOrder = require('../models/SalesOrder');
const AccountSubscription = require('../models/AccountSubscription');
const CompanySubscription = require('../models/CompanySubscription');
const Report = require('../models/Report');
const Appointment = require('../models/Appointment');
const Message = require('../models/Message');
const Notification = require('../models/Notification');
const BusinessModule = require('../models/BusinessModule');
const BusinessType = require('../models/BusinessType');
const Company = require('../models/company');
const Customer = require('../models/Customer');
const SalesOrderPayment = require('../models/SalesOrderPayment');
const Product = require('../models/Product');
const mongoose = require('mongoose');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const { logAuditEvent } = require('../services/auditLogService');
const { normalizePagination } = require('../services/customerService');
const {
  normalizeBusinessTypeKey,
  normalizeBusinessTypePayload,
} = require('../services/businessTypeService');
const crypto = require('crypto');
const firebaseAdmin = require('../services/firebaseAdmin');
const Employee = require('../models/Employee');
const Role = require('../models/Role');
const PlatformDelegation = require('../models/PlatformDelegation');
const { findActiveDelegation } = require('../services/platformDelegationService');
const { ensureCompanyDefaultRoles } = require('../services/rbacService');
const { findActiveAssistanceSession } = require('../services/adminAssistanceService');
const { planBusinessCategoryTransfer } = require('../services/businessCategoryTransferService');
const { planBusinessArchive, planBusinessRestore } = require('../services/businessArchiveService');
const { createCommunicationCampaign, getAudiencePreview } = require('../services/adminCommunicationService');
const { normalizeGraceInput, effectiveSubscription } = require('../services/subscriptionGraceService');
const GoOnRewardsRule = require('../models/GoOnRewardsRule');
const { EVENT_RULE_KEYS, getEventRules, normalizeEventRulePayload, updateEventRule, getPlatformLimits, updatePlatformLimits, getSuspiciousAwardSettings, updateSuspiciousAwardSettings } = require('../services/goOnRewardsRuleService');
const { adjustGoOnPoints, reverseGoOnRewardsTransaction, normalizeAdjustment, normalizeReason } = require('../services/goOnRewardsService');
const { previewRewardsRecovery, runRewardsRecovery, getRecoveryRun, listRecoveryRuns } = require('../services/rewardsRecoveryService');
const rewardsClaims = require('../services/rewardsPointClaimService');
const { mediaUpload } = require('../middleware/upload');
const { storeUploadedFile } = require('../services/mediaStorage');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const { getStoreDownloads } = require('../services/storeDownloadService');

const router = express.Router();

router.get('/access', authMiddleware, async (req, res) => {
  if (superAdminMiddleware.isSuperAdmin(req.user)) return res.json({ isSuperAdmin: true });
  try {
    const delegation = await findActiveDelegation(req.user?.uid, req.user?.email);
    if (!delegation) return res.json({ isSuperAdmin: false });
    return res.json({ isSuperAdmin: false, delegation: { roleKey: delegation.roleKey } });
  } catch (error) {
    console.error('Admin access lookup failed:', error.message);
    return res.status(500).json({ error: 'Impossible de vérifier les accès administrateur.' });
  }
});

router.use(superAdminMiddleware);

router.get('/banners', async (req, res) => {
  try {
    const banners = await Banner.find({}).populate('ownerId', 'name email').sort({ createdAt: -1 }).lean();
    banners.sort((first, second) => (first.sortOrder || 0) - (second.sortOrder || 0));
    return res.json({ success: true, data: banners });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les publicités.' });
  }
});

async function getAdminActorId(req, res) {
  const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id');
  if (!user) {
    res.status(401).json({ error: 'Le compte administrateur doit être initialisé dans GoOn.' });
    return null;
  }
  return user._id;
}

const DELEGATION_ROLES = new Set(['manager', 'staff']);
const DELEGATION_STATUSES = new Set(['active', 'suspended', 'revoked']);
const DELEGATION_PUBLIC_FIELDS = 'name email companyIds roleKey status createdBy createdAt updatedAt';
const DELEGATION_SERVER_FIELDS = `${DELEGATION_PUBLIC_FIELDS} firebaseUid userId`;

function pendingDelegationUid(email) {
  return `pending:${String(email || '').trim().toLowerCase()}`;
}

function isPendingDelegation(delegation) {
  return String(delegation?.firebaseUid || '').startsWith('pending:');
}

function serializeDelegation(delegation) {
  if (!delegation) return delegation;
  const { firebaseUid, userId, ...publicData } = delegation;
  return { ...publicData, pendingActivation: isPendingDelegation(delegation) };
}

async function loadDelegationPublic(delegationId) {
  const data = await PlatformDelegation.findById(delegationId)
    .select(DELEGATION_SERVER_FIELDS)
    .populate('companyIds', 'name businessTypeId')
    .populate('createdBy', 'name email')
    .lean();
  return serializeDelegation(data);
}

async function provisionFirebaseDelegate(email, name) {
  const auth = firebaseAdmin.auth();
  try {
    let firebaseUser;
    let created = false;
    try {
      firebaseUser = await auth.getUserByEmail(email);
    } catch (error) {
      if (error?.code !== 'auth/user-not-found') throw error;
      try {
        firebaseUser = await auth.createUser({ email, displayName: name, emailVerified: false });
        created = true;
      } catch (createError) {
        if (createError?.code === 'auth/email-already-exists') {
          firebaseUser = await auth.getUserByEmail(email);
        } else {
          throw createError;
        }
      }
    }
    return { firebaseUser, created, unavailable: false, error: null };
  } catch (error) {
    return { firebaseUser: null, created: false, unavailable: true, error };
  }
}

function normalizeDelegationCompanyIds(companyIds) {
  if (!Array.isArray(companyIds)) throw Object.assign(new Error('Sélectionnez au moins une entreprise.'), { status: 400 });
  const ids = [...new Set(companyIds.map((id) => String(id || '').trim()))];
  if (!ids.length || ids.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    throw Object.assign(new Error('La sélection des entreprises est invalide.'), { status: 400 });
  }
  return ids;
}

async function validateDelegationCompanies(companyIds) {
  const ids = normalizeDelegationCompanyIds(companyIds);
  const companies = await Company.find({ _id: { $in: ids }, 'archive.archivedAt': null }).select('_id').lean();
  if (companies.length !== ids.length) throw Object.assign(new Error('Une ou plusieurs entreprises sont introuvables ou archivées.'), { status: 400 });
  return ids;
}

function normalizeDelegationRole(roleKey) {
  const value = String(roleKey || '').trim().toLowerCase();
  if (!DELEGATION_ROLES.has(value)) throw Object.assign(new Error('Le rôle doit être Manager ou Staff.'), { status: 400 });
  return value;
}

router.get('/delegations', async (req, res) => {
  try {
    const delegations = await PlatformDelegation.find({})
      .select(DELEGATION_SERVER_FIELDS)
      .populate('companyIds', 'name businessTypeId')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ success: true, data: delegations.map(serializeDelegation) });
  } catch (error) {
    console.error('Platform delegation list failed:', error.message);
    return res.status(500).json({ error: 'Impossible de charger les accès délégués.' });
  }
});

router.post('/delegations', async (req, res) => {
  const actorId = await getAdminActorId(req, res);
  if (!actorId) return;

  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  let roleKey;
  let companyIds;
  if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Saisissez un nom et une adresse e-mail valides.' });
  }
  try {
    roleKey = normalizeDelegationRole(req.body?.roleKey);
    companyIds = await validateDelegationCompanies(req.body?.companyIds);
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }

  const delegationId = new mongoose.Types.ObjectId();
  const pendingUid = pendingDelegationUid(email);
  const changedFields = ['name', 'email', 'roleKey', 'companyIds'];
  const auditBase = { scope: 'platform', actorId, action: 'delegation.create', entityType: 'platform_delegation', entityId: String(delegationId), changedFields };
  if (!await logAuditEvent(req, { ...auditBase, action: 'delegation.create_attempt' })) {
    return res.status(503).json({ error: 'Journal d’audit indisponible; aucun accès n’a été créé.' });
  }

  let firebaseUser;
  let createdFirebaseUser = false;
  let createdMongoUser = false;
  let createdDelegation = false;
  let userId;
  let resetLink = '';
  try {
    const existingAccount = await User.findOne({ email }).select('_id firebaseUid name +adminAccessStatus');
    if (existingAccount?.firebaseUid) {
      if (existingAccount.adminAccessStatus === 'suspended') {
        return res.status(409).json({ error: 'Ce compte GoOn est suspendu.' });
      }
      if (superAdminMiddleware.isSuperAdmin({ uid: existingAccount.firebaseUid })) {
        return res.status(409).json({ error: 'Ce compte possède déjà un accès Super Admin.' });
      }
      if (await PlatformDelegation.exists({ $or: [{ firebaseUid: existingAccount.firebaseUid }, { userId: existingAccount._id }, { firebaseUid: pendingUid }] })) {
        return res.status(409).json({ error: 'Ce compte possède déjà un accès délégué.' });
      }
      await PlatformDelegation.create({
        _id: delegationId,
        firebaseUid: existingAccount.firebaseUid,
        userId: existingAccount._id,
        name: name || existingAccount.name || email,
        email,
        companyIds,
        roleKey,
        status: 'active',
        createdBy: actorId,
      });
      createdDelegation = true;
      if (!await logAuditEvent(req, auditBase)) throw Object.assign(new Error('Journal d’audit indisponible.'), { status: 503 });
      const data = await loadDelegationPublic(delegationId);
      return res.status(201).json({ success: true, data });
    }

    const provisioned = await provisionFirebaseDelegate(email, name);
    firebaseUser = provisioned.firebaseUser;
    createdFirebaseUser = provisioned.created;

    if (firebaseUser) {
      if (firebaseUser.disabled || superAdminMiddleware.isSuperAdmin({ uid: firebaseUser.uid, superAdmin: firebaseUser.customClaims?.superAdmin })) {
        if (createdFirebaseUser) await firebaseAdmin.auth().deleteUser(firebaseUser.uid).catch(() => {});
        return res.status(409).json({ error: 'Ce compte est désactivé ou possède déjà un accès Super Admin.' });
      }
      if (await PlatformDelegation.exists({ $or: [{ firebaseUid: firebaseUser.uid }, { firebaseUid: pendingUid }] })) {
        if (createdFirebaseUser) await firebaseAdmin.auth().deleteUser(firebaseUser.uid).catch(() => {});
        return res.status(409).json({ error: 'Ce compte possède déjà un accès délégué.' });
      }

      let user = await User.findOne({ firebaseUid: firebaseUser.uid }).select('_id +adminAccessStatus');
      if (user?.adminAccessStatus === 'suspended') {
        if (createdFirebaseUser) await firebaseAdmin.auth().deleteUser(firebaseUser.uid).catch(() => {});
        return res.status(409).json({ error: 'Ce compte GoOn est suspendu.' });
      }
      if (!user) {
        const emailOwner = await User.findOne({ email }).select('_id firebaseUid');
        if (emailOwner) {
          if (createdFirebaseUser) await firebaseAdmin.auth().deleteUser(firebaseUser.uid).catch(() => {});
          return res.status(409).json({ error: 'Cette adresse e-mail est déjà associée à un autre compte GoOn.' });
        }
        user = await User.create({ firebaseUid: firebaseUser.uid, name, email });
        createdMongoUser = true;
      }
      userId = user._id;
      if (createdFirebaseUser) {
        try {
          resetLink = await firebaseAdmin.auth().generatePasswordResetLink(email);
        } catch (linkError) {
          console.warn('Delegate setup link generation failed:', linkError?.message || linkError);
        }
      }

      await PlatformDelegation.create({
        _id: delegationId,
        firebaseUid: firebaseUser.uid,
        userId,
        name,
        email,
        companyIds,
        roleKey,
        status: 'active',
        createdBy: actorId,
      });
      createdDelegation = true;
      if (!await logAuditEvent(req, auditBase)) throw Object.assign(new Error('Journal d’audit indisponible.'), { status: 503 });
      const data = await loadDelegationPublic(delegationId);
      return res.status(201).json({ success: true, data, ...(resetLink ? { setup: { resetLink } } : {}) });
    }

    console.warn('Firebase Admin provisioning unavailable; storing a pending invitation:', provisioned.error?.code || provisioned.error?.message || 'unknown error');
    if (await PlatformDelegation.exists({ firebaseUid: pendingUid })) {
      return res.status(409).json({ error: 'Ce compte possède déjà un accès délégué.' });
    }
    const emailOwner = await User.findOne({ email }).select('_id');
    if (emailOwner) return res.status(409).json({ error: 'Cette adresse e-mail est déjà associée à un autre compte GoOn.' });
    await PlatformDelegation.create({
      _id: delegationId,
      firebaseUid: pendingUid,
      name,
      email,
      companyIds,
      roleKey,
      status: 'active',
      createdBy: actorId,
    });
    createdDelegation = true;
    if (!await logAuditEvent(req, auditBase)) throw Object.assign(new Error('Journal d’audit indisponible.'), { status: 503 });
    const data = await loadDelegationPublic(delegationId);
    return res.status(201).json({
      success: true,
      data,
      setup: {
        pending: true,
        message: `Invitation enregistrée pour ${email}. La personne pourra activer son accès en utilisant ou en créant son compte GoOn avec cet e-mail.`,
      },
    });
  } catch (error) {
    if (createdDelegation) await PlatformDelegation.deleteOne({ _id: delegationId }).catch(() => {});
    if (createdMongoUser) await User.deleteOne({ _id: userId }).catch(() => {});
    if (createdFirebaseUser && firebaseUser?.uid) await firebaseAdmin.auth().deleteUser(firebaseUser.uid).catch(() => {});
    if (error.code === 11000) return res.status(409).json({ error: 'Ce compte possède déjà un accès délégué.' });
    console.error('Platform delegation create failed:', error.message);
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de créer l’accès délégué.' });
  }
});

router.patch('/delegations/:delegationId', async (req, res) => {
  const actorId = await getAdminActorId(req, res);
  if (!actorId) return;
  if (!mongoose.Types.ObjectId.isValid(req.params.delegationId)) return res.status(400).json({ error: 'Identifiant d’accès invalide.' });

  try {
    const delegation = await PlatformDelegation.findById(req.params.delegationId);
    if (!delegation) return res.status(404).json({ error: 'Accès délégué introuvable.' });
    const changedFields = [];
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'name')) {
      const nextName = String(req.body?.name || '').trim();
      if (!nextName || nextName.length > 120) return res.status(400).json({ error: 'Saisissez un nom valide.' });
      if (delegation.name !== nextName) { delegation.name = nextName; changedFields.push('name'); }
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'roleKey')) {
      const roleKey = normalizeDelegationRole(req.body.roleKey);
      if (delegation.roleKey !== roleKey) { delegation.roleKey = roleKey; changedFields.push('roleKey'); }
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'companyIds')) {
      const companyIds = await validateDelegationCompanies(req.body.companyIds);
      if (delegation.companyIds.length !== companyIds.length || delegation.companyIds.some((id) => !companyIds.includes(String(id)))) {
        delegation.companyIds = companyIds;
        changedFields.push('companyIds');
      }
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'status')) {
      const status = String(req.body.status || '').trim().toLowerCase();
      if (!DELEGATION_STATUSES.has(status)) return res.status(400).json({ error: 'Statut d’accès invalide.' });
      if (delegation.status !== status) { delegation.status = status; changedFields.push('status'); }
    }
    if (!changedFields.length) {
      const data = await loadDelegationPublic(delegation._id);
      return res.json({ success: true, data });
    }

    const revoking = changedFields.includes('status') && delegation.status === 'revoked';
    const auditBase = {
      scope: 'platform',
      actorId,
      action: revoking ? 'delegation.revoke' : 'delegation.update',
      entityType: 'platform_delegation',
      entityId: String(delegation._id),
      changedFields,
    };
    const attemptAction = revoking ? 'delegation.revoke_attempt' : 'delegation.update_attempt';
    if (!await logAuditEvent(req, { ...auditBase, action: attemptAction })) {
      return res.status(503).json({ error: 'Journal d’audit indisponible; aucun changement n’a été appliqué.' });
    }
    await delegation.save();
    if (!await logAuditEvent(req, auditBase)) return res.status(503).json({ error: 'L’accès a été mis à jour, mais le journal final est indisponible.' });
    const data = await loadDelegationPublic(delegation._id);
    return res.json({ success: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Platform delegation update failed:', error.message);
    return res.status(500).json({ error: 'Impossible de mettre à jour l’accès délégué.' });
  }
});

router.post('/delegations/:delegationId/setup-link', async (req, res) => {
  const actorId = await getAdminActorId(req, res);
  if (!actorId) return;
  if (!mongoose.Types.ObjectId.isValid(req.params.delegationId)) return res.status(400).json({ error: 'Identifiant d’accès invalide.' });
  try {
    const delegation = await PlatformDelegation.findById(req.params.delegationId);
    if (!delegation) return res.status(404).json({ error: 'Accès délégué introuvable.' });
    if (delegation.status === 'revoked') return res.status(400).json({ error: 'Cet accès est révoqué. Réactivez-le avant de générer un lien.' });

    const pendingBefore = isPendingDelegation(delegation);
    if (pendingBefore) {
      const provisioned = await provisionFirebaseDelegate(delegation.email, delegation.name);
      const firebaseUser = provisioned.firebaseUser;
      if (!firebaseUser) {
        return res.status(503).json({ error: 'Impossible de préparer le compte Firebase : le service Firebase Admin est indisponible ou mal configuré sur le backend. La personne peut créer son compte GoOn avec cet e-mail pour activer l’invitation.' });
      }
      if (firebaseUser.disabled || superAdminMiddleware.isSuperAdmin({ uid: firebaseUser.uid, superAdmin: firebaseUser.customClaims?.superAdmin })) {
        return res.status(409).json({ error: 'Ce compte est désactivé ou possède déjà un accès Super Admin.' });
      }
      if (await PlatformDelegation.exists({ firebaseUid: firebaseUser.uid, _id: { $ne: delegation._id } })) {
        return res.status(409).json({ error: 'Ce compte possède déjà un autre accès délégué.' });
      }
      let user = await User.findOne({ firebaseUid: firebaseUser.uid }).select('_id +adminAccessStatus');
      if (user?.adminAccessStatus === 'suspended') return res.status(409).json({ error: 'Ce compte GoOn est suspendu.' });
      if (!user) {
        const emailOwner = await User.findOne({ email: delegation.email }).select('_id firebaseUid');
        if (emailOwner) return res.status(409).json({ error: 'Cette adresse e-mail est déjà associée à un autre compte GoOn.' });
        user = await User.create({ firebaseUid: firebaseUser.uid, name: delegation.name, email: delegation.email });
      }
      delegation.firebaseUid = firebaseUser.uid;
      delegation.userId = user._id;
      await delegation.save();
    }

    let resetLink = '';
    try {
      resetLink = await firebaseAdmin.auth().generatePasswordResetLink(delegation.email);
    } catch (linkError) {
      console.error('Delegate setup link failed:', linkError?.message || linkError);
      return res.status(503).json({ error: 'Impossible de générer le lien de configuration. Firebase Admin est indisponible ou mal configuré sur le backend.' });
    }
    await logAuditEvent(req, {
      scope: 'platform',
      actorId,
      action: 'delegation.setup_link',
      entityType: 'platform_delegation',
      entityId: String(delegation._id),
      changedFields: pendingBefore ? ['firebaseUid', 'userId'] : [],
    }).catch(() => {});
    const data = await loadDelegationPublic(delegation._id);
    return res.json({ success: true, data, setup: { resetLink } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Delegate setup link failed:', error?.message || error);
    return res.status(500).json({ error: 'Impossible de générer le lien de configuration.' });
  }
});

const bannerFields = ['title', 'subtitle', 'description', 'price', 'ctaLabel', 'ctaUrl', 'mediaUrl', 'mediaType', 'durationDays', 'bg', 'isActive', 'sortOrder', 'displayOptions'];
const BANNER_DAY_MS = 24 * 60 * 60 * 1000;
const sanitizeBannerDurationDays = (value) => {
  const days = Number(value);
  return Number.isFinite(days) ? Math.min(90, Math.max(1, Math.round(days))) : 7;
};

async function saveAdminBanner(req, res) {
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const editing = Boolean(req.params.bannerId);
    if (editing && !mongoose.Types.ObjectId.isValid(req.params.bannerId)) return res.status(400).json({ error: 'Identifiant de publicité invalide.' });
    const banner = editing ? await Banner.findById(req.params.bannerId) : new Banner({ ownerId: actorId });
    if (!banner) return res.status(404).json({ error: 'Publicité introuvable.' });
    const previousDurationDays = editing ? Number(banner.durationDays) : null;
    const hadExpiry = editing ? Boolean(banner.expiresAt) : false;
    const changedFields = bannerFields.filter((field) => Object.prototype.hasOwnProperty.call(req.body || {}, field));
    for (const field of changedFields) banner[field] = req.body[field];
    if (changedFields.includes('durationDays')) {
      const days = sanitizeBannerDurationDays(banner.durationDays);
      banner.durationDays = days;
      if (!editing || days !== previousDurationDays || !hadExpiry) {
        banner.expiresAt = new Date(Date.now() + days * BANNER_DAY_MS);
      }
    } else if (!editing) {
      banner.durationDays = 7;
      banner.expiresAt = new Date(Date.now() + 7 * BANNER_DAY_MS);
    }
    if (!Array.isArray(banner.bg) || banner.bg.length !== 2 || !banner.bg.every((color) => /^#[0-9a-f]{6}$/i.test(color))) return res.status(400).json({ error: 'Les couleurs doivent être au format hexadécimal.' });
    for (const field of ['ctaUrl', 'mediaUrl']) {
      const value = String(banner[field] || '').trim();
      if (value && !(field === 'mediaUrl' && value.startsWith('/uploads/'))) {
        try {
          const url = new URL(value);
          if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid protocol');
        } catch (_) { return res.status(400).json({ error: 'Le lien doit être une URL HTTP ou HTTPS valide.' }); }
      }
    }
    if (banner.mediaType !== 'none' && !banner.mediaUrl) return res.status(400).json({ error: 'Ajoutez un média ou choisissez « Aucun ».' });
    await banner.validate();
    const action = editing ? 'banner.update' : 'banner.create';
    const auditEvent = { scope: 'platform', actorId, action, entityType: 'banner', entityId: String(banner._id), changedFields };
    if (!await logAuditEvent(req, { ...auditEvent, action: `${action}_attempt` })) return res.status(503).json({ error: 'Journal d’audit indisponible.' });
    await banner.save();
    await logAuditEvent(req, auditEvent);
    return res.status(editing ? 200 : 201).json({ success: true, data: banner });
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError') return res.status(400).json({ error: 'Données de publicité invalides.' });
    return res.status(500).json({ error: 'Impossible d’enregistrer la publicité.' });
  }
}

router.post('/banners', saveAdminBanner);
router.patch('/banners/:bannerId', saveAdminBanner);
router.delete('/banners/:bannerId', async (req, res) => {
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    if (!mongoose.Types.ObjectId.isValid(req.params.bannerId)) return res.status(400).json({ error: 'Identifiant de publicité invalide.' });
    const banner = await Banner.findById(req.params.bannerId);
    if (!banner) return res.status(404).json({ error: 'Publicité introuvable.' });
    const auditEvent = { scope: 'platform', actorId, action: 'banner.delete', entityType: 'banner', entityId: String(banner._id) };
    if (!await logAuditEvent(req, { ...auditEvent, action: 'banner.delete_attempt' })) return res.status(503).json({ error: 'Journal d’audit indisponible.' });
    await Banner.deleteOne({ _id: banner._id });
    await PublicationView.deleteMany({ kind: 'banner', publicationId: banner._id }).catch((error) => console.error('Banner view cleanup failed:', error.message));
    await logAuditEvent(req, auditEvent);
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de supprimer la publicité.' });
  }
});

router.post('/header-decorations/media', (req, res) => {
  mediaUpload.single('media')(req, res, async (uploadError) => {
    if (uploadError) return res.status(uploadError.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: uploadError.message || 'Média invalide.' });
    if (!req.file) return res.status(400).json({ error: 'Choisissez une image ou un GIF.' });
    try {
      const { fileTypeFromBuffer } = await import('file-type');
      const buffer = await fs.readFile(req.file.path);
      const detectedType = await fileTypeFromBuffer(buffer);
      const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
      if (!detectedType || !allowed.has(detectedType.mime)) {
        await fs.unlink(req.file.path).catch(() => {});
        return res.status(400).json({ error: 'Le fichier doit être une image PNG, JPG, WEBP ou un GIF.' });
      }
      const url = await storeUploadedFile(req.file, { folder: 'goon/header-decorations', localPrefix: '/uploads/' });
      return res.json({
        success: true,
        data: { url, mediaType: detectedType.mime === 'image/gif' ? 'gif' : 'image', mime: detectedType.mime },
      });
    } catch (error) {
      await fs.unlink(req.file.path).catch(() => {});
      return res.status(500).json({ error: error.message || 'Impossible de stocker ce média.' });
    }
  });
});

router.get('/header-decorations', async (_req, res) => {
  try {
    const decorations = await HeaderDecoration.find({}).sort({ sortOrder: 1, updatedAt: -1, _id: -1 }).lean();
    return res.json({ success: true, data: decorations.map(serializeHeaderDecoration) });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger les décorations d’en-tête.' });
  }
});

async function saveHeaderDecoration(req, res) {
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const editing = Boolean(req.params.decorationId);
    let decoration = null;
    if (editing) {
      if (!mongoose.Types.ObjectId.isValid(req.params.decorationId)) return res.status(400).json({ error: 'Identifiant de décoration invalide.' });
      decoration = await HeaderDecoration.findById(req.params.decorationId);
      if (!decoration) return res.status(404).json({ error: 'Décoration introuvable.' });
    }
    const payload = normalizeHeaderDecorationPayload(req.body || {}, editing ? decoration.toObject() : null);
    if (editing) {
      const changedFields = [];
      const previousValues = {};
      for (const [field, value] of Object.entries(payload)) {
        const previous = decoration[field];
        const previousTime = previous instanceof Date || field === 'startAt' || field === 'endAt' ? (previous ? new Date(previous).getTime() : null) : previous;
        const nextTime = value instanceof Date || field === 'startAt' || field === 'endAt' ? (value ? new Date(value).getTime() : null) : value;
        if (String(previousTime ?? '') !== String(nextTime ?? '') || (typeof previousTime !== typeof nextTime && previousTime !== null && nextTime !== null && previousTime !== nextTime)) {
          previousValues[field] = previous ?? null;
          decoration[field] = value;
          changedFields.push(field);
        }
      }
      if (!changedFields.length) return res.json({ success: true, data: serializeHeaderDecoration(decoration) });
      decoration.updatedBy = actorId;
      const auditEvent = { scope: 'platform', actorId, action: 'header_decoration.update', entityType: 'header_decoration', entityId: String(decoration._id), changedFields };
      if (!await logAuditEvent(req, { ...auditEvent, action: 'header_decoration.update_attempt' })) return res.status(503).json({ error: 'Journal d’audit indisponible; aucun changement n’a été appliqué.' });
      await decoration.save();
      await logAuditEvent(req, auditEvent);
      return res.json({ success: true, data: serializeHeaderDecoration(decoration) });
    }
    const created = await HeaderDecoration.create({ ...payload, createdBy: actorId, updatedBy: actorId });
    const auditEvent = { scope: 'platform', actorId, action: 'header_decoration.create', entityType: 'header_decoration', entityId: String(created._id), changedFields: Object.keys(payload) };
    if (!await logAuditEvent(req, { ...auditEvent, action: 'header_decoration.create_attempt' })) {
      await HeaderDecoration.deleteOne({ _id: created._id }).catch(() => {});
      return res.status(503).json({ error: 'Journal d’audit indisponible; la décoration n’a pas été créée.' });
    }
    await logAuditEvent(req, auditEvent);
    return res.status(201).json({ success: true, data: serializeHeaderDecoration(created) });
  } catch (error) {
    if (error?.status === 400) return res.status(400).json({ error: error.message });
    if (error?.name === 'ValidationError' || error?.name === 'CastError') return res.status(400).json({ error: 'Données de décoration invalides.' });
    return res.status(500).json({ error: 'Impossible d’enregistrer la décoration.' });
  }
}

router.post('/header-decorations', saveHeaderDecoration);
router.patch('/header-decorations/:decorationId', saveHeaderDecoration);
router.delete('/header-decorations/:decorationId', async (req, res) => {
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    if (!mongoose.Types.ObjectId.isValid(req.params.decorationId)) return res.status(400).json({ error: 'Identifiant de décoration invalide.' });
    const decoration = await HeaderDecoration.findById(req.params.decorationId);
    if (!decoration) return res.status(404).json({ error: 'Décoration introuvable.' });
    const auditEvent = { scope: 'platform', actorId, action: 'header_decoration.delete', entityType: 'header_decoration', entityId: String(decoration._id) };
    if (!await logAuditEvent(req, { ...auditEvent, action: 'header_decoration.delete_attempt' })) return res.status(503).json({ error: 'Journal d’audit indisponible; aucune suppression n’a été appliquée.' });
    await HeaderDecoration.deleteOne({ _id: decoration._id });
    await logAuditEvent(req, auditEvent);
    return res.json({ success: true });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de supprimer la décoration.' });
  }
});

router.post('/assistance-sessions', async (req, res) => {
  try {
    const targetType = String(req.body?.targetType || (req.body?.userId ? 'user' : 'company')).trim().toLowerCase();
    const targetId = String(req.body?.targetId || req.body?.companyId || req.body?.userId || '').trim();
    const reason = String(req.body?.reason || '').trim();
    if (!['company', 'user'].includes(targetType) || !mongoose.Types.ObjectId.isValid(targetId)) {
      return res.status(400).json({ error: 'Cible de session d’assistance invalide.' });
    }
    if (reason.length < 8 || reason.length > 500) return res.status(400).json({ error: 'Le motif doit contenir entre 8 et 500 caractères.' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const target = targetType === 'company'
      ? await Company.exists({ _id: targetId })
      : await User.exists({ _id: targetId });
    if (!target) return res.status(404).json({ error: targetType === 'company' ? 'Boutique introuvable.' : 'Compte utilisateur introuvable.' });
    const session = await AdminAssistanceSession.create({
      actorId,
      targetType,
      ...(targetType === 'company' ? { companyId: targetId } : { userId: targetId }),
      reason,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });
    return res.status(201).json({ success: true, data: { id: String(session._id), targetType, targetId, companyId: session.companyId, userId: session.userId, expiresAt: session.expiresAt } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de démarrer la session d’assistance.' });
  }
});

router.delete('/assistance-sessions/:sessionId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.sessionId)) return res.status(400).json({ error: 'Identifiant de session invalide.' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const session = await AdminAssistanceSession.findOneAndUpdate(
      { _id: req.params.sessionId, actorId, endedAt: null },
      { $set: { endedAt: new Date() } },
      { new: true },
    );
    if (!session) return res.status(404).json({ error: 'Session d’assistance introuvable ou déjà terminée.' });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de terminer la session d’assistance.' });
  }
});

router.get('/communications/audience', async (req, res) => {
  try {
    const preview = await getAudiencePreview({
      channel: req.query.channel,
      audience: req.query.audience,
      recipientId: req.query.recipientId,
      q: req.query.q,
    });
    return res.json({ success: true, data: preview });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de calculer cette audience.' });
  }
});

router.post('/communications/media', (req, res) => {
  mediaUpload.single('media')(req, res, async (uploadError) => {
    if (uploadError) return res.status(uploadError.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: uploadError.message || 'Média invalide.' });
    if (!req.file) return res.status(400).json({ error: 'Choisis une image ou une vidéo.' });
    try {
      const { fileTypeFromBuffer } = await import('file-type');
      const buffer = await fs.readFile(req.file.path);
      const detectedType = await fileTypeFromBuffer(buffer);
      if (!detectedType || (!detectedType.mime.startsWith('image/') && !detectedType.mime.startsWith('video/'))) {
        await fs.unlink(req.file.path).catch(() => {});
        return res.status(400).json({ error: 'Le fichier doit être une image ou une vidéo valide.' });
      }
      const url = await storeUploadedFile(req.file, { folder: 'goon/admin-communications', localPrefix: '/uploads/' });
      const mime = detectedType.mime;
      return res.json({ success: true, data: { url, mediaType: mime.startsWith('video/') ? 'video' : 'image', mime } });
    } catch (error) {
      await fs.unlink(req.file.path).catch(() => {});
      return res.status(500).json({ error: error.message || 'Impossible de stocker ce média.' });
    }
  });
});

router.get('/communications', async (req, res) => {
  try {
    const campaigns = await AdminCommunicationCampaign.find({})
      .select('_id channel audience title mediaType status totalRecipients processedRecipients deliveredCount failedCount skippedCount pushFailedCount lastError createdBy startedAt finishedAt createdAt')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1, _id: -1 })
      .limit(30)
      .lean();
    return res.json({ success: true, data: campaigns });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les campagnes.' });
  }
});

router.get('/communications/:campaignId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.campaignId)) return res.status(400).json({ error: 'Identifiant de campagne invalide.' });
    const campaign = await AdminCommunicationCampaign.findById(req.params.campaignId)
      .select('_id channel audience title message mediaUrl mediaType status totalRecipients processedRecipients deliveredCount failedCount skippedCount pushFailedCount lastError createdBy startedAt finishedAt createdAt')
      .populate('createdBy', 'name email')
      .lean();
    if (!campaign) return res.status(404).json({ error: 'Campagne introuvable.' });
    return res.json({ success: true, data: campaign });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger cette campagne.' });
  }
});

router.post('/communications', async (req, res) => {
  let campaign = null;
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    campaign = await createCommunicationCampaign(req.body, actorId);
    const auditRecorded = await logAuditEvent(req, {
      scope: 'platform',
      actorId,
      action: 'communication.send_attempt',
      entityType: 'communication_campaign',
      entityId: String(campaign._id),
      changedFields: [],
    });
    if (!auditRecorded) {
      await AdminCommunicationCampaign.updateOne(
        { _id: campaign._id },
        { $set: { status: 'failed', finishedAt: new Date(), lastError: 'Journal d’audit indisponible.' } },
      );
      return res.status(503).json({ error: 'Campagne refusée : journal d’audit indisponible.' });
    }
    const queuedCampaign = await AdminCommunicationCampaign.findOneAndUpdate(
      { _id: campaign._id, status: 'draft' },
      { $set: { status: 'queued' } },
      { new: true },
    );
    if (!queuedCampaign) return res.status(409).json({ error: 'La campagne n’a pas pu être mise en file.' });
    const campaignData = queuedCampaign.toObject();
    delete campaignData.recipientIds;
    delete campaignData.leaseExpiresAt;
    return res.status(202).json({ success: true, data: campaignData });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de créer la campagne.' });
  }
});

router.patch('/businesses/:companyId/category', async (req, res) => {
  try {
    const companyId = String(req.params.companyId || '');
    const categoryKey = String(req.body?.categoryKey || '').trim();
    if (!mongoose.Types.ObjectId.isValid(companyId)) return res.status(400).json({ error: 'Identifiant de boutique invalide.' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const sessionId = String(req.get('X-Admin-Assistance-Session') || '').trim();
    const session = await findActiveAssistanceSession({ sessionId, actorId, companyId });
    if (!session) return res.status(403).json({ error: 'Session d’assistance invalide, expirée ou terminée.' });

    const [company, businessType] = await Promise.all([
      Company.findById(companyId).select('businessTypeId categoryId categoryIds platformConfig enabledModules updatedAt archive').lean(),
      BusinessType.findOne({ key: categoryKey, active: true }).select('key').lean(),
    ]);
    if (!company) return res.status(404).json({ error: 'Boutique introuvable.' });
    if (company.archive?.archivedAt) return res.status(403).json({ error: 'Restaure la boutique avant de modifier sa catégorie.' });
    if (!businessType) return res.status(400).json({ error: 'Catégorie inconnue ou désactivée.' });
    const changes = planBusinessCategoryTransfer(company, categoryKey);
    if (company.businessTypeId === categoryKey && company.categoryId === categoryKey
      && JSON.stringify(company.categoryIds || []) === JSON.stringify(changes.categoryIds)) {
      return res.json({ success: true, data: { _id: companyId, ...changes }, unchanged: true });
    }
    const auditEvent = {
      companyId,
      scope: 'platform',
      actorId,
      entityType: 'company',
      entityId: companyId,
      assistanceSessionId: session._id,
      changedFields: ['businessTypeId', 'categoryId', 'categoryIds'],
      previousValue: company.businessTypeId || company.categoryId || '',
      newValue: categoryKey,
      reason: session.reason,
    };
    if (!await logAuditEvent(req, { ...auditEvent, action: 'company.category_transfer_attempt' })) {
      return res.status(503).json({ error: 'Transfert refusé : journal d’audit indisponible.' });
    }
    if (!await findActiveAssistanceSession({ sessionId, actorId, companyId })) {
      return res.status(403).json({ error: 'Session d’assistance expirée ou terminée.' });
    }
    const updated = await Company.findOneAndUpdate(
      { _id: companyId, updatedAt: company.updatedAt || { $exists: false } },
      { $set: changes },
      { new: true, runValidators: true },
    ).select('_id businessTypeId categoryId categoryIds').lean();
    if (!updated) return res.status(409).json({ error: 'La boutique a été modifiée entre-temps. Actualise puis réessaie.' });
    if (!await logAuditEvent(req, { ...auditEvent, action: 'company.category_transfer' })) {
      return res.status(500).json({ error: 'Catégorie modifiée, mais l’audit de confirmation a échoué. Vérifie la boutique avant de réessayer.' });
    }
    return res.json({ success: true, data: updated });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de transférer la boutique.' });
  }
});

router.patch('/businesses/:companyId/archive', async (req, res) => {
  try {
    const companyId = String(req.params.companyId || '');
    if (!mongoose.Types.ObjectId.isValid(companyId)) return res.status(400).json({ error: 'Identifiant de boutique invalide.' });
    if (typeof req.body?.archive !== 'boolean') return res.status(400).json({ error: 'Action d’archivage invalide.' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const sessionId = String(req.get('X-Admin-Assistance-Session') || '').trim();
    const session = await findActiveAssistanceSession({ sessionId, actorId, companyId });
    if (!session) return res.status(403).json({ error: 'Session d’assistance invalide, expirée ou terminée.' });
    const company = await Company.findById(companyId).select('name setupStatus profileValidatedAt isDraft isVerified archive updatedAt').lean();
    if (!company) return res.status(404).json({ error: 'Boutique introuvable.' });
    if (String(req.body?.confirmationName || '').trim() !== String(company.name || '')) {
      return res.status(400).json({ error: 'Saisis le nom exact de la boutique pour confirmer.' });
    }
    const archiving = req.body.archive;
    const changes = archiving ? planBusinessArchive(company, actorId) : planBusinessRestore(company);
    const action = archiving ? 'company.archive' : 'company.restore';
    const auditEvent = {
      companyId,
      scope: 'platform',
      actorId,
      entityType: 'company',
      entityId: companyId,
      assistanceSessionId: session._id,
      changedFields: ['setupStatus', 'profileValidatedAt', 'isDraft', 'isVerified'],
      reason: session.reason,
    };
    if (!await logAuditEvent(req, { ...auditEvent, action: `${action}_attempt` })) {
      return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    }
    if (!await findActiveAssistanceSession({ sessionId, actorId, companyId })) {
      return res.status(403).json({ error: 'Session d’assistance expirée ou terminée.' });
    }
    const updated = await Company.findOneAndUpdate(
      { _id: companyId, updatedAt: company.updatedAt || { $exists: false } },
      { $set: changes },
      { new: true, runValidators: true },
    ).select('_id name setupStatus profileValidatedAt isDraft isVerified archive').lean();
    if (!updated) return res.status(409).json({ error: 'La boutique a été modifiée entre-temps. Actualise puis réessaie.' });
    if (!await logAuditEvent(req, { ...auditEvent, action })) {
      return res.status(500).json({ error: 'État de la boutique modifié, mais l’audit de confirmation a échoué. Vérifie avant de réessayer.' });
    }
    return res.json({ success: true, data: updated });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de modifier l’archivage de la boutique.' });
  }
});

router.patch('/businesses/:companyId/verification', async (req, res) => {
  try {
    const companyId = String(req.params.companyId || '');
    if (!mongoose.Types.ObjectId.isValid(companyId)) return res.status(400).json({ error: 'Identifiant de boutique invalide.' });
    if (typeof req.body?.isVerified !== 'boolean') return res.status(400).json({ error: 'État de vérification invalide.' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const sessionId = String(req.get('X-Admin-Assistance-Session') || '').trim();
    const session = await findActiveAssistanceSession({ sessionId, actorId, companyId });
    if (!session) return res.status(403).json({ error: 'Session d’assistance invalide, expirée ou terminée.' });

    const company = await Company.findById(companyId).select('name isVerified updatedAt archive').lean();
    if (!company) return res.status(404).json({ error: 'Boutique introuvable.' });
    if (company.archive?.archivedAt) return res.status(403).json({ error: 'Restaure la boutique avant de modifier sa vérification.' });
    if (company.isVerified === req.body.isVerified) return res.json({ success: true, unchanged: true, data: { _id: companyId, isVerified: company.isVerified } });

    const auditEvent = {
      companyId,
      scope: 'platform',
      actorId,
      entityType: 'company',
      entityId: companyId,
      assistanceSessionId: session._id,
      changedFields: ['isVerified'],
      previousValue: String(Boolean(company.isVerified)),
      newValue: String(req.body.isVerified),
      reason: session.reason,
    };
    if (!await logAuditEvent(req, { ...auditEvent, action: 'company.update_attempt' })) {
      return res.status(503).json({ error: 'Vérification refusée : journal d’audit indisponible.' });
    }
    if (!await findActiveAssistanceSession({ sessionId, actorId, companyId })) {
      return res.status(403).json({ error: 'Session d’assistance expirée ou terminée.' });
    }
    const updated = await Company.findOneAndUpdate(
      { _id: companyId, updatedAt: company.updatedAt || { $exists: false } },
      { $set: { isVerified: req.body.isVerified } },
      { new: true, runValidators: true },
    ).select('_id isVerified').lean();
    if (!updated) return res.status(409).json({ error: 'La boutique a été modifiée entre-temps. Actualise puis réessaie.' });
    if (!await logAuditEvent(req, { ...auditEvent, action: 'company.update' })) {
      return res.status(500).json({ error: 'Vérification modifiée, mais son audit de confirmation a échoué.' });
    }
    return res.json({ success: true, data: updated });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de modifier la vérification de la boutique.' });
  }
});

async function validateModuleKeys(moduleKeys) {
  const modules = await BusinessModule.find({ key: { $in: moduleKeys } })
    .select('key')
    .lean();
  const activeKeys = new Set(modules.map((module) => module.key));
  return moduleKeys.filter((key) => !activeKeys.has(key));
}

router.get('/catalog', async (req, res) => {
  try {
    const [businessTypes, businessModules] = await Promise.all([
      BusinessType.find({}).sort({ sortOrder: 1, key: 1 }).lean(),
      BusinessModule.find({}).sort({ sortOrder: 1, key: 1 }).lean(),
    ]);
    return res.json({ success: true, data: { businessTypes, businessModules } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger le catalogue admin.' });
  }
});

router.get('/overview', async (req, res) => {
  try {
    const last30Days = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [
      companies,
      users,
      customers,
      appointments,
      activeBusinessTypes,
      activeModules,
      companyTypes,
      unverifiedCompanies,
      pendingReports,
      orders,
      products,
      messages,
      notifications,
      newUsers30Days,
      newCompanies30Days,
      supportWaiting,
      supportUrgent,
      companySubscriptions,
      accountSubscriptions,
      rewardsTotals,
      revenueSummary,
    ] = await Promise.all([
      Company.countDocuments(),
      User.countDocuments(),
      Customer.countDocuments(),
      Appointment.countDocuments(),
      BusinessType.countDocuments({ active: true }),
      BusinessModule.countDocuments({ active: true }),
      Company.aggregate([
        {
          $group: {
            _id: {
              $ifNull: [
                { $cond: [{ $eq: ['$businessTypeId', ''] }, null, '$businessTypeId'] },
                '$categoryId',
              ],
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
        { $limit: 12 },
      ]),
      Company.countDocuments({ isVerified: false, 'archive.archivedAt': null }),
      Report.countDocuments({ status: 'pending' }),
      SalesOrder.countDocuments(),
      Product.countDocuments({ status: { $ne: 'archived' } }),
      Message.countDocuments(),
      Notification.countDocuments(),
      User.countDocuments({ createdAt: { $gte: last30Days } }),
      Company.countDocuments({ createdAt: { $gte: last30Days } }),
      SupportTicket.countDocuments({ status: { $in: ['new', 'open', 'awaiting_support'] } }),
      SupportTicket.countDocuments({ status: { $in: ['new', 'open', 'awaiting_support'] }, priority: 'urgent' }),
      CompanySubscription.countDocuments({ status: { $in: ['active', 'trialing'] } }),
      AccountSubscription.countDocuments({ status: { $in: ['active', 'trialing'] } }),
      GoOnRewardsAccount.aggregate([
        { $group: { _id: null, accounts: { $sum: 1 }, availablePoints: { $sum: '$availablePoints' } } },
      ]),
      SalesOrderPayment.aggregate([
        { $match: { status: { $in: ['captured', 'partially_refunded'] } } },
        { $group: {
          _id: '$currency',
          amountMinor: { $sum: { $subtract: ['$amountMinor', { $ifNull: ['$refundedMinor', 0] }] } },
          count: { $sum: 1 },
        } },
        { $sort: { amountMinor: -1 } },
      ]),
    ]);

    const types = await BusinessType.find({ key: { $in: companyTypes.map((item) => item._id).filter(Boolean) } })
      .select('key labels icon')
      .lean();
    const typeByKey = new Map(types.map((type) => [type.key, type]));
    const revenueByCurrency = (revenueSummary || []).map((row) => ({
      currency: row._id,
      amountMinor: row.amountMinor,
      count: row.count,
    }));

    return res.json({
      success: true,
      data: {
        totals: {
          companies,
          users,
          customers,
          appointments,
          activeBusinessTypes,
          activeModules,
          unverifiedCompanies,
          pendingReports,
          orders,
          products,
          messages,
          notifications,
          newUsers30Days,
          newCompanies30Days,
          supportWaiting,
          supportUrgent,
          activeSubscriptions: (companySubscriptions || 0) + (accountSubscriptions || 0),
          rewardsAccounts: rewardsTotals?.[0]?.accounts || 0,
          rewardsAvailablePoints: rewardsTotals?.[0]?.availablePoints || 0,
          capturedPayments: revenueByCurrency.reduce((sum, row) => sum + (row.count || 0), 0),
        },
        revenueByCurrency,
        companiesByType: companyTypes.map((item) => ({
          key: String(item._id || 'legacy'),
          label: typeByKey.get(String(item._id))?.labels?.en || String(item._id || 'Legacy'),
          icon: typeByKey.get(String(item._id))?.icon || '🏢',
          count: item.count,
        })),
      },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les statistiques plateforme.' });
  }
});

router.get('/live-users', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const now = new Date();
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const todayStart = new Date(now);
    todayStart.setUTCHours(0, 0, 0, 0);

    const [
      totalUsers,
      online,
      lastHour,
      last24h,
      last7d,
      last30d,
      newToday,
      new7d,
      new30d,
      suspendedTotal,
      onlineUsers,
      languageRows,
    ] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ lastActiveAt: { $gte: fiveMinutesAgo } }),
      User.countDocuments({ lastActiveAt: { $gte: oneHourAgo } }),
      User.countDocuments({ lastActiveAt: { $gte: oneDayAgo } }),
      User.countDocuments({ lastActiveAt: { $gte: sevenDaysAgo } }),
      User.countDocuments({ lastActiveAt: { $gte: thirtyDaysAgo } }),
      User.countDocuments({ createdAt: { $gte: todayStart } }),
      User.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
      User.countDocuments({ createdAt: { $gte: thirtyDaysAgo } }),
      User.countDocuments({ adminAccessStatus: 'suspended' }),
      User.find({ lastActiveAt: { $gte: fiveMinutesAgo } })
        .select('_id name email phone avatar language lastActiveAt createdAt firebaseUid +adminAccessStatus')
        .sort({ lastActiveAt: -1, _id: -1 })
        .limit(60)
        .lean(),
      User.aggregate([
        { $match: { lastActiveAt: { $gte: thirtyDaysAgo } } },
        { $group: { _id: { $ifNull: ['$language', 'unknown'] }, count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
        { $limit: 8 },
      ]),
    ]);

    const onlineUserIds = onlineUsers.map((user) => user._id);
    const businessesByUser = new Map(onlineUserIds.map((id) => [String(id), new Set()]));
    if (onlineUserIds.length) {
      const [ownedBusinesses, employeeRows] = await Promise.all([
        Company.find({ ownerId: { $in: onlineUserIds } }).select('_id ownerId').lean(),
        Employee.find({ userId: { $in: onlineUserIds }, status: 'active' }).select('userId companyId').lean(),
      ]);
      for (const business of ownedBusinesses) businessesByUser.get(String(business.ownerId))?.add(String(business._id));
      for (const employee of employeeRows) businessesByUser.get(String(employee.userId))?.add(String(employee.companyId));
    }

    return res.json({
      success: true,
      data: {
        generatedAt: now.toISOString(),
        onlineWindowMinutes: 5,
        refreshSeconds: 15,
        stats: {
          online,
          lastHour,
          last24h,
          last7d,
          last30d,
          totalUsers,
          newToday,
          new7d,
          new30d,
          suspendedTotal,
        },
        onlineUsers: onlineUsers.map((user) => ({
          _id: user._id,
          name: user.name || '',
          email: user.email || '',
          phone: user.phone || '',
          avatar: user.avatar || '',
          language: user.language || '',
          lastActiveAt: user.lastActiveAt || null,
          createdAt: user.createdAt || null,
          adminAccessStatus: user.adminAccessStatus || 'active',
          isSuperAdmin: superAdminMiddleware.isSuperAdmin({ uid: user.firebaseUid }),
          businessCount: businessesByUser.get(String(user._id))?.size || 0,
        })),
        languages: languageRows.map((row) => ({
          language: row._id || 'unknown',
          count: row.count,
        })),
      },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les utilisateurs connectés.' });
  }
});

router.get('/store-downloads', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const refresh = ['1', 'true', 'yes'].includes(String(req.query.refresh || '').toLowerCase());
    const data = await getStoreDownloads({ refresh });
    return res.json({ success: true, data });
  } catch (error) {
    console.error('Store downloads load failed:', error?.message || error);
    return res.status(500).json({ error: 'Impossible de charger les téléchargements des stores.' });
  }
});

router.get('/restaurant-payments', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const match = {};
    if (req.query.companyId) {
      if (!mongoose.Types.ObjectId.isValid(String(req.query.companyId))) {
        return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
      }
      match.companyId = new mongoose.Types.ObjectId(String(req.query.companyId));
    }
    const methods = new Set(['cash', 'bank_transfer', 'card_manual', 'mobile_money_manual', 'other', 'stripe', 'paypal']);
    if (req.query.method && methods.has(String(req.query.method))) match.method = String(req.query.method);
    if (req.query.status && ['captured', 'refunded'].includes(String(req.query.status))) match.status = String(req.query.status);
    if (req.query.currency) {
      match.currency = String(req.query.currency).trim().toUpperCase().slice(0, 3);
    }
    if (req.query.dateFrom || req.query.dateTo) {
      match.receivedAt = {};
      if (req.query.dateFrom) {
        const dateFrom = new Date(String(req.query.dateFrom));
        if (Number.isNaN(dateFrom.getTime())) return res.status(400).json({ error: 'Date de début invalide.' });
        match.receivedAt.$gte = dateFrom;
      }
      if (req.query.dateTo) {
        const dateTo = new Date(String(req.query.dateTo));
        if (Number.isNaN(dateTo.getTime())) return res.status(400).json({ error: 'Date de fin invalide.' });
        dateTo.setUTCHours(23, 59, 59, 999);
        match.receivedAt.$lte = dateTo;
      }
    }

    const search = String(req.query.search || '').trim().slice(0, 100);
    const pipeline = [{ $match: match }];
    pipeline.push(
      { $lookup: { from: 'companies', localField: 'companyId', foreignField: '_id', as: 'company' } },
      { $lookup: { from: 'salesorders', localField: 'salesOrderId', foreignField: '_id', as: 'salesOrder' } },
      { $lookup: { from: 'users', localField: 'recordedBy', foreignField: '_id', as: 'recordedByUser' } },
      { $set: {
        companyId: { $arrayElemAt: ['$company', 0] },
        salesOrderId: { $arrayElemAt: ['$salesOrder', 0] },
        recordedBy: { $arrayElemAt: ['$recordedByUser', 0] },
      } },
    );
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      pipeline.push({ $match: { $or: [
        { idempotencyKey: regex },
        { reference: regex },
        { 'salesOrderId.orderNumber': regex },
        { 'companyId.name': regex },
        { 'recordedBy.name': regex },
        { 'recordedBy.email': regex },
      ] } });
    }
    pipeline.push({ $facet: {
      data: [
        { $sort: { receivedAt: -1, _id: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $project: {
          company: 0, salesOrder: 0, recordedByUser: 0,
          'companyId.categoryId': 0, 'companyId.categoryIds': 0,
          'recordedBy.firebaseUid': 0, 'recordedBy.password': 0,
          'salesOrderId.lines': 0, 'salesOrderId.deliveryAddress': 0,
        } },
      ],
      count: [{ $count: 'total' }],
      summary: [{ $group: {
        _id: { currency: '$currency', status: '$status' },
        count: { $sum: 1 },
        amountMinor: { $sum: '$amountMinor' },
      } }],
    } });

    const [result] = await SalesOrderPayment.aggregate(pipeline);
    const data = (result?.data || []).map((payment) => ({
      ...payment,
      idempotencyKey: undefined,
      providerTransactionId: payment.providerTransactionId
        ? `•••• ${String(payment.providerTransactionId).slice(-8)}`
        : '',
      companyId: payment.companyId ? { _id: payment.companyId._id, name: payment.companyId.name } : null,
      salesOrderId: payment.salesOrderId ? {
        _id: payment.salesOrderId._id,
        orderNumber: payment.salesOrderId.orderNumber,
        tableNumber: payment.salesOrderId.tableNumber,
        channel: payment.salesOrderId.channel,
        paymentStatus: payment.salesOrderId.paymentStatus,
        totalMinor: payment.salesOrderId.totalMinor,
      } : null,
      recordedBy: payment.recordedBy ? { _id: payment.recordedBy._id, name: payment.recordedBy.name, email: payment.recordedBy.email } : null,
    }));
    const total = result?.count?.[0]?.total || 0;
    const summary = (result?.summary || []).map((row) => ({
      currency: row._id.currency,
      status: row._id.status,
      count: row.count,
      amountMinor: row.amountMinor,
    }));
    return res.json({
      success: true,
      data,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      summary,
      totalsByCurrency: summary
        .filter((row) => row.status === 'captured')
        .map((row) => ({ currency: row.currency, count: row.count, amountMinor: row.amountMinor })),
    });
  } catch (error) {
    console.error('Impossible de charger les paiements restaurant:', error);
    return res.status(500).json({ error: 'Impossible de charger les paiements restaurant.' });
  }
});

router.get('/businesses', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = {};
    const search = String(req.query.q || '').trim().slice(0, 100);
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.name = new RegExp(escaped, 'i');
    }
    if (req.query.businessTypeId) {
      filter.businessTypeId = String(req.query.businessTypeId).trim().slice(0, 48);
    }
    const setupStatus = String(req.query.setupStatus || '').trim().toLowerCase();
    if (setupStatus) {
      if (!['draft', 'ready', 'archived'].includes(setupStatus)) return res.status(400).json({ error: 'Filtre de configuration invalide.' });
      filter.setupStatus = setupStatus;
    }
    const verification = String(req.query.verification || '').trim().toLowerCase();
    if (verification) {
      if (!['verified', 'unverified'].includes(verification)) return res.status(400).json({ error: 'Filtre de vérification invalide.' });
      filter.isVerified = verification === 'verified';
    }

    const [businesses, total] = await Promise.all([
      Company.find(filter)
        .select('_id name businessTypeId categoryId isVerified setupStatus createdAt ownerId')
        .populate('ownerId', 'name')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Company.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      data: businesses,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les entreprises.' });
  }
});

router.get('/orders', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = {};
    const status = String(req.query.status || '').trim().toLowerCase();
    if (status && status !== 'all') {
      if (!['draft', 'confirmed', 'ready', 'fulfilled', 'cancelled'].includes(status)) {
        return res.status(400).json({ error: 'Filtre de commande invalide.' });
      }
      filter.status = status;
    }
    const search = String(req.query.q || '').trim().slice(0, 100);
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { orderNumber: new RegExp(escaped, 'i') },
        { 'customer.name': new RegExp(escaped, 'i') },
        { 'customer.email': new RegExp(escaped, 'i') },
      ];
    }
    const companyId = String(req.query.companyId || '').trim();
    if (companyId) {
      if (!mongoose.Types.ObjectId.isValid(companyId)) return res.status(400).json({ error: 'Identifiant de boutique invalide.' });
      filter.companyId = companyId;
    }

    const [orders, total] = await Promise.all([
      SalesOrder.find(filter)
        .select('_id companyId customerId orderNumber status channel fulfillmentType tableNumber deliveryAddress paymentMethod paymentStatus paidMinor currency lines totalMinor confirmedAt readyAt fulfilledAt cancelledAt createdAt updatedAt notes')
        .populate('companyId', 'name')
        .populate('customerId', 'name email')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SalesOrder.countDocuments(filter),
    ]);

    return res.json({ success: true, data: orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les commandes.' });
  }
});

router.get('/orders', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = {};
    const status = String(req.query.status || '').trim().toLowerCase();
    if (status && status !== 'all') {
      if (!['draft', 'confirmed', 'ready', 'fulfilled', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Filtre de commande invalide.' });
      filter.status = status;
    }
    const search = String(req.query.q || '').trim().slice(0, 100);
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { orderNumber: new RegExp(escaped, 'i') },
        { 'customer.name': new RegExp(escaped, 'i') },
        { 'customer.email': new RegExp(escaped, 'i') },
      ];
    }
    const [orders, total] = await Promise.all([
      SalesOrder.find(filter)
        .select('_id companyId customerId orderNumber status channel fulfillmentType tableNumber deliveryAddress paymentMethod paymentStatus paidMinor currency lines totalMinor confirmedAt readyAt fulfilledAt cancelledAt createdAt updatedAt notes')
        .populate('companyId', 'name')
        .populate('customerId', 'name email')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SalesOrder.countDocuments(filter),
    ]);
    return res.json({ success: true, data: orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les commandes.' });
  }
});

router.get('/users', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const search = String(req.query.q || '').trim().slice(0, 100);
    const status = String(req.query.status || '').trim().toLowerCase();
    if (status && !['active', 'suspended'].includes(status)) {
      return res.status(400).json({ error: 'Filtre d’accès utilisateur invalide.' });
    }
    const conditions = [];
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      conditions.push({ $or: [{ name: new RegExp(escaped, 'i') }, { email: new RegExp(escaped, 'i') }] });
    }
    if (status === 'active') conditions.push({ $or: [{ adminAccessStatus: 'active' }, { adminAccessStatus: { $exists: false } }] });
    if (status === 'suspended') conditions.push({ adminAccessStatus: 'suspended' });
    const filter = conditions.length ? { $and: conditions } : {};

    const [users, total] = await Promise.all([
      User.find(filter)
        .select('_id name email avatar lastActiveAt createdAt +adminAccessStatus')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);
    const userIds = users.map((user) => user._id);
    const businessesByUser = new Map(userIds.map((id) => [String(id), new Set()]));
    if (userIds.length) {
      const [ownedBusinesses, employeeRows] = await Promise.all([
        Company.find({ ownerId: { $in: userIds } }).select('_id ownerId').lean(),
        Employee.find({ userId: { $in: userIds }, status: 'active' }).select('userId companyId').lean(),
      ]);
      for (const business of ownedBusinesses) businessesByUser.get(String(business.ownerId))?.add(String(business._id));
      for (const employee of employeeRows) businessesByUser.get(String(employee.userId))?.add(String(employee.companyId));
    }

    return res.json({
      success: true,
      data: users.map((user) => ({
        ...user,
        adminAccessStatus: user.adminAccessStatus || 'active',
        businessCount: businessesByUser.get(String(user._id))?.size || 0,
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les comptes utilisateurs.' });
  }
});

router.get('/users/:userId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.userId)) return res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
    const user = await User.findById(req.params.userId)
      .select('_id name email firebaseUid avatar bio language lastActiveAt createdAt +adminAccessStatus +adminAccessChangedAt +adminAccessChangedBy +adminAccessReason')
      .populate('adminAccessChangedBy', 'name email')
      .lean();
    if (!user) return res.status(404).json({ error: 'Compte utilisateur introuvable.' });

    const [
      ownedBusinesses,
      memberships,
      appointmentsSent,
      appointmentsReceived,
      messagesSent,
      messagesReceived,
      notificationsTotal,
      notificationsUnread,
    ] = await Promise.all([
      Company.find({ ownerId: user._id }).select('_id name businessTypeId isVerified setupStatus createdAt').lean(),
      Employee.find({ userId: user._id, status: 'active' })
        .select('companyId roleId')
        .populate('companyId', '_id name businessTypeId isVerified setupStatus')
        .populate('roleId', 'name key')
        .lean(),
      Appointment.countDocuments({ senderId: user._id }),
      Appointment.countDocuments({ receiverId: user._id }),
      Message.countDocuments({ senderId: user._id }),
      Message.countDocuments({ receiverId: user._id }),
      Notification.countDocuments({ receiverId: user._id }),
      Notification.countDocuments({ receiverId: user._id, read: false }),
    ]);
    const businesses = new Map(ownedBusinesses.map((business) => [String(business._id), { ...business, accessRole: 'Owner' }]));
    for (const membership of memberships) {
      if (membership.companyId && !businesses.has(String(membership.companyId._id))) {
        businesses.set(String(membership.companyId._id), {
          ...membership.companyId,
          accessRole: membership.roleId?.name || 'Team member',
        });
      }
    }

    return res.json({
      success: true,
      data: {
        ...user,
        firebaseUid: undefined,
        isCurrentAdmin: user.firebaseUid === req.user?.uid,
        adminAccessStatus: user.adminAccessStatus || 'active',
        businesses: [...businesses.values()],
        statistics: {
          appointmentsSent,
          appointmentsReceived,
          messagesSent,
          messagesReceived,
          notificationsTotal,
          notificationsUnread,
        },
      },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger le compte utilisateur.' });
  }
});

router.patch('/users/:userId/access', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.userId)) return res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
    const status = String(req.body?.status || '').trim().toLowerCase();
    const reason = String(req.body?.reason || '').trim();
    if (!['active', 'suspended'].includes(status)) return res.status(400).json({ error: 'Statut d’accès invalide.' });
    if (reason.length < 8 || reason.length > 500) return res.status(400).json({ error: 'Le motif doit contenir entre 8 et 500 caractères.' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;

    const user = await User.findById(req.params.userId)
      .select('_id name email firebaseUid +adminAccessStatus')
      .lean();
    if (!user) return res.status(404).json({ error: 'Compte utilisateur introuvable.' });
    if (String(user._id) === String(actorId) && status === 'suspended') {
      return res.status(400).json({ error: 'Vous ne pouvez pas suspendre votre propre compte.' });
    }
    if (status === 'suspended' && superAdminMiddleware.isSuperAdmin({ uid: user.firebaseUid })) {
      return res.status(400).json({ error: 'Impossible de suspendre un compte Super Admin.' });
    }
    if ((user.adminAccessStatus || 'active') === status) {
      return res.json({ success: true, unchanged: true, data: {
        _id: user._id,
        name: user.name,
        email: user.email,
        adminAccessStatus: status,
      } });
    }

    const changedAt = new Date();
    const updated = await User.findByIdAndUpdate(
      user._id,
      { $set: { adminAccessStatus: status, adminAccessChangedAt: changedAt, adminAccessChangedBy: actorId, adminAccessReason: reason } },
      { new: true, runValidators: true },
    )
      .select('_id name email adminAccessStatus adminAccessChangedAt adminAccessChangedBy adminAccessReason')
      .populate('adminAccessChangedBy', 'name email')
      .lean();
    const auditRecorded = await logAuditEvent(req, {
      scope: 'platform',
      actorId,
      action: 'user.access.update',
      entityType: 'user',
      entityId: String(user._id),
      changedFields: ['adminAccessStatus'],
      reason,
    });
    if (!auditRecorded) {
      return res.status(500).json({ error: 'Accès modifié, mais son audit a échoué. Actualise le compte avant de réessayer.' });
    }
    return res.json({ success: true, data: updated });
  } catch (error) {
    console.error('Admin user access update failed:', error?.message || error);
    return res.status(500).json({ error: 'Impossible de modifier l’accès de ce compte.' });
  }
});

router.get('/users/:userId/activity', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.userId)) return res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
    const userId = new mongoose.Types.ObjectId(req.params.userId);
    const type = String(req.query.type || '').trim().toLowerCase();
    if (!['appointments', 'messages', 'notifications'].includes(type)) {
      return res.status(400).json({ error: 'Type de statistique invalide.' });
    }
    if (!(await User.exists({ _id: userId }))) return res.status(404).json({ error: 'Compte utilisateur introuvable.' });

    if (type === 'appointments') {
      const appointments = await Appointment.find({ $or: [{ senderId: userId }, { receiverId: userId }] })
        .select('_id companyId senderId receiverId status type date message serviceSelection serviceSelections paymentStatus totalMinor currency createdAt')
        .populate('companyId', '_id name')
        .populate('senderId', 'name')
        .populate('receiverId', 'name')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      return res.json({
        success: true,
        data: appointments.map((appointment) => ({
          _id: appointment._id,
          companyId: appointment.companyId?._id || appointment.companyId || null,
          companyName: appointment.companyId?.name || 'Boutique supprimée',
          direction: String(appointment.senderId?._id || appointment.senderId) === String(userId) ? 'sent' : 'received',
          senderName: appointment.senderId?.name || 'Utilisateur inconnu',
          receiverName: appointment.receiverId?.name || 'Utilisateur inconnu',
          status: appointment.status,
          type: appointment.type,
          date: appointment.date,
          message: appointment.message,
          serviceSelection: appointment.serviceSelection || null,
          serviceSelections: appointment.serviceSelections || [],
          paymentStatus: appointment.paymentStatus,
          totalMinor: appointment.totalMinor,
          currency: appointment.currency,
          createdAt: appointment.createdAt,
        })),
      });
    }

    if (type === 'messages') {
      const messages = await Message.find({ $or: [{ senderId: userId }, { receiverId: userId }] })
        .select('_id companyId senderId receiverId text attachmentName attachmentMime createdAt')
        .populate('companyId', '_id name')
        .populate('senderId', 'name')
        .populate('receiverId', 'name')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      return res.json({
        success: true,
        data: messages.map((message) => {
          const direction = String(message.senderId?._id || message.senderId) === String(userId) ? 'sent' : 'received';
          return {
            _id: message._id,
            companyId: message.companyId?._id || message.companyId || null,
            companyName: message.companyId?.name || 'Boutique supprimée',
            direction,
            senderName: message.senderId?.name || 'Utilisateur inconnu',
            receiverName: message.receiverId?.name || 'Utilisateur inconnu',
            text: message.text || '',
            attachmentName: message.attachmentName || '',
            attachmentMime: message.attachmentMime || '',
            createdAt: message.createdAt,
          };
        }),
      });
    }

    const notifications = await Notification.find({ receiverId: userId })
      .select('_id title message type read createdAt companyId businessId')
      .populate('companyId', '_id name')
      .populate('businessId', '_id name')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.json({
      success: true,
      data: notifications.map((notification) => ({
        _id: notification._id,
        title: notification.title || 'Notification',
        message: notification.message || '',
        type: notification.type,
        read: Boolean(notification.read),
        companyId: notification.companyId?._id || notification.businessId?._id || notification.businessId || notification.companyId || null,
        companyName: notification.companyId?.name || notification.businessId?.name || '',
        createdAt: notification.createdAt,
      })),
    });
  } catch (error) {
    console.error('Admin user activity load error:', error?.message || error);
    return res.status(500).json({ error: 'Impossible de charger l’activité du compte utilisateur.' });
  }
});

router.get('/moderation/reports', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = {};
    const status = String(req.query.status || '').trim().toLowerCase();
    if (status && status !== 'all') {
      if (!['pending', 'reviewed', 'dismissed'].includes(status)) return res.status(400).json({ error: 'Filtre de modération invalide.' });
      filter.status = status;
    }
    const targetType = String(req.query.targetType || '').trim().toLowerCase();
    if (targetType) {
      if (!['company', 'service', 'user', 'review'].includes(targetType)) return res.status(400).json({ error: 'Type de contenu invalide.' });
      filter.targetType = targetType;
    }
    const [reports, total, pendingCount] = await Promise.all([
      Report.find(filter)
        .populate('reporterId', 'name email')
        .populate('reviewedBy', 'name email')
        .sort({ status: 1, createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Report.countDocuments(filter),
      Report.countDocuments({ status: 'pending' }),
    ]);
    return res.json({ success: true, data: reports, pendingCount, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger la file de modération.' });
  }
});

router.patch('/moderation/reports/:reportId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.reportId)) return res.status(400).json({ error: 'Identifiant de signalement invalide.' });
    const status = String(req.body?.status || '').trim().toLowerCase();
    const reviewNote = String(req.body?.reviewNote || '').trim();
    if (!['reviewed', 'dismissed'].includes(status)) return res.status(400).json({ error: 'Décision de modération invalide.' });
    if (reviewNote.length < 8 || reviewNote.length > 500) return res.status(400).json({ error: 'La note de décision doit contenir entre 8 et 500 caractères.' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const currentReport = await Report.findById(req.params.reportId).select('_id targetType targetId status').lean();
    if (!currentReport) return res.status(404).json({ error: 'Signalement introuvable.' });
    if (currentReport.status !== 'pending') return res.status(409).json({ error: 'Ce signalement a déjà été traité.' });

    const action = status === 'reviewed' ? 'moderation.report.review' : 'moderation.report.dismiss';
    const entityId = `${currentReport.targetType}:${currentReport.targetId}`.slice(0, 80);
    const auditBase = {
      scope: 'platform', actorId, action, entityType: 'moderation_report', entityId,
      changedFields: ['status', 'reviewNote'], reason: reviewNote,
    };
    if (!await logAuditEvent(req, { ...auditBase, action: `${action}_attempt` })) {
      return res.status(503).json({ error: 'Décision refusée : journal d’audit indisponible.' });
    }
    const report = await Report.findOneAndUpdate(
      { _id: currentReport._id, status: 'pending' },
      { $set: { status, reviewNote, reviewedBy: actorId, reviewedAt: new Date() } },
      { new: true, runValidators: true },
    ).populate('reporterId', 'name email').populate('reviewedBy', 'name email').lean();
    if (!report) return res.status(409).json({ error: 'Ce signalement a déjà été traité par un autre administrateur.' });
    if (!await logAuditEvent(req, auditBase)) {
      return res.status(500).json({ error: 'Décision enregistrée, mais la confirmation d’audit a échoué.' });
    }
    return res.json({ success: true, data: report });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’enregistrer la décision de modération.' });
  }
});

router.patch('/subscriptions/:targetType/:targetId/:action', async (req, res) => {
  try {
    const { targetType, targetId, action } = req.params;
    if (!['company', 'user'].includes(targetType) || !mongoose.Types.ObjectId.isValid(targetId)) {
      return res.status(400).json({ error: 'Cible d’abonnement invalide.' });
    }
    if (!['cancel', 'resume'].includes(action)) return res.status(400).json({ error: 'Action d’abonnement invalide.' });
    if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Stripe n’est pas configuré.' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const sessionId = String(req.get('X-Admin-Assistance-Session') || '').trim();
    const session = await findActiveAssistanceSession({ sessionId, actorId, ...(targetType === 'company' ? { companyId: targetId } : { userId: targetId }) });
    if (!session) return res.status(403).json({ error: 'Session d’assistance invalide, expirée ou terminée.' });

    const Model = targetType === 'company' ? CompanySubscription : AccountSubscription;
    const targetField = targetType === 'company' ? 'companyId' : 'userId';
    const subscription = await Model.findOne({ [targetField]: targetId }).select('+stripeSubscriptionId');
    if (!subscription?.stripeSubscriptionId || !['active', 'trialing'].includes(subscription.status)) {
      return res.status(409).json({ error: 'Aucun abonnement Stripe actif pour cette cible.' });
    }
    if (action === 'cancel' && subscription.cancelAtPeriodEnd) return res.status(409).json({ error: 'L’abonnement est déjà prévu pour annulation.' });
    if (action === 'resume' && !subscription.cancelAtPeriodEnd) return res.status(409).json({ error: 'L’abonnement n’est pas en attente d’annulation.' });

    const auditBase = {
      scope: 'platform', actorId, action: `subscription.${action}`, entityType: targetType,
      entityId: String(targetId), changedFields: ['cancelAtPeriodEnd'], reason: session.reason,
      assistanceSessionId: session._id,
    };
    if (!await logAuditEvent(req, { ...auditBase, action: `subscription.${action}_attempt` })) {
      return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    }
    if (!await findActiveAssistanceSession({ sessionId, actorId, ...(targetType === 'company' ? { companyId: targetId } : { userId: targetId }) })) {
      return res.status(403).json({ error: 'Session d’assistance expirée ou terminée.' });
    }
    try {
      const Stripe = require('stripe');
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
      await stripe.subscriptions.update(subscription.stripeSubscriptionId, { cancel_at_period_end: action === 'cancel' });
    } catch (stripeError) {
      return res.status(502).json({ error: 'Stripe n’a pas confirmé le changement; l’abonnement local reste inchangé.' });
    }
    subscription.cancelAtPeriodEnd = action === 'cancel';
    subscription.cancelledAt = action === 'cancel' ? new Date() : null;
    await subscription.save();
    if (!await logAuditEvent(req, auditBase)) {
      return res.status(500).json({ error: 'Stripe a confirmé le changement, mais son audit de résultat a échoué.' });
    }
    return res.json({ success: true, data: {
      targetType, targetId, plan: subscription.plan, billingCycle: subscription.billingCycle,
      status: subscription.status, cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      currentPeriodEnd: subscription.currentPeriodEnd, cancelledAt: subscription.cancelledAt,
    } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de modifier l’abonnement.' });
  }
});

router.get('/subscriptions', async (req, res) => {
  try {
    const [companySubscriptions, accountSubscriptions] = await Promise.all([
      CompanySubscription.find({})
        .select('companyId ownerId plan billingCycle status trialStartedAt trialEndsAt currentPeriodStart currentPeriodEnd cancelAtPeriodEnd cancelledAt lastInvoiceStatus createdAt updatedAt +stripeSubscriptionId')
        .populate('companyId', 'name')
        .populate('ownerId', 'name email')
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean(),
      AccountSubscription.find({})
        .select('userId plan billingCycle status trialStartedAt trialEndsAt currentPeriodStart currentPeriodEnd cancelAtPeriodEnd cancelledAt lastInvoiceStatus gracePeriod createdAt updatedAt +stripeSubscriptionId')
        .populate('userId', 'name email')
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean(),
    ]);
    const data = [
      ...companySubscriptions.map(({ stripeSubscriptionId, ...subscription }) => ({
        ...subscription,
        targetType: 'company',
        targetId: String(subscription.companyId?._id || subscription.companyId || ''),
        displayName: subscription.companyId?.name || 'Boutique',
        accountName: subscription.ownerId?.name || subscription.ownerId?.email || 'Propriétaire',
        stripeManaged: Boolean(stripeSubscriptionId),
      })),
      ...accountSubscriptions.map(({ stripeSubscriptionId, ...subscription }) => ({
        ...subscription,
        graceActive: Boolean(effectiveSubscription(subscription)?.complimentaryAccess),
        effectivePlan: effectiveSubscription(subscription)?.plan,
        targetType: 'user',
        targetId: String(subscription.userId?._id || subscription.userId || ''),
        displayName: subscription.userId?.name || subscription.userId?.email || 'Compte utilisateur',
        accountName: subscription.userId?.email || '',
        stripeManaged: Boolean(stripeSubscriptionId),
      })),
    ].sort((first, second) => new Date(second.updatedAt || second.createdAt) - new Date(first.updatedAt || first.createdAt));
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les abonnements.' });
  }
});

router.post('/subscriptions/grace', async (req, res) => {
  try {
    const grace = normalizeGraceInput(req.body);
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Adresse e-mail du compte invalide.' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const user = await User.findOne({ email }).select('_id');
    if (!user) return res.status(404).json({ error: 'Compte introuvable. Le bénéficiaire doit déjà avoir un compte GoOn.' });
    const current = await AccountSubscription.findOne({ userId: user._id }).lean();
    if (['active', 'trialing'].includes(current?.status)) return res.status(409).json({ error: 'Ce compte possède déjà un abonnement actif. La facturation reste inchangée.' });
    const audit = { scope: 'platform', actorId, action: 'subscription.grace_grant', entityType: 'user', entityId: String(user._id), reason: grace.reason, changedFields: ['gracePeriod'], newValue: `${grace.plan}:${grace.endsAt.toISOString()}` };
    if (!await logAuditEvent(req, { ...audit, action: 'subscription.grace_grant_attempt' })) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    const subscription = await AccountSubscription.findOneAndUpdate(
      { userId: user._id, status: { $nin: ['active', 'trialing'] } },
      { $set: { gracePeriod: { ...grace, grantedBy: actorId } }, $setOnInsert: { userId: user._id } },
      { upsert: !current, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    if (!subscription) return res.status(409).json({ error: 'L’abonnement a changé. Actualisez avant de réessayer.' });
    if (!await logAuditEvent(req, audit)) return res.status(500).json({ error: 'Accès accordé, mais son audit de résultat a échoué. Actualisez la liste avant de réessayer.' });
    return res.json({ success: true, data: { userId: String(user._id), plan: grace.plan, endsAt: grace.endsAt } });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'Ce compte a été modifié. Actualisez avant de réessayer.' });
    return res.status(error.status || 500).json({ error: error.status === 400 ? error.message : 'Impossible d’accorder la période de grâce.' });
  }
});

router.delete('/subscriptions/grace/:userId', async (req, res) => {
  try {
    const userId = String(req.params.userId || '');
    const reason = String(req.body?.reason || '').trim();
    if (!mongoose.Types.ObjectId.isValid(userId) || reason.length < 8 || reason.length > 500) return res.status(400).json({ error: 'Compte ou motif invalide (8 à 500 caractères).' });
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const audit = { scope: 'platform', actorId, action: 'subscription.grace_revoke', entityType: 'user', entityId: userId, reason, changedFields: ['gracePeriod'] };
    if (!await logAuditEvent(req, { ...audit, action: 'subscription.grace_revoke_attempt' })) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    const result = await AccountSubscription.updateOne({ userId, 'gracePeriod.endsAt': { $gt: new Date() }, 'gracePeriod.revokedAt': null }, { $set: { 'gracePeriod.revokedAt': new Date() } });
    if (!result.matchedCount) return res.status(404).json({ error: 'Aucune période de grâce en cours.' });
    if (!await logAuditEvent(req, audit)) return res.status(500).json({ error: 'Accès révoqué, mais son audit de résultat a échoué. Actualisez la liste.' });
    return res.json({ success: true });
  } catch (_) { return res.status(500).json({ error: 'Impossible de révoquer la période de grâce.' }); }
});

router.get('/rewards/rules', async (_req, res) => {
  try {
    const stored = await GoOnRewardsRule.findOne({ key: 'paid_order' }).lean();
    return res.json({ success: true, data: stored || { key: 'paid_order', enabled: false, pointsPerMajorUnit: 1, maxPointsPerOrder: 10000 } });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les règles GoOn Rewards.' }); }
});

router.patch('/rewards/rules/paid_order', async (req, res) => {
  try {
    const { enabled, pointsPerMajorUnit, maxPointsPerOrder } = req.body || {};
    if (typeof enabled !== 'boolean'
      || !Number.isSafeInteger(pointsPerMajorUnit) || pointsPerMajorUnit < 1 || pointsPerMajorUnit > 1000
      || !Number.isSafeInteger(maxPointsPerOrder) || maxPointsPerOrder < 1 || maxPointsPerOrder > 10000000) {
      return res.status(400).json({ error: 'Activez ou désactivez la règle et indiquez un taux de 1 à 1 000 points par unité monétaire et un plafond de 1 à 10 000 000 points.' });
    }
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const previousRule = await GoOnRewardsRule.findOne({ key: 'paid_order' }).lean();
    const previousValue = previousRule ? `enabled=${previousRule.enabled ? 1 : 0};rate=${previousRule.pointsPerMajorUnit};cap=${previousRule.maxPointsPerOrder}` : '';
    const newValue = `enabled=${enabled ? 1 : 0};rate=${pointsPerMajorUnit};cap=${maxPointsPerOrder}`;
    const changedFields = ['enabled', 'pointsPerMajorUnit', 'maxPointsPerOrder'];
    const audit = { scope: 'platform', actorId, action: 'rewards.rule.update', entityType: 'rewards_rule', entityId: 'paid_order', changedFields, previousValue, newValue };
    if (!await logAuditEvent(req, { ...audit, action: 'rewards.rule.update_attempt' })) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    const rule = await GoOnRewardsRule.findOneAndUpdate(
      { key: 'paid_order' },
      { $set: { enabled, pointsPerMajorUnit, maxPointsPerOrder, updatedBy: actorId }, $setOnInsert: { key: 'paid_order' } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    ).lean();
    if (!await logAuditEvent(req, audit)) return res.status(500).json({ error: 'Règle enregistrée, mais son audit de résultat a échoué.' });
    return res.json({ success: true, data: rule });
  } catch (_) { return res.status(500).json({ error: 'Impossible de modifier la règle GoOn Rewards.' }); }
});

// Fixed-amount rules: signup, profile, confirmed visit, verified review, referral.
// The paid-order route above stays unchanged for existing clients.
router.get('/rewards/rules/events', async (_req, res) => {
  try {
    return res.json({ success: true, data: await getEventRules() });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les règles d’événements GoOn Rewards.' }); }
});

router.patch('/rewards/rules/:key', async (req, res) => {
  const key = String(req.params.key || '');
  if (!EVENT_RULE_KEYS.includes(key)) return res.status(404).json({ error: 'Règle GoOn Rewards inconnue.' });
  let fields;
  try {
    fields = normalizeEventRulePayload(key, req.body);
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const previousRule = await GoOnRewardsRule.findOne({ key }).lean();
    const previousValue = previousRule ? `enabled=${previousRule.enabled ? 1 : 0};points=${Number(previousRule.fixedPoints || 0)}` : '';
    const newValue = `enabled=${fields.enabled ? 1 : 0};points=${fields.fixedPoints}`;
    const audit = { scope: 'platform', actorId, action: 'rewards.rule.update', entityType: 'rewards_rule', entityId: key, changedFields: ['enabled', 'fixedPoints'], previousValue, newValue };
    if (!await logAuditEvent(req, { ...audit, action: 'rewards.rule.update_attempt' })) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    const rule = await updateEventRule({ key, payload: fields, updatedBy: actorId });
    if (!await logAuditEvent(req, audit)) return res.status(500).json({ error: 'Règle enregistrée, mais son audit de résultat a échoué.' });
    return res.json({ success: true, data: rule });
  } catch (_) { return res.status(500).json({ error: 'Impossible de modifier la règle GoOn Rewards.' }); }
});

router.get('/rewards/limits', async (_req, res) => {
  try {
    return res.json({ success: true, data: await getPlatformLimits() });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les plafonds GoOn Rewards.' }); }
});

router.patch('/rewards/limits', async (req, res) => {
  let fields;
  try {
    fields = { dailyPointsLimitPerUser: Number(req.body?.dailyPointsLimitPerUser) };
    if (!Number.isSafeInteger(fields.dailyPointsLimitPerUser) || fields.dailyPointsLimitPerUser < 0 || fields.dailyPointsLimitPerUser > 10000000) {
      return res.status(400).json({ error: 'Indique un plafond journalier entier entre 0 et 10 000 000 points (0 = aucun plafond).' });
    }
  } catch (_) { return res.status(400).json({ error: 'Plafond invalide.' }); }
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const previous = await getPlatformLimits();
    const audit = { scope: 'platform', actorId, action: 'rewards.limits.update', entityType: 'rewards_rule', entityId: 'paid_order', changedFields: ['dailyPointsLimitPerUser'], previousValue: `daily=${previous.dailyPointsLimitPerUser}`, newValue: `daily=${fields.dailyPointsLimitPerUser}` };
    if (!await logAuditEvent(req, { ...audit, action: 'rewards.limits.update_attempt' })) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    const limits = await updatePlatformLimits({ ...fields, updatedBy: actorId });
    if (!await logAuditEvent(req, audit)) return res.status(500).json({ error: 'Plafond enregistré, mais son audit de résultat a échoué.' });
    return res.json({ success: true, data: limits });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de modifier les plafonds GoOn Rewards.' }); }
});

router.post('/rewards/users/:userId/adjust', async (req, res) => {
  let input;
  try {
    input = normalizeAdjustment({ userId: req.params.userId, points: req.body?.points, reason: req.body?.reason });
  } catch (error) { return res.status(error.status || 400).json({ error: error.message }); }
  const requestId = String(req.get('Idempotency-Key') || req.body?.requestId || '').trim();
  if (requestId && !/^[A-Za-z0-9_-]{12,100}$/.test(requestId)) return res.status(400).json({ error: 'Clé d’ajustement invalide.' });
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const audit = { scope: 'platform', actorId, action: 'rewards.points.adjust', entityType: 'rewards_account', entityId: input.userId, reason: input.reason, changedFields: ['availablePoints'] };
    if (!await logAuditEvent(req, { ...audit, action: 'rewards.points.adjust_attempt' })) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    const result = await adjustGoOnPoints({ ...input, actorId, requestId });
    const completed = { ...audit, previousValue: `available=${result.availableBefore}`, newValue: `available=${result.availableAfter}` };
    if (!await logAuditEvent(req, completed)) return res.status(500).json({ error: 'Ajustement enregistré, mais son audit de résultat a échoué.', data: result });
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    if (error?.code === 20 || error?.codeName === 'IllegalOperation') return res.status(503).json({ error: 'L’ajustement atomique nécessite MongoDB en replica set.' });
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible d’ajuster les points de cet utilisateur.' });
  }
});

router.post('/rewards/transactions/:transactionId/reverse', async (req, res) => {
  let reason;
  try { reason = normalizeReason(req.body?.reason); }
  catch (error) { return res.status(error.status || 400).json({ error: error.message }); }
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const audit = { scope: 'platform', actorId, action: 'rewards.transaction.reverse', entityType: 'rewards_transaction', entityId: String(req.params.transactionId), reason, changedFields: ['availablePoints'] };
    if (!await logAuditEvent(req, { ...audit, action: 'rewards.transaction.reverse_attempt' })) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    const result = await reverseGoOnRewardsTransaction({ transactionId: req.params.transactionId, reason, actorId });
    const completed = { ...audit, previousValue: `reversed=${result.reversedTransactionId}`, newValue: `available=${result.availableAfter}` };
    if (!await logAuditEvent(req, completed)) return res.status(500).json({ error: 'Annulation enregistrée, mais son audit de résultat a échoué.', data: result });
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    if (error?.code === 20 || error?.codeName === 'IllegalOperation') return res.status(503).json({ error: 'L’annulation atomique nécessite MongoDB en replica set.' });
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible d’annuler cette transaction.' });
  }
});

router.get('/rewards/suspicious-awards', async (_req, res) => {
  try {
    return res.json({ success: true, data: await getSuspiciousAwardSettings() });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger le seuil de gain suspect.' }); }
});

router.patch('/rewards/suspicious-awards', async (req, res) => {
  const threshold = Number(req.body?.threshold);
  const alertEnabled = req.body?.alertEnabled;
  if (!Number.isSafeInteger(threshold) || threshold < 0 || threshold > 10000000 || typeof alertEnabled !== 'boolean') {
    return res.status(400).json({ error: 'Indique un seuil entier entre 0 et 10 000 000 points et l’état de l’alerte.' });
  }
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const previous = await getSuspiciousAwardSettings();
    const audit = {
      scope: 'platform', actorId, action: 'rewards.suspicious_award.update', entityType: 'rewards_rule', entityId: 'paid_order',
      changedFields: ['suspiciousAwardThreshold', 'suspiciousAwardAlertEnabled'],
      previousValue: `threshold=${previous.threshold};alerts=${previous.alertEnabled ? 1 : 0}`,
      newValue: `threshold=${threshold};alerts=${alertEnabled ? 1 : 0}`,
    };
    if (!await logAuditEvent(req, { ...audit, action: 'rewards.suspicious_award.update_attempt' })) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    const settings = await updateSuspiciousAwardSettings({ threshold, alertEnabled, updatedBy: actorId });
    if (!await logAuditEvent(req, audit)) return res.status(500).json({ error: 'Seuil enregistré, mais son audit de résultat a échoué.' });
    return res.json({ success: true, data: settings });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de modifier le seuil de gain suspect.' }); }
});

// A preview writes a proof, so POST is the supported call. GET stays for older clients only.
async function handleRecoveryPreview(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const source = req.method === 'POST' ? req.body : req.query;
    const result = await previewRewardsRecovery({ sinceDays: source?.sinceDays, limit: source?.limit, actorId });
    return res.json({ success: true, data: result });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de préparer la récupération.' }); }
}

router.post('/rewards/recovery/preview', handleRecoveryPreview);
router.get('/rewards/recovery/preview', handleRecoveryPreview);

router.post('/rewards/recovery/run', async (req, res) => {
  const previewId = String(req.body?.previewId || '').trim();
  if (!previewId) return res.status(400).json({ error: 'Un aperçu réel est obligatoire. Appelle GET /admin/rewards/recovery/preview et envoie son previewId.' });
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const audit = {
      scope: 'platform', actorId, action: 'rewards.recovery.run', entityType: 'rewards_recovery', entityId: String(Date.now()),
      changedFields: ['recoveredOperations', 'recoveredPoints'], previousValue: `preview=${previewId.slice(0, 12)}`, newValue: 'pending',
    };
    if (!await logAuditEvent(req, { ...audit, action: 'rewards.recovery.run_attempt' })) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    const result = await runRewardsRecovery({ previewId, actorId });
    const completed = { ...audit, newValue: `run=${result.runId};recovered=${result.credited};points=${result.creditedPoints}` };
    if (!await logAuditEvent(req, completed)) return res.status(500).json({ error: 'Récupération terminée, mais son audit de résultat a échoué.', data: result });
    return res.json({ success: true, data: result });
  } catch (error) {
    if (error?.code === 20 || error?.codeName === 'IllegalOperation') return res.status(503).json({ error: 'La récupération atomique nécessite MongoDB en replica set.' });
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de récupérer les points manqués.' });
  }
});

router.get('/rewards/recovery/runs', async (req, res) => {
  try {
    const result = await listRecoveryRuns({ page: req.query?.page, limit: req.query?.limit });
    return res.json({ success: true, data: result });
  } catch (error) { return res.status(500).json({ error: 'Impossible de charger l’historique des récupérations.' }); }
});

router.get('/rewards/recovery/runs/:runId', async (req, res) => {
  try {
    const result = await getRecoveryRun({ runId: req.params.runId, page: req.query?.page, limit: req.query?.limit, status: req.query?.status });
    return res.json({ success: true, data: result });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de charger cette exécution.' }); }
});

router.get('/rewards/points-claims', async (req, res) => {
  try {
    const result = await rewardsClaims.listAllPointClaims({
      status: req.query?.status, search: req.query?.q, page: req.query?.page, limit: req.query?.limit,
    });
    return res.json({ success: true, data: result });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les demandes de vérification.' }); }
});

router.get('/rewards/points-claims/:claimId', async (req, res) => {
  try {
    return res.json({ success: true, data: await rewardsClaims.getPointClaimByAdmin(req.params.claimId) });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de charger cette demande.' }); }
});

router.post('/rewards/points-claims/:claimId/resolve', async (req, res) => {
  try {
    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const action = req.body?.action === 'reject' ? 'reject' : 'resolve';
    const addPoints = action === 'resolve' && req.body?.addPoints === true;
    const message = String(req.body?.message || '').trim().slice(0, 500);
    const claim = await rewardsClaims.getPointClaimByAdmin(req.params.claimId);
    const audit = {
      scope: 'platform', actorId, action: `rewards.points_claim.${action}`, entityType: 'rewards_point_claim', entityId: String(claim._id),
      changedFields: ['status', 'outcome', 'points'], previousValue: `status=${claim.status}`,
      newValue: action === 'reject' ? 'status=rejected' : `status=resolved;addPoints=${addPoints}`,
    };
    if (!await logAuditEvent(req, { ...audit, action: `rewards.points_claim.${action}_attempt` })) {
      return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    }
    const updated = await rewardsClaims.resolvePointClaimByAdmin({
      claimId: claim._id, action, addPoints, message, actorId,
    });
    const completed = { ...audit, newValue: `status=${updated.status};outcome=${updated.outcome || 'none'}` };
    if (!await logAuditEvent(req, completed)) return res.status(500).json({ error: 'Demande traitée, mais son audit de résultat a échoué.', data: updated });
    return res.json({ success: true, data: updated });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de traiter cette demande.' }); }
});

router.get('/rewards/analytics', async (_req, res) => {
  try {
    const [accounts, totals, recentTransactions] = await Promise.all([
      GoOnRewardsAccount.find({}).populate('userId', 'name email').sort({ lifetimeEarnedPoints: -1 }).limit(100).lean(),
      GoOnRewardsAccount.aggregate([
        { $group: { _id: null, userCount: { $sum: 1 }, availablePoints: { $sum: '$availablePoints' }, lifetimeEarnedPoints: { $sum: '$lifetimeEarnedPoints' }, lifetimeSpentPoints: { $sum: '$lifetimeSpentPoints' } } },
      ]),
      GoOnRewardsTransaction.find({}).populate('userId', 'name email').sort({ createdAt: -1 }).limit(100).lean(),
    ]);

    const orderIds = recentTransactions
      .filter((tx) => tx.sourceType === 'paid_order' && mongoose.Types.ObjectId.isValid(tx.sourceId))
      .map((tx) => tx.sourceId);
    const orders = orderIds.length ? await SalesOrder.find({ _id: { $in: orderIds } }).populate('companyId', 'name').select('_id orderNumber companyId currency totalMinor').lean() : [];
    const orderMap = new Map(orders.map((order) => [String(order._id), order]));
    const appointmentIds = recentTransactions
      .filter((tx) => tx.sourceType === 'paid_appointment' && mongoose.Types.ObjectId.isValid(tx.sourceId))
      .map((tx) => tx.sourceId);
    const appointments = appointmentIds.length ? await Appointment.find({ _id: { $in: appointmentIds } }).populate('companyId', 'name').select('_id companyId currency totalMinor').lean() : [];
    const appointmentMap = new Map(appointments.map((appointment) => [String(appointment._id), appointment]));

    return res.json({ success: true, data: {
      totals: {
        userCount: totals[0]?.userCount || 0,
        availablePoints: totals[0]?.availablePoints || 0,
        lifetimeEarnedPoints: totals[0]?.lifetimeEarnedPoints || 0,
        lifetimeSpentPoints: totals[0]?.lifetimeSpentPoints || 0,
      },
      accounts: accounts.map((account) => ({
        user: account.userId ? { _id: account.userId._id, name: account.userId.name, email: account.userId.email } : null,
        availablePoints: account.availablePoints,
        lifetimeEarnedPoints: account.lifetimeEarnedPoints,
        lifetimeSpentPoints: account.lifetimeSpentPoints,
      })),
      transactions: recentTransactions.map((tx) => {
        const order = tx.sourceType === 'paid_order' ? orderMap.get(String(tx.sourceId)) : null;
        const appointment = tx.sourceType === 'paid_appointment' ? appointmentMap.get(String(tx.sourceId)) : null;
        return {
          _id: tx._id,
          type: tx.type,
          points: tx.points,
          balanceAfter: tx.balanceAfter,
          sourceType: tx.sourceType,
          sourceId: tx.sourceId,
          description: tx.description,
          createdAt: tx.createdAt,
          user: tx.userId ? { _id: tx.userId._id, name: tx.userId.name, email: tx.userId.email } : null,
          order: order ? { _id: order._id, orderNumber: order.orderNumber, currency: order.currency, totalMinor: order.totalMinor, company: order.companyId } : null,
          appointment: appointment ? { _id: appointment._id, currency: appointment.currency, totalMinor: appointment.totalMinor, company: appointment.companyId } : null,
        };
      }),
    } });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les statistiques GoOn Rewards.' }); }
});

router.get('/notifications', async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 20));
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [logs, tickets] = await Promise.all([
      AuditLog.find({ scope: 'platform' })
        .populate('actorId', 'name email')
        .select('_id actorId action entityType entityId changedFields reason createdAt')
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit)
        .lean(),
      SupportTicket.find({ status: { $in: ['new', 'open', 'awaiting_support'] }, lastActivityAt: { $gte: since } })
        .populate('requesterId', 'name email')
        .select('_id subject status lastActivityAt createdAt requesterId')
        .sort({ lastActivityAt: -1, _id: -1 })
        .limit(10)
        .lean(),
    ]);

    const activity = logs.map((log) => ({ ...log, status: 'read' }));
    for (const ticket of tickets) {
      activity.push({
        _id: `support-${ticket._id}`,
        ticketId: ticket._id,
        subject: ticket.subject,
        status: ticket.status,
        action: 'support_ticket.create',
        entityType: 'support_ticket',
        entityId: String(ticket._id),
        actorId: ticket.requesterId || null,
        createdAt: ticket.lastActivityAt || ticket.createdAt,
      });
    }
    activity.sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt));
    return res.json({ success: true, data: activity.slice(0, limit) });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les notifications administrateur.' });
  }
});

router.get('/audit-logs', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = {};
    if (req.query.action) filter.action = String(req.query.action).trim().slice(0, 60);
    if (req.query.entityType) filter.entityType = String(req.query.entityType).trim().slice(0, 40);
    if (req.query.companyId && mongoose.Types.ObjectId.isValid(req.query.companyId)) {
      filter.companyId = new mongoose.Types.ObjectId(req.query.companyId);
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actorId', 'name email')
        .populate('companyId', 'name')
        .select('scope actorId companyId action entityType entityId changedFields reason previousValue newValue createdAt')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      data: logs,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger le journal d’audit.' });
  }
});

module.exports = router;