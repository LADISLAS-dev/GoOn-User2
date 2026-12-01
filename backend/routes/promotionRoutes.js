const express = require('express');
const mongoose = require('mongoose');
const PromotionCoupon = require('../models/PromotionCoupon');
const Product = require('../models/Product');
const Company = require('../models/company');
const User = require('../models/User');
const Employee = require('../models/Employee');
const PublicationView = require('../models/PublicationView');
const Notification = require('../models/Notification');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { getCompanyModuleKeys } = require('../services/businessModuleService');
const { logAuditEvent } = require('../services/auditLogService');
const { normalizePagination } = require('../services/customerService');
const { canDisplayPublicRetailCatalog, canDisplayPublicRestaurantMenu } = require('../services/productService');
const { calculateCouponDiscount, normalizePromotionCoupon, releaseExpiredCouponReservations } = require('../services/promotionCouponService');
const { businessEventEngine } = require('../services/businessEventEngine');

const router = express.Router();
const VALIDATION_WINDOW_MS = 60 * 1000;
const MAX_VALIDATION_ATTEMPTS = 12;
const validationAttempts = new Map();

function allowCouponValidation(req, companyId) {
  const now = Date.now();
  const key = `${companyId}:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
  const current = validationAttempts.get(key);
  if (!current || now - current.startedAt >= VALIDATION_WINDOW_MS) {
    validationAttempts.set(key, { startedAt: now, count: 1 });
  } else if (current.count >= MAX_VALIDATION_ATTEMPTS) {
    return false;
  } else {
    current.count += 1;
  }
  if (validationAttempts.size > 10000) {
    for (const [attemptKey, attempt] of validationAttempts) {
      if (now - attempt.startedAt >= VALIDATION_WINDOW_MS) validationAttempts.delete(attemptKey);
    }
  }
  return true;
}

function promotionsEnabled(company) {
  return getCompanyModuleKeys(company).includes('promotions');
}

function isPublicCommerceCompany(company) {
  return canDisplayPublicRetailCatalog(company) || canDisplayPublicRestaurantMenu(company);
}

function sendValidationError(res, error) {
  return res.status(error.status || 400).json({ error: error.message });
}

router.post('/public/company/:companyId/validate', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    if (!allowCouponValidation(req, req.params.companyId)) {
      return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans une minute.' });
    }
    const company = await Company.findById(req.params.companyId)
      .select('categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt')
      .lean();
    if (!company || !isPublicCommerceCompany(company)) return res.status(404).json({ error: 'Boutique introuvable.' });
    if (!promotionsEnabled(company)) return res.status(404).json({ error: 'Les promotions ne sont pas activées.' });
    const code = String(req.body?.code || '').trim().toUpperCase();
    const subtotalMinor = Number(req.body?.subtotalMinor);
    if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) return res.status(400).json({ error: 'Le code promotionnel est invalide.' });
    if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor < 1) return res.status(400).json({ error: 'Le sous-total est invalide.' });
    let coupon = await PromotionCoupon.findOne({ companyId: company._id, code, status: 'active' }).lean();
    if (!coupon) return res.status(404).json({ error: 'Code promotionnel introuvable.' });
    await releaseExpiredCouponReservations(coupon._id);
    coupon = await PromotionCoupon.findById(coupon._id).lean();
    const scopedIds = new Set((coupon.applicableProductIds || []).map((id) => String(id)));
    let eligibleSubtotalMinor = subtotalMinor;
    if (scopedIds.size) {
      const lineRows = Array.isArray(req.body?.lines) ? req.body.lines : [];
      const requestedIds = [...new Set(lineRows.map((line) => String(line?.productId || '')).filter((id) => mongoose.Types.ObjectId.isValid(id)))];
      const products = requestedIds.length
        ? await Product.find({ _id: { $in: requestedIds }, companyId: company._id, status: 'active', isAvailable: { $ne: false } }).select('_id priceMinor currency discountPercent bulkMinQuantity bulkDiscountPercent').lean()
        : [];
      const productMap = new Map(products.map((product) => [String(product._id), product]));
      eligibleSubtotalMinor = lineRows.reduce((sum, line) => {
        const product = productMap.get(String(line?.productId || ''));
        if (!product || !scopedIds.has(String(product._id))) return sum;
        const quantity = Number(line?.quantity);
        if (!Number.isSafeInteger(quantity) || quantity < 1) return sum;
        return sum + (product.priceMinor * quantity);
      }, 0);
      if (eligibleSubtotalMinor <= 0) {
        return res.status(400).json({ error: 'Ce code ne s’applique à aucun produit de votre panier.' });
      }
    }
    const discountMinor = calculateCouponDiscount(coupon, subtotalMinor, new Date(), req.body?.currency, eligibleSubtotalMinor);
    return res.json({
      success: true,
      data: {
        code: coupon.code,
        title: coupon.title,
        discountPercent: coupon.discountPercent,
        discountMinor,
      },
    });
  } catch (error) {
    return sendValidationError(res, error);
  }
});

router.get('/public-detail/:couponId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.couponId)) {
      return res.status(400).json({ error: 'Identifiant de promotion invalide.' });
    }
    const promotion = await PromotionCoupon.findOne({ _id: req.params.couponId, status: 'active' })
      .select('companyId code title currency discountPercent minSubtotalMinor maxDiscountMinor startsAt expiresAt maxRedemptions redemptionCount reservedCount')
      .lean();
    if (!promotion) return res.status(404).json({ error: 'Promotion introuvable.' });

    const company = await Company.findById(promotion.companyId)
      .select('name logo categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt')
      .lean();
    if (!company || !(company.setupStatus === 'ready' || company.profileValidatedAt) || !promotionsEnabled(company)) {
      return res.status(404).json({ error: 'Promotion introuvable.' });
    }

    const now = new Date();
    const isStarted = !promotion.startsAt || new Date(promotion.startsAt) <= now;
    const isNotExpired = !promotion.expiresAt || new Date(promotion.expiresAt) > now;
    const hasRedemptions = promotion.maxRedemptions == null
      || (Number(promotion.redemptionCount || 0) + Number(promotion.reservedCount || 0)) < Number(promotion.maxRedemptions);
    return res.json({
      success: true,
      data: {
        version: 1,
        promotion: {
          id: String(promotion._id),
          code: promotion.code,
          title: promotion.title,
          currency: promotion.currency,
          discountPercent: promotion.discountPercent,
          minSubtotalMinor: promotion.minSubtotalMinor || 0,
          maxDiscountMinor: promotion.maxDiscountMinor || null,
          maxRedemptions: promotion.maxRedemptions || null,
          startsAt: promotion.startsAt || null,
          expiresAt: promotion.expiresAt || null,
          canRedeem: isStarted && isNotExpired && hasRedemptions,
        },
        business: { id: String(company._id), name: company.name || '', logo: company.logo || '' },
      },
    });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger cette promotion.' });
  }
});

router.use(authMiddleware);

router.post('/:couponId/view', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.couponId)) return res.status(400).json({ error: 'Identifiant de promotion invalide.' });
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Promotion introuvable.' });
    const promotion = await PromotionCoupon.findOne({ _id: req.params.couponId, status: 'active' }).select('_id companyId createdBy').lean();
    if (!promotion) return res.status(404).json({ error: 'Promotion introuvable.' });
    const company = await Company.findById(promotion.companyId).select('ownerId categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt').lean();
    if (!company || !isPublicCommerceCompany(company) || !promotionsEnabled(company)) return res.status(404).json({ error: 'Promotion introuvable.' });
    if (String(company.ownerId) === String(user._id) || String(promotion.createdBy) === String(user._id)) return res.json({ success: true, counted: false });
    if (await Employee.exists({ companyId: company._id, userId: user._id, status: 'active' })) return res.json({ success: true, counted: false });
    try {
      const result = await PublicationView.updateOne({ kind: 'promotion', publicationId: promotion._id, userId: user._id }, { $setOnInsert: { kind: 'promotion', publicationId: promotion._id, companyId: company._id, userId: user._id } }, { upsert: true });
      return res.json({ success: true, counted: Boolean(result.upsertedCount) });
    } catch (error) {
      if (error?.code === 11000) return res.json({ success: true, counted: false });
      throw error;
    }
  } catch (_) {
    return res.status(500).json({ error: 'Impossible d’enregistrer la consultation.' });
  }
});

router.get('/notification-detail/:couponId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.couponId)) {
      return res.status(400).json({ error: 'Identifiant de promotion invalide.' });
    }
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    const notification = await Notification.exists({
      receiverId: user._id,
      targetType: 'PROMOTION',
      targetId: String(req.params.couponId),
    });
    if (!notification) return res.status(404).json({ error: 'Promotion introuvable.' });

    const promotion = await PromotionCoupon.findById(req.params.couponId)
      .select('companyId code title currency discountPercent minSubtotalMinor maxDiscountMinor startsAt expiresAt maxRedemptions redemptionCount reservedCount status')
      .lean();
    if (!promotion || promotion.status !== 'active') return res.status(404).json({ error: 'Promotion introuvable.' });
    const company = await Company.findById(promotion.companyId)
      .select('name logo categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt')
      .lean();
    if (!company || !promotionsEnabled(company)) {
      return res.status(404).json({ error: 'Promotion introuvable.' });
    }

    const now = new Date();
    const isStarted = !promotion.startsAt || new Date(promotion.startsAt) <= now;
    const isNotExpired = !promotion.expiresAt || new Date(promotion.expiresAt) > now;
    const hasRedemptions = promotion.maxRedemptions == null
      || (Number(promotion.redemptionCount || 0) + Number(promotion.reservedCount || 0)) < Number(promotion.maxRedemptions);
    return res.json({
      success: true,
      data: {
        version: 1,
        promotion: {
          id: String(promotion._id),
          code: promotion.code,
          title: promotion.title,
          currency: promotion.currency,
          discountPercent: promotion.discountPercent,
          minSubtotalMinor: promotion.minSubtotalMinor || 0,
          maxDiscountMinor: promotion.maxDiscountMinor || null,
          maxRedemptions: promotion.maxRedemptions || null,
          startsAt: promotion.startsAt || null,
          expiresAt: promotion.expiresAt || null,
          canRedeem: isStarted && isNotExpired && hasRedemptions,
        },
        business: { id: String(company._id), name: company.name || '', logo: company.logo || '' },
      },
    });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger cette promotion.' });
  }
});

async function getPromotionAccess(req, res, companyId, permission) {
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId, permission });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  if (!promotionsEnabled(access.company)) {
    res.status(404).json({ error: 'Les promotions ne sont pas activées.' });
    return null;
  }
  return access;
}

router.get('/company/:companyId', async (req, res) => {
  try {
    const access = await getPromotionAccess(req, res, req.params.companyId, 'promotions:read');
    if (!access) return;
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = { companyId: access.company._id };
    if (['active', 'archived'].includes(String(req.query.status || '').trim())) filter.status = req.query.status;
    const [coupons, total] = await Promise.all([
      PromotionCoupon.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      PromotionCoupon.countDocuments(filter),
    ]);
    const ids = coupons.map((coupon) => coupon._id);
    const counts = ids.length ? await PublicationView.aggregate([
      { $match: { kind: 'promotion', companyId: access.company._id, publicationId: { $in: ids } } },
      { $group: { _id: '$publicationId', count: { $sum: 1 } } },
    ]) : [];
    const views = new Map(counts.map((row) => [String(row._id), Number(row.count) || 0]));
    return res.json({
      success: true,
      data: coupons.map((coupon) => ({ ...coupon, viewCount: views.get(String(coupon._id)) || 0 })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      capabilities: { canManage: access.isOwner || access.role?.permissions?.includes('promotions:manage') },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les promotions.' });
  }
});

router.post('/company/:companyId', async (req, res) => {
  try {
    const access = await getPromotionAccess(req, res, req.params.companyId, 'promotions:manage');
    if (!access) return;
    let input;
    try { input = normalizePromotionCoupon(req.body); } catch (error) { return sendValidationError(res, error); }
    const coupon = await PromotionCoupon.create({
      ...input,
      companyId: access.company._id,
      createdBy: access.user._id,
      updatedBy: access.user._id,
    });
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'promotion.create',
      entityType: 'promotion_coupon',
      entityId: coupon._id,
      changedFields: Object.keys(input),
    });
    if (coupon.status === 'active') {
      try {
        await businessEventEngine.publish({
          eventId: `promotion:${coupon._id}:created`,
          eventType: 'PROMOTION_CREATED',
          businessId: access.company._id,
          userId: access.user._id,
          priority: 'normal',
          source: 'promotions.create',
          metadata: {
            promotionId: String(coupon._id),
            title: String(coupon.title || '').slice(0, 100),
            discountPercent: coupon.discountPercent,
            currency: String(coupon.currency || '').slice(0, 3),
            minSubtotalMinor: coupon.minSubtotalMinor || 0,
            maxDiscountMinor: coupon.maxDiscountMinor || null,
            maxRedemptions: coupon.maxRedemptions || null,
            redemptionCount: coupon.redemptionCount || 0,
            startsAt: coupon.startsAt || null,
            expiresAt: coupon.expiresAt || null,
          },
        });
      } catch (eventError) {
        console.error('PROMOTION_CREATED event persistence failed:', eventError?.message || eventError);
      }
    }
    return res.status(201).json({ success: true, data: coupon });
  } catch (error) {
    if (error?.code === 11000) {
      const base = String(req.body?.code || '').trim().toUpperCase().slice(0, 27);
      const suffix = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 4).toUpperCase();
      return res.status(409).json({ error: 'Ce code existe déjà pour cette entreprise.', suggestedCode: `${base}_${suffix}` });
    }
    return res.status(500).json({ error: 'Impossible de créer le coupon.' });
  }
});

router.patch('/:couponId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.couponId)) return res.status(400).json({ error: 'Identifiant de coupon invalide.' });
    const coupon = await PromotionCoupon.findById(req.params.couponId);
    if (!coupon) return res.status(404).json({ error: 'Coupon introuvable.' });
    const access = await getPromotionAccess(req, res, coupon.companyId, 'promotions:manage');
    if (!access) return;
    let input;
    try { input = normalizePromotionCoupon({ ...coupon.toObject(), ...req.body }); } catch (error) { return sendValidationError(res, error); }
    Object.assign(coupon, input, { updatedBy: access.user._id });
    await coupon.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'promotion.update',
      entityType: 'promotion_coupon',
      entityId: coupon._id,
      changedFields: Object.keys(input),
    });
    return res.json({ success: true, data: coupon });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ error: 'Ce code existe déjà pour cette entreprise.' });
    return res.status(500).json({ error: 'Impossible de modifier le coupon.' });
  }
});

router.delete('/:couponId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.couponId)) return res.status(400).json({ error: 'Identifiant de coupon invalide.' });
    const coupon = await PromotionCoupon.findById(req.params.couponId);
    if (!coupon) return res.status(404).json({ error: 'Coupon introuvable.' });
    const access = await getPromotionAccess(req, res, coupon.companyId, 'promotions:manage');
    if (!access) return;
    coupon.status = 'archived';
    coupon.updatedBy = access.user._id;
    await coupon.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'promotion.archive',
      entityType: 'promotion_coupon',
      entityId: coupon._id,
      changedFields: ['status'],
    });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’archiver le coupon.' });
  }
});

module.exports = router;