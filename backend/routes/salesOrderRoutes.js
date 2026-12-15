const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const InventoryMovement = require('../models/InventoryMovement');
const Company = require('../models/company');
const Invoice = require('../models/Invoice');
const Customer = require('../models/Customer');
const User = require('../models/User');
const Product = require('../models/Product');
const PromotionCoupon = require('../models/PromotionCoupon');
const SalesOrder = require('../models/SalesOrder');
const SalesOrderPayment = require('../models/SalesOrderPayment');
const authMiddleware = require('../middleware/authMiddleware');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { findActiveAssistanceSession } = require('../services/adminAssistanceService');
const { getCompanyModuleKeys } = require('../services/businessModuleService');
const { logAuditEvent } = require('../services/auditLogService');
const { normalizePagination } = require('../services/customerService');
const { buildInvoiceInputFromSalesOrder, normalizeManualPayment } = require('../services/invoiceService');
const { canDisplayPublicRetailCatalog, canDisplayPublicRestaurantMenu, isProductCatalogCategory, lineUnitPriceMinor, validateProductVariant } = require('../services/productService');
const { convertMinorAmount, getExchangeRates } = require('../services/exchangeRateService');
const { distanceBetweenCoordinatesKm, findDeliveryZone } = require('../services/deliveryService');
const { notifyMerchantNewOrder, notifyOrderStatusChange } = require('../services/orderNotificationService');
const { businessEventEngine } = require('../services/businessEventEngine');
const { buildOrderBusinessEvent } = require('../services/businessEventPayloads');
const {
  awardLoyaltyPointsForPaidOrder,
  commitLoyaltyReservationForPaidOrder,
  releaseLoyaltyReservation,
  reserveLoyaltyPoints,
} = require('../services/loyaltyService');

async function publishOrderEvent(eventType, order, actorId = null) {
  try {
    await businessEventEngine.publish(buildOrderBusinessEvent(eventType, order, actorId));
  } catch (error) {
    console.error(`${eventType} event persistence failed:`, error?.message || error);
  }
}
const { toAbsoluteMediaUrl } = require('../utils/mediaUrl');
const {
  calculateRestaurantOrderTotals,
  canTransitionSalesOrder,
  getSalesOrderPaymentStatus,
  normalizeRetailCheckoutInput,
  normalizeRestaurantCheckoutInput,
  normalizeSalesOrderInput,
  salesOrderLineKey,
} = require('../services/salesOrderService');
const {
  calculateCouponDiscount,
  commitCouponReservation,
  releaseCouponRedemption,
  releaseCouponReservation,
  releaseExpiredCouponReservations,
  reserveCouponRedemption,
} = require('../services/promotionCouponService');
const { restoreLoyaltyForCancelledOrder } = require('../services/loyaltyService');
const { awardGoOnPointsForPaidOrderSafely, reverseGoOnPointsForCancelledOrder } = require('../services/goOnRewardsService');
const {
  assertOnlinePaymentReady,
  authorizeSavedStripeCard,
  captureOnlinePayment,
  createPaypalOrder,
  createStripeCheckoutSession,
  recordCapturedPayment,
  voidOnlinePayment,
} = require('../services/onlinePaymentService');

const router = express.Router();
const PUBLIC_ORDER_WINDOW_MS = 10 * 60 * 1000;
const PUBLIC_ORDER_MAX_REQUESTS = 6;
const publicOrderAttempts = new Map();

function optionalAuthMiddleware(req, res, next) {
  if (!req.headers.authorization) return next();
  return authMiddleware(req, res, next);
}

function allowPublicRestaurantOrder(req, companyId) {
  const now = Date.now();
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
  const key = `${companyId}:${ip}`;
  const current = publicOrderAttempts.get(key);
  if (!current || now - current.startedAt >= PUBLIC_ORDER_WINDOW_MS) {
    publicOrderAttempts.set(key, { startedAt: now, count: 1 });
  } else if (current.count >= PUBLIC_ORDER_MAX_REQUESTS) {
    return false;
  } else {
    current.count += 1;
  }

  if (publicOrderAttempts.size > 10000) {
    for (const [attemptKey, attempt] of publicOrderAttempts) {
      if (now - attempt.startedAt >= PUBLIC_ORDER_WINDOW_MS) publicOrderAttempts.delete(attemptKey);
    }
  }
  return true;
}

async function reserveCheckoutCoupon(company, couponCode, subtotalMinor, currency, orderLines = []) {
  if (!couponCode) return { coupon: null, discountMinor: 0 };
  if (!getCompanyModuleKeys(company).includes('promotions')) {
    throw Object.assign(new Error('Les promotions ne sont pas activées pour ce commerce.'), { status: 400 });
  }
  let coupon = await PromotionCoupon.findOne({
    companyId: company._id,
    code: couponCode,
    status: 'active',
  }).lean();
  if (!coupon) throw Object.assign(new Error('Code promotionnel invalide.'), { status: 400 });
  await releaseExpiredCouponReservations(coupon._id);
  coupon = await PromotionCoupon.findById(coupon._id).lean();
  const scopedIds = new Set((coupon.applicableProductIds || []).map((id) => String(id)));
  const eligibleSubtotalMinor = scopedIds.size
    ? orderLines.filter((line) => scopedIds.has(String(line.productId))).reduce((sum, line) => sum + Number(line.lineTotalMinor || 0), 0)
    : subtotalMinor;
  if (scopedIds.size && eligibleSubtotalMinor <= 0) {
    throw Object.assign(new Error('Ce code ne s’applique à aucun produit de votre panier.'), { status: 400 });
  }
  const discountMinor = calculateCouponDiscount(coupon, subtotalMinor, new Date(), currency, eligibleSubtotalMinor);
  const reservedCoupon = await reserveCouponRedemption(coupon);
  return { coupon: reservedCoupon, discountMinor };
}

async function releaseCheckoutReservation(couponId, orderId) {
  if (!couponId) return;
  if (orderId) {
    const order = await SalesOrder.findOneAndUpdate(
      { _id: orderId, promotionCouponId: couponId, promotionReservationStatus: 'reserved' },
      { $set: { promotionReservationStatus: 'released' } },
      { new: true },
    ).select('_id').lean();
    if (!order) return;
  }
  await releaseCouponReservation(couponId);
}

async function reserveCheckoutLoyalty(company, userId, points, currency, subtotalMinor) {
  if (!points) return { accountId: null, points: 0, discountMinor: 0 };
  if (!getCompanyModuleKeys(company).includes('loyalty')) {
    throw Object.assign(new Error('Le programme fidélité n’est pas activé pour ce commerce.'), { status: 400 });
  }
  return reserveLoyaltyPoints({ companyId: company._id, userId, currency, points, subtotalMinor });
}

async function releaseCheckoutLoyalty(reservation, { companyId, userId, currency, orderId } = {}) {
  if (!reservation?.accountId) return;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (orderId) {
        const order = await SalesOrder.findOneAndUpdate(
          { _id: orderId, loyaltyReservationStatus: 'reserved' },
          { $set: { loyaltyReservationStatus: 'released' } },
          { new: true, session },
        );
        if (!order) return;
      }
      await releaseLoyaltyReservation({ companyId, userId, currency, points: reservation.points, session });
    });
  } finally {
    await session.endSession();
  }
}

router.post('/public/company/:companyId/checkout', optionalAuthMiddleware, async (req, res) => {
  let couponReservationId = null;
  let couponReservationCommitted = false;
  let couponOrderId = null;
  let loyaltyReservation = null;
  let loyaltyReservationCommitted = false;
  let loyaltyOrderId = null;
  let loyaltyUserId = null;
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const company = await Company.findById(req.params.companyId)
      .select('categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt paymentAccounts')
      .lean();
    if (!canDisplayPublicRestaurantMenu(company)) {
      return res.status(404).json({ error: 'Restaurant introuvable.' });
    }
    if (!allowPublicRestaurantOrder(req, company._id)) {
      return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
    }

    let input;
    try {
      input = normalizeRestaurantCheckoutInput(req.body);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    if (input.paymentMethod !== 'pay_at_venue') {
      assertOnlinePaymentReady(input.paymentMethod, input.currency, company);
    }
    const savedPaymentMethodId = String(req.body?.savedPaymentMethodId || '').trim();
    let authenticatedUser = null;
    if (savedPaymentMethodId) {
      if (input.paymentMethod !== 'stripe') {
        return res.status(400).json({ error: 'Une carte enregistrée nécessite Stripe.' });
      }
      if (!req.user?.uid) return res.status(401).json({ error: 'Connecte-toi pour utiliser une carte enregistrée.' });
      authenticatedUser = await User.findOne({ firebaseUid: req.user.uid })
        .select('_id firebaseUid name email +stripeCustomerId +stripeCardConsentAt');
      if (!authenticatedUser?.stripeCustomerId || !authenticatedUser?.stripeCardConsentAt) {
        return res.status(403).json({ error: 'Enregistre une carte et accepte son utilisation future dans ton profil.' });
      }
    }
    const productIds = [...new Set(input.lines.map((line) => line.productId))];
    if (productIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({ error: 'Identifiant article invalide.' });
    }
    const products = await Product.find({
      _id: { $in: productIds },
      companyId: company._id,
      status: 'active',
      isAvailable: { $ne: false },
    }).select('_id name sku priceMinor currency discountPercent bulkMinQuantity bulkDiscountPercent');
    if (products.length !== productIds.length) {
      return res.status(409).json({ error: 'Un ou plusieurs articles ne sont plus disponibles.' });
    }

    const productsById = new Map(products.map((product) => [String(product._id), product]));
    const hasMixedCurrencies = products.some((product) => product.currency !== input.currency);
    if (hasMixedCurrencies && input.paymentMethod !== 'pay_at_venue') {
      return res.status(400).json({ error: 'Le paiement dans l’app nécessite des articles dans une seule devise.' });
    }
    const { rates } = hasMixedCurrencies ? await getExchangeRates() : { rates: null };
    let subtotalMinor = 0;
    const lines = input.lines.map((line) => {
      const product = productsById.get(line.productId);
      let unitPriceMinor = lineUnitPriceMinor(product, line.quantity);
      if (product.currency !== input.currency) {
        unitPriceMinor = convertMinorAmount(unitPriceMinor, product.currency, input.currency, rates);
        if (unitPriceMinor === null) {
          throw Object.assign(new Error('Conversion de devise indisponible pour cet article.'), { status: 400 });
        }
      }
      const lineTotalMinor = line.quantity * unitPriceMinor;
      if (!Number.isSafeInteger(lineTotalMinor) || !Number.isSafeInteger(subtotalMinor + lineTotalMinor)) {
        throw Object.assign(new Error('Le total de la commande est trop élevé.'), { status: 400 });
      }
      subtotalMinor += lineTotalMinor;
      return {
        productId: product._id,
        productName: product.name,
        sku: product.sku,
        quantity: line.quantity,
        unitPriceMinor,
        lineTotalMinor,
        note: line.note,
      };
    });
    const orderUser = authenticatedUser
      || (req.user?.uid ? await User.findOne({ firebaseUid: req.user.uid }).select('_id') : null);
    loyaltyUserId = orderUser?._id || null;
    const promotion = await reserveCheckoutCoupon(company, input.couponCode, subtotalMinor, input.currency, lines);
    couponReservationId = promotion.coupon?._id || null;
    const subtotalAfterCouponMinor = subtotalMinor - promotion.discountMinor;
    loyaltyReservation = await reserveCheckoutLoyalty(company, loyaltyUserId, input.loyaltyPointsToRedeem, input.currency, subtotalAfterCouponMinor);
    const loyaltyDiscountMinor = loyaltyReservation.discountMinor;
    const discountedSubtotalMinor = subtotalAfterCouponMinor - loyaltyDiscountMinor;
    const { tipMinor, totalMinor } = calculateRestaurantOrderTotals(discountedSubtotalMinor, input.tipRateBps);
    const orderNumber = `SO-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const order = await SalesOrder.create({
      companyId: company._id,
      createdBy: orderUser?._id || null,
      updatedBy: orderUser?._id || null,
      orderNumber,
      status: 'draft',
      channel: 'restaurant_app',
      tableNumber: input.tableNumber,
      fulfillmentType: input.fulfillmentType,
      tipRateBps: input.tipRateBps,
      tipMinor,
      paymentMethod: input.paymentMethod,
      currency: input.currency,
      customer: input.customer,
      lines,
      promotionCode: promotion.coupon?.code || '',
      promotionCouponId: promotion.coupon?._id || null,
      promotionReservationStatus: promotion.coupon ? 'reserved' : '',
      promotionReservationExpiresAt: promotion.coupon ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null,
      discountMinor: promotion.discountMinor,
      loyaltyPointsRedeemed: loyaltyReservation.points,
      loyaltyDiscountMinor,
      loyaltyReservationStatus: loyaltyReservation.points ? 'reserved' : '',
      loyaltyReservationExpiresAt: loyaltyReservation.points ? new Date(Date.now() + 48 * 60 * 60 * 1000) : null,
      totalMinor,
      notes: input.notes,
    });
    couponOrderId = order._id;
    loyaltyOrderId = order._id;
    let checkoutUrl = '';
    if (input.paymentMethod !== 'pay_at_venue') {
      try {
        if (input.paymentMethod === 'stripe' && savedPaymentMethodId) {
          order.stripePaymentIntentId = await authorizeSavedStripeCard(
            order,
            company,
            authenticatedUser,
            savedPaymentMethodId
          );
          order.paymentStatus = 'authorized';
        } else if (input.paymentMethod === 'stripe') {
          const checkout = await createStripeCheckoutSession(order, company);
          order.stripeCheckoutSessionId = checkout.stripeCheckoutSessionId;
          order.stripePaymentIntentId = checkout.stripePaymentIntentId;
          checkoutUrl = checkout.url;
        } else {
          const checkout = await createPaypalOrder(order, company);
          order.paypalOrderId = checkout.paypalOrderId;
          checkoutUrl = checkout.url;
        }
        await order.save();
      } catch (error) {
        order.paymentStatus = 'failed';
        await order.save();
        throw error;
      }
    }
    couponReservationCommitted = true;
    loyaltyReservationCommitted = true;
    await logAuditEvent(req, {
      companyId: company._id,
      actorId: authenticatedUser?._id || null,
      actorType: authenticatedUser ? 'user' : 'guest',
      action: 'sales_order.create',
      entityType: 'sales_order',
      entityId: order._id,
      changedFields: ['channel', 'tableNumber', 'customer', 'lines', 'promotionCode', 'discountMinor', 'loyaltyPointsRedeemed', 'loyaltyDiscountMinor', 'tipMinor', 'totalMinor', 'paymentMethod'],
    });
    await publishOrderEvent('ORDER_CREATED', order, authenticatedUser?._id || null);
    await notifyMerchantNewOrder({ order, company, actorId: orderUser?._id || null });
    return res.status(201).json({
      success: true,
      data: { ...order.toObject(), ...(checkoutUrl ? { checkoutUrl } : {}) },
    });
  } catch (error) {
    if (couponReservationId && !couponReservationCommitted) await releaseCheckoutReservation(couponReservationId, couponOrderId).catch(() => {});
    if (loyaltyReservation?.accountId && !loyaltyReservationCommitted) {
      await releaseCheckoutLoyalty(loyaltyReservation, {
        companyId: req.params.companyId,
        userId: loyaltyUserId,
        currency: req.body?.currency,
        orderId: loyaltyOrderId,
      }).catch(() => {});
    }
    if (error?.status) return res.status(error.status).json({ error: error.message });
    console.error('Public checkout failed:', error?.stack || error);
    return res.status(500).json({ error: 'Impossible d’envoyer la commande.' });
  }
});

router.post('/public/retail/company/:companyId/checkout', authMiddleware, async (req, res) => {
  let couponReservationId = null;
  let couponReservationCommitted = false;
  let couponOrderId = null;
  let loyaltyReservation = null;
  let loyaltyReservationCommitted = false;
  let loyaltyOrderId = null;
  let loyaltyUserId = null;
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const company = await Company.findById(req.params.companyId)
      .select('name categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt paymentAccounts latitude longitude deliveryZones')
      .lean();
    if (!canDisplayPublicRetailCatalog(company)) {
      return res.status(404).json({ error: 'Catalogue Retail introuvable.' });
    }

    let input;
    try {
      input = normalizeRetailCheckoutInput(req.body);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    assertOnlinePaymentReady(input.paymentMethod, input.currency, company);
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id firebaseUid name email');
    if (!user) return res.status(401).json({ error: 'Connecte-toi pour passer cette commande.' });
    loyaltyUserId = user._id;

    let deliveryDistanceKm = 0;
    let deliveryFeeMinor = 0;
    let deliveryZone = null;
    if (input.fulfillmentType === 'delivery') {
      if (company.latitude == null || company.longitude == null
        || !Number.isFinite(Number(company.latitude)) || !Number.isFinite(Number(company.longitude))) {
        return res.status(400).json({ error: 'Le vendeur n’a pas configuré la position de son établissement.' });
      }
      deliveryDistanceKm = distanceBetweenCoordinatesKm(
        { latitude: company.latitude, longitude: company.longitude },
        { latitude: input.deliveryLatitude, longitude: input.deliveryLongitude },
      );
      deliveryZone = findDeliveryZone(company.deliveryZones, deliveryDistanceKm);
      if (!deliveryZone) return res.status(400).json({ error: 'Cette adresse est en dehors des zones de livraison.' });
    }

    const productIds = input.lines.map((line) => line.productId);
    if (productIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({ error: 'Identifiant produit invalide.' });
    }
    const products = await Product.find({
      _id: { $in: productIds },
      companyId: company._id,
      status: 'active',
      isAvailable: { $ne: false },
    }).select('_id name sku sizes colors priceMinor currency discountPercent bulkMinQuantity bulkDiscountPercent stockOnHand');
    if (products.length !== productIds.length) {
      return res.status(409).json({ error: 'Un ou plusieurs produits ne sont plus disponibles.' });
    }

    const productsById = new Map(products.map((product) => [String(product._id), product]));
    const variantsByLineKey = new Map();
    try {
      for (const line of input.lines) {
        variantsByLineKey.set(salesOrderLineKey(line), validateProductVariant(productsById.get(line.productId), line));
      }
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    const quantityByProductId = new Map();
    for (const line of input.lines) {
      quantityByProductId.set(line.productId, (quantityByProductId.get(line.productId) || 0) + line.quantity);
    }
    for (const [productId, quantity] of quantityByProductId) {
      const product = productsById.get(productId);
      if (product.stockOnHand < quantity) {
        throw Object.assign(new Error(`Stock insuffisant pour ${product.name}.`), { status: 409 });
      }
    }
    const needsExchangeRates = products.some((product) => product.currency !== 'USD') || (deliveryZone && deliveryZone.currency !== 'USD');
    const { rates } = needsExchangeRates ? await getExchangeRates() : { rates: null };
    if (deliveryZone) {
      deliveryFeeMinor = convertMinorAmount(deliveryZone.feeMinor, deliveryZone.currency, 'USD', rates);
      if (deliveryFeeMinor === null) return res.status(503).json({ error: 'Conversion des frais de livraison indisponible.' });
    }

    let subtotalMinor = 0;
    const lines = input.lines.map((line) => {
      const product = productsById.get(line.productId);
      let unitPriceMinor = lineUnitPriceMinor(product, quantityByProductId.get(line.productId));
      if (product.currency !== 'USD') {
        unitPriceMinor = convertMinorAmount(unitPriceMinor, product.currency, 'USD', rates);
        if (unitPriceMinor === null) throw Object.assign(new Error('Conversion de prix indisponible.'), { status: 503 });
      }
      const lineTotalMinor = line.quantity * unitPriceMinor;
      if (!Number.isSafeInteger(lineTotalMinor) || !Number.isSafeInteger(subtotalMinor + lineTotalMinor)) {
        throw Object.assign(new Error('Le total de la commande est trop élevé.'), { status: 400 });
      }
      subtotalMinor += lineTotalMinor;
      return {
        productId: product._id,
        productName: product.name,
        sku: product.sku,
        ...variantsByLineKey.get(salesOrderLineKey(line)),
        quantity: line.quantity,
        unitPriceMinor,
        lineTotalMinor,
        note: line.note,
      };
    });
    const promotion = await reserveCheckoutCoupon(company, input.couponCode, subtotalMinor, input.currency);
    couponReservationId = promotion.coupon?._id || null;
    const subtotalAfterCouponMinor = subtotalMinor - promotion.discountMinor;
    loyaltyReservation = await reserveCheckoutLoyalty(company, user._id, input.loyaltyPointsToRedeem, input.currency, subtotalAfterCouponMinor);
    const loyaltyDiscountMinor = loyaltyReservation.discountMinor;
    const discountedSubtotalMinor = subtotalAfterCouponMinor - loyaltyDiscountMinor;
    const totalMinor = discountedSubtotalMinor + deliveryFeeMinor;
    if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
      return res.status(400).json({ error: 'Le total de la commande est invalide.' });
    }

    const orderNumber = `SO-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const order = await SalesOrder.create({
      companyId: company._id,
      createdBy: user._id,
      updatedBy: user._id,
      orderNumber,
      status: 'draft',
      channel: 'retail_app',
      fulfillmentType: input.fulfillmentType,
      deliveryAddress: input.deliveryAddress,
      deliveryLatitude: input.deliveryLatitude,
      deliveryLongitude: input.deliveryLongitude,
      deliveryDistanceKm: Number(deliveryDistanceKm.toFixed(2)),
      deliveryFeeMinor,
      paymentMethod: input.paymentMethod,
      currency: 'USD',
      customer: input.customer,
      lines,
      promotionCode: promotion.coupon?.code || '',
      promotionCouponId: promotion.coupon?._id || null,
      promotionReservationStatus: promotion.coupon ? 'reserved' : '',
      promotionReservationExpiresAt: promotion.coupon ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null,
      discountMinor: promotion.discountMinor,
      loyaltyPointsRedeemed: loyaltyReservation.points,
      loyaltyDiscountMinor,
      loyaltyReservationStatus: loyaltyReservation.points ? 'reserved' : '',
      loyaltyReservationExpiresAt: loyaltyReservation.points ? new Date(Date.now() + 48 * 60 * 60 * 1000) : null,
      totalMinor,
      notes: input.notes,
    });
    couponOrderId = order._id;
    loyaltyOrderId = order._id;

    let checkoutUrl = '';
    try {
      if (input.paymentMethod === 'stripe') {
        const checkout = await createStripeCheckoutSession(order, company);
        order.stripeCheckoutSessionId = checkout.stripeCheckoutSessionId;
        order.stripePaymentIntentId = checkout.stripePaymentIntentId;
        checkoutUrl = checkout.url;
      } else {
        const checkout = await createPaypalOrder(order, company);
        order.paypalOrderId = checkout.paypalOrderId;
        checkoutUrl = checkout.url;
      }
      await order.save();
    } catch (error) {
      order.paymentStatus = 'failed';
      await order.save();
      throw error;
    }

    couponReservationCommitted = true;
    loyaltyReservationCommitted = true;
    await logAuditEvent(req, {
      companyId: company._id,
      actorId: user._id,
      actorType: 'user',
      action: 'sales_order.create',
      entityType: 'sales_order',
      entityId: order._id,
      changedFields: ['channel', 'fulfillmentType', 'deliveryAddress', 'deliveryFeeMinor', 'customer', 'lines', 'promotionCode', 'discountMinor', 'loyaltyPointsRedeemed', 'loyaltyDiscountMinor', 'totalMinor', 'paymentMethod'],
    });
    await publishOrderEvent('ORDER_CREATED', order, user._id);
    await notifyMerchantNewOrder({ order, company, actorId: user._id });
    return res.status(201).json({ success: true, data: { ...order.toObject(), checkoutUrl } });
  } catch (error) {
    if (couponReservationId && !couponReservationCommitted) await releaseCheckoutReservation(couponReservationId, couponOrderId).catch(() => {});
    if (loyaltyReservation?.accountId && !loyaltyReservationCommitted) {
      await releaseCheckoutLoyalty(loyaltyReservation, {
        companyId: req.params.companyId,
        userId: loyaltyUserId,
        currency: req.body?.currency,
        orderId: loyaltyOrderId,
      }).catch(() => {});
    }
    if (error?.status) return res.status(error.status).json({ error: error.message });
    return res.status(500).json({ error: 'Impossible de créer la commande Retail.' });
  }
});

router.use(authMiddleware);

router.patch('/company/:companyId/delivery-zones', async (req, res) => {
  try {
    const access = await resolveSalesAccess(req, res, req.params.companyId, 'orders:manage');
    if (!access) return;
    if (!isProductCatalogCategory(access.company)) {
      return res.status(400).json({ error: 'Les zones de livraison sont réservées aux entreprises du catalogue produits.' });
    }
    let deliveryZones;
    try {
      deliveryZones = normalizeDeliveryZones(req.body?.deliveryZones);
    } catch (validationError) {
      return res.status(400).json({ error: validationError.message });
    }
    const updatedCompany = await Company.findByIdAndUpdate(
      access.company._id,
      { $set: { deliveryZones } },
      { new: true, runValidators: true },
    ).select('deliveryZones').lean();
    if (!updatedCompany) return res.status(404).json({ error: 'Entreprise introuvable.' });
    return res.json({ success: true, data: updatedCompany });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible d’enregistrer les zones de livraison.' });
  }
});

router.get('/mine/:orderId/receipt', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.orderId)) {
      return res.status(400).json({ error: 'Identifiant commande invalide.' });
    }
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id name');
    if (!user) return res.status(404).json({ error: 'Commande introuvable.' });
    const order = await SalesOrder.findOne({ _id: req.params.orderId, createdBy: user._id, channel: { $in: ['restaurant_app', 'retail_app'] } }).lean();
    if (!order) return res.status(404).json({ error: 'Commande introuvable.' });
    if (!['confirmed', 'ready', 'fulfilled'].includes(order.status)) {
      return res.status(409).json({ error: 'La facture est disponible après l’acceptation de la commande.' });
    }
    const company = await Company.findById(order.companyId).select('name logo phone email location website').lean();
    const subtotalMinor = order.lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
    return res.json({
      success: true,
      data: {
        invoiceNumber: `FAC-${order.orderNumber}`,
        issuedAt: order.confirmedAt || order.createdAt,
        company: {
          name: company?.name || '',
          logo: toAbsoluteMediaUrl(req, company?.logo),
          phone: company?.phone || '',
          email: company?.email || '',
          location: company?.location || '',
          website: company?.website || '',
        },
        customerName: order.customer?.name || user.name || '',
        order: {
          orderNumber: order.orderNumber,
          status: order.status,
          fulfillmentType: order.fulfillmentType,
          tableNumber: order.tableNumber,
          deliveryAddress: order.deliveryAddress || '',
          deliveryFeeMinor: order.deliveryFeeMinor || 0,
          currency: order.currency,
          promotionCode: order.promotionCode || '',
          discountMinor: order.discountMinor || 0,
          loyaltyPointsRedeemed: order.loyaltyPointsRedeemed || 0,
          loyaltyDiscountMinor: order.loyaltyDiscountMinor || 0,
          lines: order.lines.map((line) => ({
            productName: line.productName,
            quantity: line.quantity,
            unitPriceMinor: line.unitPriceMinor,
            lineTotalMinor: line.lineTotalMinor,
            note: line.note || '',
          })),
          subtotalMinor,
          tipMinor: order.tipMinor || 0,
          totalMinor: order.totalMinor,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          paidMinor: order.paidMinor || 0,
        },
      },
    });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger la facture.' });
  }
});

router.get('/mine', async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id');
    if (!user) return res.json({ success: true, data: [] });
    const orders = await SalesOrder.find({ createdBy: user._id, channel: { $in: ['restaurant_app', 'retail_app'] } })
      .select('companyId channel orderNumber status fulfillmentType tableNumber deliveryAddress deliveryFeeMinor deliveryDistanceKm promotionCode discountMinor loyaltyPointsRedeemed loyaltyDiscountMinor lines totalMinor tipMinor currency paymentMethod paymentStatus createdAt confirmedAt readyAt fulfilledAt cancelledAt')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const companyIds = [...new Set(orders.map((order) => String(order.companyId)))];
    const productIds = orders.flatMap((order) => order.lines.map((line) => line.productId));
    const [companies, products] = await Promise.all([
      Company.find({ _id: { $in: companyIds } }).select('name').lean(),
      Product.find({ _id: { $in: productIds } }).select('prepTimeMinutes').lean(),
    ]);
    const companyNames = new Map(companies.map((company) => [String(company._id), company.name]));
    const prepById = new Map(products.map((product) => [String(product._id), product.prepTimeMinutes || 0]));
    const data = orders.map((order) => ({
      ...order,
      companyName: companyNames.get(String(order.companyId)) || '',
      estimatedMinutes: Math.max(0, ...order.lines.map((line) => prepById.get(String(line.productId)) || 0)),
    }));
    return res.json({ success: true, data });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger tes commandes.' });
  }
});

async function resolveSalesAccess(req, res, companyId, permission) {
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const assistanceId = String(req.get('X-Admin-Assistance-Session') || '').trim();
  if (assistanceId) {
    if (!superAdminMiddleware.isSuperAdmin(req.user)) {
      res.status(403).json({ error: 'Session d’assistance réservée au Super Admin.' });
      return null;
    }
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id name email');
    if (!user) {
      res.status(401).json({ error: 'Compte administrateur introuvable.' });
      return null;
    }
    const assistanceSession = await findActiveAssistanceSession({ sessionId: assistanceId, actorId: user._id, companyId });
    if (!assistanceSession) {
      res.status(403).json({ error: 'Session d’assistance invalide, expirée ou terminée.' });
      return null;
    }
    const company = await Company.findById(companyId);
    if (!company) {
      res.status(404).json({ error: 'Entreprise introuvable.' });
      return null;
    }
    if (company.archive?.archivedAt) {
      res.status(403).json({ error: 'Cette entreprise est archivée.' });
      return null;
    }
    return { user, company, role: null, employee: null, isOwner: false, isSuperAdmin: true, assistanceSession };
  }
  const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId, permission });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  return access;
}

router.get('/company/:companyId', async (req, res) => {
  try {
    const access = await resolveSalesAccess(req, res, req.params.companyId, 'orders:read');
    if (!access) return;
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = { companyId: access.company._id };
    if (['draft', 'confirmed', 'fulfilled', 'cancelled'].includes(req.query.status)) filter.status = req.query.status;
    const [orders, total] = await Promise.all([
      SalesOrder.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      SalesOrder.countDocuments(filter),
    ]);
    const payments = orders.length
      ? await SalesOrderPayment.find({ companyId: access.company._id, salesOrderId: { $in: orders.map((order) => order._id) } })
        .sort({ receivedAt: -1 })
        .lean()
      : [];
    const paymentsByOrder = new Map();
    for (const payment of payments) {
      const key = String(payment.salesOrderId);
      paymentsByOrder.set(key, [...(paymentsByOrder.get(key) || []), payment]);
    }
    return res.json({
      success: true,
      data: orders.map((order) => ({
        ...order,
        paidMinor: Number(order.paidMinor || 0),
        paymentStatus: order.paymentStatus || 'unpaid',
        payments: paymentsByOrder.get(String(order._id)) || [],
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      capabilities: {
        canCreate: access.isOwner || access.role?.permissions?.includes('orders:create'),
        canManage: access.isOwner || access.role?.permissions?.includes('orders:manage'),
        canInvoice: access.isOwner || access.role?.permissions?.includes('invoices:create'),
      },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les commandes.' });
  }
});

router.post('/:orderId/payments', async (req, res) => {
  let companyId;
  let paymentInput;
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.orderId)) {
      return res.status(400).json({ error: 'Identifiant commande invalide.' });
    }
    const summary = await SalesOrder.findById(req.params.orderId).select('companyId');
    if (!summary) return res.status(404).json({ error: 'Commande introuvable.' });
    const access = await resolveSalesAccess(req, res, summary.companyId, 'orders:manage');
    if (!access) return;
    companyId = access.company._id;

    const order = await SalesOrder.findOne({ _id: req.params.orderId, companyId }).select('paymentMethod currency status totalMinor paidMinor');
    if (!order) return res.status(404).json({ error: 'Commande introuvable.' });
    if (order.paymentMethod !== 'pay_at_venue') {
      return res.status(409).json({ error: 'Cette commande doit être réglée par son prestataire de paiement.' });
    }
    if (!['confirmed', 'fulfilled'].includes(order.status)) {
      return res.status(409).json({ error: 'Confirme la commande avant d’enregistrer son règlement.' });
    }
    try {
      paymentInput = normalizeManualPayment(req.body, order.currency);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    const existing = await SalesOrderPayment.findOne({ companyId, idempotencyKey: paymentInput.idempotencyKey }).lean();
    if (existing) {
      if (String(existing.salesOrderId) !== String(order._id) || existing.amountMinor !== paymentInput.amountMinor) {
        return res.status(409).json({ error: 'Cette clé de règlement a déjà été utilisée.' });
      }
      const latestOrder = await SalesOrder.findOne({ _id: order._id, companyId }).lean();
      return res.json({ success: true, data: { order: latestOrder, payment: existing }, duplicate: true });
    }

    const session = await mongoose.startSession();
    let payment;
    let updatedOrder;
    let duplicate = false;
    try {
      await session.withTransaction(async () => {
        const freshOrder = await SalesOrder.findOne({
          _id: order._id,
          companyId,
          status: { $in: ['confirmed', 'fulfilled'] },
        }).session(session);
        if (!freshOrder) throw Object.assign(new Error('La commande a changé de statut.'), { status: 409 });

        const previousPayment = await SalesOrderPayment.findOne({ companyId, idempotencyKey: paymentInput.idempotencyKey }).session(session);
        if (previousPayment) {
          if (String(previousPayment.salesOrderId) !== String(freshOrder._id) || previousPayment.amountMinor !== paymentInput.amountMinor) {
            throw Object.assign(new Error('Cette clé de règlement a déjà été utilisée.'), { status: 409 });
          }
          payment = previousPayment;
          updatedOrder = freshOrder;
          duplicate = true;
          return;
        }

        const paidMinor = Number(freshOrder.paidMinor || 0);
        if (paidMinor + paymentInput.amountMinor > freshOrder.totalMinor) {
          throw Object.assign(new Error('Le règlement dépasse le solde de la commande.'), { status: 400 });
        }
        [payment] = await SalesOrderPayment.create([{
          ...paymentInput,
          companyId,
          salesOrderId: freshOrder._id,
          recordedBy: access.user._id,
        }], { session });
        freshOrder.paidMinor = paidMinor + paymentInput.amountMinor;
        freshOrder.paymentStatus = getSalesOrderPaymentStatus(freshOrder.totalMinor, freshOrder.paidMinor);
        freshOrder.updatedBy = access.user._id;
        await freshOrder.save({ session });
        if (freshOrder.paymentStatus === 'paid'
          && freshOrder.promotionCouponId
          && freshOrder.promotionReservationStatus === 'reserved') {
          await commitCouponReservation(freshOrder.promotionCouponId, session);
          freshOrder.promotionReservationStatus = 'redeemed';
          await freshOrder.save({ session });
        }
        await commitLoyaltyReservationForPaidOrder(freshOrder, session);
        await awardLoyaltyPointsForPaidOrder(freshOrder, { session, company: access.company });
        updatedOrder = freshOrder;
      });
    } finally {
      await session.endSession();
    }

    // GoOn Points are awarded after the payment is saved. A Rewards failure never fails a valid payment.
    if (!duplicate) await awardGoOnPointsForPaidOrderSafely(updatedOrder);

    if (!duplicate) {
      await logAuditEvent(req, {
        companyId,
        actorId: access.user._id,
        action: 'sales_order.payment',
        entityType: 'sales_order_payment',
        entityId: payment._id,
        changedFields: ['amountMinor', 'method', 'paymentStatus', 'reference'],
      });
    }
    return res.status(duplicate ? 200 : 201).json({ success: true, data: { order: updatedOrder, payment }, duplicate });
  } catch (error) {
    if (error?.status) return res.status(error.status).json({ error: error.message });
    if (error?.code === 11000 && companyId && paymentInput) {
      const existing = await SalesOrderPayment.findOne({ companyId, idempotencyKey: paymentInput.idempotencyKey }).lean();
      if (existing && String(existing.salesOrderId) === String(req.params.orderId) && existing.amountMinor === paymentInput.amountMinor) {
        const order = await SalesOrder.findOne({ _id: req.params.orderId, companyId }).lean();
        return res.json({ success: true, data: { order, payment: existing }, duplicate: true });
      }
      return res.status(409).json({ error: 'Cette clé de règlement a déjà été utilisée.' });
    }
    if (error?.code === 20 || error?.codeName === 'IllegalOperation') {
      return res.status(503).json({ error: 'Le rapprochement atomique nécessite MongoDB en replica set.' });
    }
    return res.status(500).json({ error: 'Impossible d’enregistrer le règlement de la commande.' });
  }
});

router.post('/company/:companyId', async (req, res) => {
  try {
    const access = await resolveSalesAccess(req, res, req.params.companyId, 'orders:create');
    if (!access) return;
    let input;
    try {
      input = normalizeSalesOrderInput(req.body);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    let customer = input.customer;
    let customerId = null;
    if (input.customerId) {
      if (!mongoose.Types.ObjectId.isValid(input.customerId)) {
        return res.status(400).json({ error: 'Identifiant client invalide.' });
      }
      const savedCustomer = await Customer.findOne({
        _id: input.customerId,
        companyId: access.company._id,
      }).select('_id name email phone').lean();
      if (!savedCustomer) return res.status(404).json({ error: 'Client introuvable dans cette entreprise.' });
      customerId = savedCustomer._id;
      customer = {
        name: savedCustomer.name,
        email: savedCustomer.email || '',
        phone: savedCustomer.phone || '',
      };
    }

    const productIds = input.lines.map((line) => line.productId);
    if (productIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({ error: 'Identifiant produit invalide.' });
    }
    const products = await Product.find({
      _id: { $in: productIds },
      companyId: access.company._id,
      status: 'active',
      isAvailable: { $ne: false },
    }).select('_id name sku priceMinor currency discountPercent bulkMinQuantity bulkDiscountPercent');
    if (products.length !== productIds.length) {
      return res.status(400).json({ error: 'Un produit de la commande est introuvable dans cette entreprise.' });
    }

    const productById = new Map(products.map((product) => [String(product._id), product]));
    let totalMinor = 0;
    const lines = input.lines.map((line) => {
      const product = productById.get(line.productId);
      if (product.currency !== input.currency) {
        throw Object.assign(new Error('Tous les produits doivent utiliser la devise de la commande.'), { status: 400 });
      }
      const unitPriceMinor = lineUnitPriceMinor(product, line.quantity);
      const lineTotalMinor = line.quantity * unitPriceMinor;
      if (!Number.isSafeInteger(lineTotalMinor) || !Number.isSafeInteger(totalMinor + lineTotalMinor)) {
        throw Object.assign(new Error('Le total de la commande est trop élevé.'), { status: 400 });
      }
      totalMinor += lineTotalMinor;
      return {
        productId: product._id,
        productName: product.name,
        sku: product.sku,
        quantity: line.quantity,
        unitPriceMinor,
        lineTotalMinor,
      };
    });

    const orderNumber = `SO-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const order = await SalesOrder.create({
      companyId: access.company._id,
      customerId,
      createdBy: access.user._id,
      updatedBy: access.user._id,
      orderNumber,
      status: 'draft',
      currency: input.currency,
      customer,
      lines,
      totalMinor,
      notes: input.notes,
    });
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'sales_order.create',
      entityType: 'sales_order',
      entityId: order._id,
      changedFields: ['customer', 'lines', 'totalMinor'],
    });
    await publishOrderEvent('ORDER_CREATED', order, access.user._id);
    await notifyMerchantNewOrder({ order, company: access.company, actorId: access.user._id });
    return res.status(201).json({ success: true, data: order });
  } catch (error) {
    if (error?.status) return res.status(error.status).json({ error: error.message });
    return res.status(500).json({ error: 'Impossible de créer la commande.' });
  }
});

async function createInvoiceDraftFromOrder(req, order, access) {
  const existing = await Invoice.findOne({ companyId: access.company._id, sourceSalesOrderId: order._id }).lean();
  if (existing) return { invoice: existing, created: false };

  let input;
  try {
    input = buildInvoiceInputFromSalesOrder(order);
  } catch (error) {
    throw Object.assign(error, { status: error.status || 400 });
  }
  const customerId = order.customerId && await Customer.exists({
    _id: order.customerId,
    companyId: access.company._id,
  }) ? order.customerId : null;
  const invoice = await Invoice.create({
    ...input,
    companyId: access.company._id,
    customerId,
    sourceSalesOrderId: order._id,
    createdBy: access.user._id,
    updatedBy: access.user._id,
    invoiceNumber: '',
    status: 'draft',
  });
  await logAuditEvent(req, {
    companyId: access.company._id,
    actorId: access.user._id,
    action: 'invoice.create',
    entityType: 'invoice',
    entityId: invoice._id,
    changedFields: ['sourceSalesOrderId', 'customer', 'lines', 'totalMinor'],
  });
  return { invoice, created: true };
}

// A fulfilled order is billed automatically; the manual route stays as a fallback.
async function ensureInvoiceDraftForFulfilledOrder(req, order, access) {
  if (!getCompanyModuleKeys(access.company).includes('invoices')) return null;
  try {
    const { invoice } = await createInvoiceDraftFromOrder(req, order, access);
    return invoice;
  } catch (error) {
    console.error('Automatic invoice creation failed:', error?.message || error);
    return null;
  }
}

router.post('/:orderId/invoice', async (req, res) => {
  let companyId;
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.orderId)) {
      return res.status(400).json({ error: 'Identifiant commande invalide.' });
    }
    const summary = await SalesOrder.findById(req.params.orderId).select('companyId');
    if (!summary) return res.status(404).json({ error: 'Commande introuvable.' });
    const access = await resolveSalesAccess(req, res, summary.companyId, 'invoices:create');
    if (!access) return;
    companyId = access.company._id;

    const order = await SalesOrder.findOne({ _id: req.params.orderId, companyId: access.company._id }).lean();
    if (!order) return res.status(404).json({ error: 'Commande introuvable.' });
    const { invoice, created } = await createInvoiceDraftFromOrder(req, order, access);
    return res.status(created ? 201 : 200).json({ success: true, data: invoice, created });
  } catch (error) {
    if (error?.status) return res.status(error.status).json({ error: error.message });
    if (error?.code === 11000 && companyId) {
      const invoice = await Invoice.findOne({ companyId, sourceSalesOrderId: req.params.orderId }).lean();
      if (invoice) return res.json({ success: true, data: invoice, created: false });
    }
    return res.status(500).json({ error: 'Impossible de créer la facture depuis cette commande.' });
  }
});

async function transitionSalesOrder(req, res, action) {
  if (!mongoose.Types.ObjectId.isValid(req.params.orderId)) {
    return res.status(400).json({ error: 'Identifiant commande invalide.' });
  }
  const summary = await SalesOrder.findById(req.params.orderId).select('companyId');
  if (!summary) return res.status(404).json({ error: 'Commande introuvable.' });
  const access = await resolveSalesAccess(req, res, summary.companyId, 'orders:manage');
  if (!access) return;
  if (access.assistanceSession) {
    const attemptRecorded = await logAuditEvent(req, {
      companyId: access.company._id,
      scope: 'platform',
      actorId: access.user._id,
      action: `sales_order.${action}_attempt`,
      entityType: 'sales_order',
      entityId: String(req.params.orderId),
      changedFields: ['status', ...(action === 'confirm' || action === 'cancel' ? ['stockOnHand'] : [])],
      reason: access.assistanceSession.reason,
      assistanceSessionId: access.assistanceSession._id,
    });
    if (!attemptRecorded) return res.status(503).json({ error: 'Action refusée : journal d’audit indisponible.' });
    if (!await findActiveAssistanceSession({ sessionId: access.assistanceSession._id, actorId: access.user._id, companyId: access.company._id })) {
      return res.status(403).json({ error: 'Session d’assistance expirée ou terminée.' });
    }
  }

  if (action === 'cancel') {
    const cancellationOrder = await SalesOrder.findOne({ _id: req.params.orderId, companyId: access.company._id })
      .select('status paymentMethod paymentStatus stripePaymentIntentId paypalAuthorizationId');
    if (cancellationOrder
      && ['stripe', 'paypal'].includes(cancellationOrder.paymentMethod)
      && cancellationOrder.paymentStatus === 'authorized') {
      try {
        await voidOnlinePayment(cancellationOrder, access.company);
        cancellationOrder.paymentStatus = 'voided';
        await cancellationOrder.save();
      } catch (error) {
        return res.status(error.status || 502).json({
          error: 'Le paiement n’a pas pu être libéré. La commande reste inchangée.',
        });
      }
    }
  }

  const session = await mongoose.startSession();
  let finalOrder;
  let captureRequired = false;
  let statusChanged = false;
  try {
    await session.withTransaction(async () => {
      const order = await SalesOrder.findOne({ _id: req.params.orderId, companyId: access.company._id }).session(session);
      if (!order) throw Object.assign(new Error('Commande introuvable.'), { status: 404 });
      let onlinePayment = ['stripe', 'paypal'].includes(order.paymentMethod);
      // The customer's online payment did not complete: the business can still take the
      // order and get paid on site instead of leaving the order blocked.
      if (action === 'confirm' && onlinePayment && order.status === 'draft'
        && order.paymentStatus !== 'authorized' && req.body?.collectAtVenue === true) {
        order.paymentMethod = 'pay_at_venue';
        order.paymentStatus = 'unpaid';
        onlinePayment = false;
      }
      if (action === 'confirm' && onlinePayment && order.status === 'confirmed' && order.paymentStatus === 'authorized') {
        captureRequired = true;
        finalOrder = order;
        return;
      }
      if (!canTransitionSalesOrder(order.status, action)) {
        throw Object.assign(new Error('Cette transition de commande est impossible.'), { status: 409 });
      }
      if (action === 'confirm' && onlinePayment && order.paymentStatus !== 'authorized') {
        throw Object.assign(new Error('Le paiement du client doit être autorisé avant de confirmer la commande.'), { status: 409 });
      }
      if (action === 'fulfill' && onlinePayment && order.paymentStatus !== 'paid') {
        throw Object.assign(new Error('La capture du paiement doit réussir avant de servir la commande.'), { status: 409 });
      }
      captureRequired = action === 'confirm' && onlinePayment;

      if (action === 'confirm' || (action === 'cancel' && (order.status === 'confirmed' || order.status === 'ready'))) {
        const restoring = action === 'cancel';
        for (const line of order.lines) {
          const delta = restoring ? line.quantity : -line.quantity;
          const stockFilter = { _id: line.productId, companyId: access.company._id };
          if (!restoring) stockFilter.stockOnHand = { $gte: line.quantity };
          const product = await Product.findOneAndUpdate(
            stockFilter,
            { $inc: { stockOnHand: delta }, $set: { updatedBy: access.user._id } },
            { new: true, session, runValidators: true }
          );
          if (!product) {
            throw Object.assign(new Error('Stock insuffisant ou produit indisponible.'), { status: 409 });
          }
          await InventoryMovement.create([{
            companyId: access.company._id,
            productId: product._id,
            actorId: access.user._id,
            delta,
            reason: restoring ? 'return' : 'sale',
            note: `${restoring ? 'Cancelled' : 'Sales order'} ${order.orderNumber}`,
            balanceAfter: product.stockOnHand,
          }], { session });
        }
      }

      if (action === 'confirm') {
        order.status = 'confirmed';
        order.confirmedAt = new Date();
      } else if (action === 'ready') {
        order.status = 'ready';
        order.readyAt = new Date();
      } else if (action === 'fulfill') {
        order.status = 'fulfilled';
        order.fulfilledAt = new Date();
      } else {
        order.status = 'cancelled';
        order.cancelledAt = new Date();
      }

      if (action === 'cancel' && order.promotionCouponId) {
        if (order.promotionReservationStatus === 'reserved') {
          await releaseCouponReservation(order.promotionCouponId, session);
          order.promotionReservationStatus = 'released';
        } else if (order.promotionReservationStatus === 'redeemed') {
          await releaseCouponRedemption(order.promotionCouponId, session);
          order.promotionReservationStatus = 'released';
        }
      }
      if (action === 'cancel') {
        await restoreLoyaltyForCancelledOrder(order, session);
      }
      order.updatedBy = access.user._id;
      await order.save({ session });
      finalOrder = order;
      statusChanged = true;
    });

    if (captureRequired) {
      let captured;
      try {
        captured = await captureOnlinePayment(finalOrder, access.company);
      } catch (error) {
        return res.status(error.status || 502).json({
          error: 'La commande est confirmée, mais la capture du paiement a échoué. Réessaie la capture avant de servir la commande.',
          code: 'PAYMENT_CAPTURE_PENDING',
        });
      }
      if (captured.amountMinor !== finalOrder.totalMinor) {
        return res.status(502).json({
          error: 'Le montant capturé ne correspond pas au total. La commande reste bloquée pour vérification.',
          code: 'PAYMENT_CAPTURE_AMOUNT_MISMATCH',
        });
      }

      const recorded = await recordCapturedPayment({
        orderId: finalOrder._id,
        companyId: access.company._id,
        provider: finalOrder.paymentMethod,
        transactionId: captured.transactionId,
        amountMinor: captured.amountMinor,
        currency: finalOrder.currency,
      });
      finalOrder = recorded.order;
    }

    if (action === 'confirm'
      && finalOrder.promotionCouponId
      && finalOrder.promotionReservationStatus === 'reserved') {
      await commitCouponReservation(finalOrder.promotionCouponId);
      finalOrder.promotionReservationStatus = 'redeemed';
      await finalOrder.save();
    }

    if (statusChanged && action === 'fulfill') {
      await ensureInvoiceDraftForFulfilledOrder(req, finalOrder, access);
      await publishOrderEvent('ORDER_COMPLETED', finalOrder, access.user._id);
    }
    if (statusChanged && action === 'cancel') {
      // Reverses the points earned by this order once, before any secondary work. Never throws.
      await reverseGoOnPointsForCancelledOrder(finalOrder);
      await publishOrderEvent('ORDER_CANCELLED', finalOrder, access.user._id);
    }

    if (statusChanged) {
      await notifyOrderStatusChange({ order: finalOrder, companyName: access.company.name, actorId: access.user._id });
    }

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      ...(access.assistanceSession ? { scope: 'platform', reason: access.assistanceSession.reason, assistanceSessionId: access.assistanceSession._id } : {}),
      action: `sales_order.${action}`,
      entityType: 'sales_order',
      entityId: finalOrder._id,
      changedFields: ['status', ...(action === 'confirm' || action === 'cancel' ? ['stockOnHand'] : [])],
    });
    return res.json({ success: true, data: finalOrder });
  } catch (error) {
    if (error?.status) return res.status(error.status).json({ error: error.message });
    if (error?.code === 20 || error?.codeName === 'IllegalOperation') {
      return res.status(503).json({ error: 'La confirmation atomique exige MongoDB en replica set, comme MongoDB Atlas.' });
    }
    return res.status(500).json({ error: 'Impossible de mettre à jour la commande.' });
  } finally {
    await session.endSession();
  }
}

router.post('/:orderId/confirm', (req, res) => transitionSalesOrder(req, res, 'confirm'));
router.post('/:orderId/ready', (req, res) => transitionSalesOrder(req, res, 'ready'));
router.post('/:orderId/fulfill', (req, res) => transitionSalesOrder(req, res, 'fulfill'));
router.post('/:orderId/cancel', (req, res) => transitionSalesOrder(req, res, 'cancel'));

module.exports = router;