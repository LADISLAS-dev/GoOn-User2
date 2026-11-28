const express = require('express');
const AuditLog = require('../models/AuditLog');
const Appointment = require('../models/Appointment');
const BusinessModule = require('../models/BusinessModule');
const BusinessType = require('../models/BusinessType');
const Company = require('../models/company');
const Customer = require('../models/Customer');
const SalesOrderPayment = require('../models/SalesOrderPayment');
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
const { ensureCompanyDefaultRoles } = require('../services/rbacService');

const router = express.Router();

router.get('/access', authMiddleware, (req, res) => {
  return res.json({ isSuperAdmin: superAdminMiddleware.isSuperAdmin(req.user) });
});

router.use(superAdminMiddleware);

async function getAdminActorId(req, res) {
  const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id');
  if (!user) {
    res.status(401).json({ error: 'Le compte administrateur doit être initialisé dans GoOn.' });
    return null;
  }
  return user._id;
}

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
    const [companies, users, customers, appointments, activeBusinessTypes, activeModules, companyTypes] = await Promise.all([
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
    ]);

    const types = await BusinessType.find({ key: { $in: companyTypes.map((item) => item._id).filter(Boolean) } })
      .select('key labels icon')
      .lean();
    const typeByKey = new Map(types.map((type) => [type.key, type]));

    return res.json({
      success: true,
      data: {
        totals: { companies, users, customers, appointments, activeBusinessTypes, activeModules },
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

router.get('/restaurant-payments', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = {};
    if (req.query.companyId) {
      if (!/^[a-f\d]{24}$/i.test(String(req.query.companyId))) {
        return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
      }
      filter.companyId = new mongoose.Types.ObjectId(String(req.query.companyId));
    }
    const methods = new Set(['cash', 'bank_transfer', 'card_manual', 'mobile_money_manual', 'other']);
    if (req.query.method && methods.has(String(req.query.method))) filter.method = String(req.query.method);

    const [payments, total, totalsByCurrency] = await Promise.all([
      SalesOrderPayment.find(filter)
        .populate('companyId', 'name')
        .populate('salesOrderId', 'orderNumber customer tableNumber channel paymentStatus totalMinor')
        .populate('recordedBy', 'name email')
        .sort({ receivedAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SalesOrderPayment.countDocuments(filter),
      SalesOrderPayment.aggregate([
        { $match: filter },
        { $group: { _id: '$currency', count: { $sum: 1 }, amountMinor: { $sum: '$amountMinor' } } },
        { $sort: { _id: 1 } },
      ]),
    ]);

    return res.json({
      success: true,
      data: payments,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      totalsByCurrency: totalsByCurrency.map((row) => ({ currency: row._id, count: row.count, amountMinor: row.amountMinor })),
    });
  } catch (error) {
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

router.post('/business-types', async (req, res) => {
  try {
    let key;
    let payload;
    try {
      key = normalizeBusinessTypeKey(req.body?.key);
      payload = normalizeBusinessTypePayload(req.body);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    const unknownModules = await validateModuleKeys(payload.moduleKeys);
    if (unknownModules.length) {
      return res.status(400).json({ error: 'Modules actifs inconnus.', unknownModules });
    }

    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    const businessType = await BusinessType.create({ key, ...payload });

    await logAuditEvent(req, {
      scope: 'platform',
      actorId,
      action: 'business_type.create',
      entityType: 'business_type',
      entityId: businessType.key,
      changedFields: ['name', 'moduleKeys', 'active'],
    });

    return res.status(201).json({ success: true, data: businessType });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ error: 'Cette clé de domaine existe déjà.' });
    }
    return res.status(500).json({ error: 'Impossible de créer ce domaine.' });
  }
});

router.patch('/business-types/:key', async (req, res) => {
  try {
    const key = String(req.params.key || '').trim().toLowerCase();
    const businessType = await BusinessType.findOne({ key });
    if (!businessType) return res.status(404).json({ error: 'Domaine introuvable.' });

    let payload;
    try {
      payload = normalizeBusinessTypePayload(req.body);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    const unknownModules = await validateModuleKeys(payload.moduleKeys);
    if (unknownModules.length) {
      return res.status(400).json({ error: 'Modules actifs inconnus.', unknownModules });
    }

    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    businessType.set(payload);
    await businessType.save();

    await logAuditEvent(req, {
      scope: 'platform',
      actorId,
      action: 'business_type.update',
      entityType: 'business_type',
      entityId: businessType.key,
      changedFields: Object.keys(payload).filter((field) => field !== 'sortOrder'),
    });

    return res.json({ success: true, data: businessType });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de modifier ce domaine.' });
  }
});

router.patch('/business-modules/:key', async (req, res) => {
  try {
    const key = String(req.params.key || '').trim();
    const module = await BusinessModule.findOne({ key });
    if (!module) return res.status(404).json({ error: 'Module introuvable.' });
    if (module.mandatory) return res.status(400).json({ error: 'Ce module est obligatoire.' });
    if (typeof req.body?.active !== 'boolean') {
      return res.status(400).json({ error: 'Le statut active doit être un booléen.' });
    }

    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;
    module.active = req.body.active;
    await module.save();

    await logAuditEvent(req, {
      scope: 'platform',
      actorId,
      action: 'business_module.update',
      entityType: 'business_module',
      entityId: module.key,
      changedFields: ['active'],
    });

    return res.json({ success: true, data: module });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de modifier ce module.' });
  }
});

router.get('/audit-logs', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const [logs, total] = await Promise.all([
      AuditLog.find({ scope: 'platform' })
        .select('actorId action entityType entityId changedFields createdAt')
        .populate('actorId', 'name email')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments({ scope: 'platform' }),
    ]);

    return res.json({
      success: true,
      data: logs,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger le journal plateforme.' });
  }
});

router.get('/delegations', async (req, res) => {
  try {
    const delegations = await PlatformDelegation.find({})
      .populate('userId', 'name email avatar')
      .populate('companyIds', 'name businessTypeId setupStatus isVerified')
      .populate('createdBy', 'name email')
      .sort({ updatedAt: -1 })
      .lean();
    return res.json({ success: true, data: delegations });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les délégations administratives.' });
  }
});

router.post('/delegations', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 120);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const companyIds = [...new Set((Array.isArray(req.body?.companyIds) ? req.body.companyIds : []).map((id) => String(id || '').trim()).filter(Boolean))];
    const roleKey = ['manager', 'staff'].includes(String(req.body?.roleKey || 'manager')) ? String(req.body.roleKey || 'manager') : 'manager';

    if (!name) return res.status(400).json({ error: 'Le nom est obligatoire.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Adresse e-mail invalide.' });
    if (!companyIds.length) return res.status(400).json({ error: 'Sélectionnez au moins une entreprise.' });
    if (companyIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });

    const [companies, actorId] = await Promise.all([
      Company.find({ _id: { $in: companyIds } }).select('_id name').lean(),
      getAdminActorId(req, res),
    ]);
    if (!actorId) return;
    if (companies.length !== companyIds.length) return res.status(400).json({ error: 'Une entreprise sélectionnée est introuvable.' });

    let firebaseUser;
    let isNewFirebaseUser = false;
    try {
      firebaseUser = await firebaseAdmin.auth().getUserByEmail(email);
    } catch (error) {
      if (error?.code !== 'auth/user-not-found') throw error;
      const temporaryPassword = crypto.randomBytes(18).toString('base64url');
      firebaseUser = await firebaseAdmin.auth().createUser({
        email,
        password: temporaryPassword,
        displayName: name,
        emailVerified: false,
        disabled: false,
      });
      isNewFirebaseUser = true;
    }

    let user = await User.findOne({ firebaseUid: firebaseUser.uid });
    if (!user) {
      user = await User.create({ firebaseUid: firebaseUser.uid, name, email });
    } else {
      user.name = name;
      user.email = email;
      await user.save();
    }

    for (const company of companies) {
      await ensureCompanyDefaultRoles(company._id);
      const role = await Role.findOne({ companyId: company._id, key: roleKey });
      if (!role) return res.status(500).json({ error: `Le rôle ${roleKey} est introuvable pour ${company.name}.` });
      await Employee.findOneAndUpdate(
        { companyId: company._id, userId: user._id },
        { $set: { roleId: role._id, status: 'active', addedBy: actorId } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    const delegation = await PlatformDelegation.findOneAndUpdate(
      { firebaseUid: firebaseUser.uid },
      {
        $set: {
          userId: user._id,
          name,
          email,
          companyIds: companies.map((company) => company._id),
          roleKey,
          status: 'active',
          createdBy: actorId,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    await logAuditEvent(req, {
      scope: 'platform',
      actorId,
      action: 'delegation.create',
      entityType: 'platform_delegation',
      entityId: delegation._id,
      changedFields: ['name', 'email', 'status', 'roleKey', 'companyIds'],
    });

    let resetLink;
    try {
      resetLink = await firebaseAdmin.auth().generatePasswordResetLink(email);
    } catch (error) {
      return res.status(500).json({ error: 'Impossible de créer le lien de réinitialisation du mot de passe.' });
    }

    return res.status(201).json({
      success: true,
      data: await PlatformDelegation.findById(delegation._id)
        .populate('userId', 'name email avatar')
        .populate('companyIds', 'name businessTypeId setupStatus isVerified')
        .populate('createdBy', 'name email')
        .lean(),
      setup: { isNewFirebaseUser, resetLink },
    });
  } catch (error) {
    if (error?.code === 'auth/email-already-exists') return res.status(409).json({ error: 'Ce compte Firebase existe déjà.' });
    return res.status(500).json({ error: error.message || 'Impossible de créer cette délégation.' });
  }
});

router.patch('/delegations/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: 'Identifiant de délégation invalide.' });
    const delegation = await PlatformDelegation.findById(req.params.id);
    if (!delegation) return res.status(404).json({ error: 'Délégation introuvable.' });

    const actorId = await getAdminActorId(req, res);
    if (!actorId) return;

    const status = ['active', 'suspended', 'revoked'].includes(req.body?.status) ? req.body.status : delegation.status;
    let companyIds = delegation.companyIds.map((id) => String(id));
    if (Array.isArray(req.body?.companyIds)) {
      companyIds = [...new Set(req.body.companyIds.map((id) => String(id || '').trim()).filter(Boolean))];
      if (companyIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
      const existingCount = await Company.countDocuments({ _id: { $in: companyIds } });
      if (existingCount !== companyIds.length) return res.status(400).json({ error: 'Une entreprise sélectionnée est introuvable.' });
    }

    if (status === 'revoked') {
      await Employee.deleteMany({ companyId: { $in: companyIds }, userId: delegation.userId });
    } else {
      const roleKey = delegation.roleKey === 'staff' ? 'staff' : 'manager';
      for (const companyId of companyIds) {
        await ensureCompanyDefaultRoles(companyId);
        const role = await Role.findOne({ companyId, key: roleKey });
        if (!role) continue;
        await Employee.findOneAndUpdate(
          { companyId, userId: delegation.userId },
          { $set: { roleId: role._id, status: status === 'active' ? 'active' : 'suspended', addedBy: actorId } },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );
      }

      const selected = new Set(companyIds);
      await Employee.updateMany(
        { userId: delegation.userId, companyId: { $nin: [...selected].map((id) => new mongoose.Types.ObjectId(id)) } },
        { $set: { status: 'suspended' } }
      );
    }

    delegation.status = status;
    delegation.companyIds = companyIds.map((id) => new mongoose.Types.ObjectId(id));
    await delegation.save();

    await logAuditEvent(req, {
      scope: 'platform',
      actorId,
      action: status === 'revoked' ? 'delegation.revoke' : 'delegation.update',
      entityType: 'platform_delegation',
      entityId: delegation._id,
      changedFields: ['status', 'companyIds'],
    });

    const updated = await PlatformDelegation.findById(delegation._id)
      .populate('userId', 'name email avatar')
      .populate('companyIds', 'name businessTypeId setupStatus isVerified')
      .populate('createdBy', 'name email')
      .lean();
    return res.json({ success: true, data: updated });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Impossible de modifier cette délégation.' });
  }
});

module.exports = router;