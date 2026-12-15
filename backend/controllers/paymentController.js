'use strict';

const mongoose = require('mongoose');
const User = require('../models/User');
const Company = require('../models/company');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const { resolveCompanyAccess } = require('../services/rbacService');
const { logAuditEvent } = require('../services/auditLogService');
const {
  assertOnlinePaymentReady,
  authorizeSavedStripeCard,
  captureOnlinePayment,
  createPaypalOrder,
  createStripeCheckoutSession,
  recordCapturedAppointment,
  recordCapturedPayment,
  verifyStripeCheckoutSession,
  voidOnlinePayment,
} = require('../services/onlinePaymentService');
const { refundPayment } = require('../services/paymentRefundService');
const { recordPaymentTransaction } = require('../services/paymentTransactionService');
const { getPaymentSessionTtlMs } = require('../utils/paymentConfig');
const paymentLogger = require('../utils/paymentLogger');

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function extractTargetRequest(body = {}) {
  const orderId = String(body.orderId || '').trim();
  const appointmentId = String(body.appointmentId || '').trim();
  if (orderId && appointmentId) throw httpError(400, 'Fournis soit orderId, soit appointmentId.');
  if (!orderId && !appointmentId) throw httpError(400, 'orderId ou appointmentId est requis.');
  if (orderId) {
    if (!mongoose.Types.ObjectId.isValid(orderId)) throw httpError(400, 'Identifiant de commande invalide.');
    return { orderId, appointmentId: null, targetType: 'order' };
  }
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) throw httpError(400, 'Identifiant de rendez-vous invalide.');
  return { orderId: null, appointmentId, targetType: 'appointment' };
}

async function loadTarget(request) {
  const target = request.targetType === 'appointment'
    ? await Appointment.findById(request.appointmentId)
    : await SalesOrder.findById(request.orderId);
  if (!target) {
    throw httpError(404, request.targetType === 'appointment' ? 'Rendez-vous introuvable.' : 'Commande introuvable.');
  }
  return target;
}

async function requireMerchantAccess(req, companyId, permission = 'orders:manage') {
  if (!req.user?.uid) throw httpError(401, 'Authentification requise.');
  const access = await resolveCompanyAccess({
    firebaseUid: req.user.uid,
    companyId: String(companyId),
    permission,
  });
  if (access.error) throw httpError(access.error.status || 403, access.error.message || 'Accès refusé.');
  return access;
}

async function resolveTargetWithMerchantAccess(req, body) {
  const request = extractTargetRequest(body);
  const target = await loadTarget(request);
  const access = await requireMerchantAccess(req, target.companyId, 'orders:manage');
  return { ...request, target, access };
}

async function resolveTargetWithPayerAccess(req, body) {
  const request = extractTargetRequest(body);
  const target = await loadTarget(request);
  if (!req.user?.uid) throw httpError(401, 'Authentification requise.');
  const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id firebaseUid name email');
  if (!user) throw httpError(401, 'Utilisateur introuvable.');
  const ownerId = request.targetType === 'appointment' ? target.senderId : target.createdBy;
  if (ownerId && String(ownerId) === String(user._id)) {
    return { ...request, target, user, isMerchant: false };
  }
  const access = await resolveCompanyAccess({
    firebaseUid: req.user.uid,
    companyId: String(target.companyId),
    permission: 'orders:manage',
  });
  if (!access.error) return { ...request, target, user, isMerchant: true, access };
  throw httpError(403, 'Accès refusé à ce paiement.');
}

/**
 * A payment session can only be used while the order is draft (or the appointment pending),
 * before the configured TTL and while it has not been finalized/cancelled.
 */
function assertPaymentTargetPayable(target, targetType, { now = Date.now() } = {}) {
  if (!target) throw httpError(404, 'Paiement introuvable.');
  if (target.status === 'cancelled') {
    throw httpError(409, 'Ce paiement est annulé et ne peut plus être utilisé.');
  }
  const expectedStatus = targetType === 'appointment' ? 'pending' : 'draft';
  if (target.status !== expectedStatus) {
    throw httpError(409, 'Le paiement a expiré ou n’est plus en attente.');
  }
  if (['paid', 'refunded', 'partially_refunded', 'voided'].includes(String(target.paymentStatus || ''))) {
    throw httpError(409, 'Ce paiement a déjà été traité.');
  }
  const createdAt = new Date(target.createdAt).getTime();
  if (Number.isFinite(createdAt) && now - createdAt > getPaymentSessionTtlMs()) {
    throw httpError(409, 'Le paiement a expiré. Crée une nouvelle commande pour réessayer.');
  }
}

function respondPaymentError(res, error, fallback) {
  const status = Number(error?.status) || 500;
  if (status >= 500) return res.status(status).json({ error: fallback });
  return res.status(status).json({
    error: error?.message || fallback,
    ...(error?.code ? { code: error.code } : {}),
  });
}

async function safeAudit(req, event) {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    return await logAuditEvent(req, event);
  } catch (_) {
    return false;
  }
}

async function recordCreatedTransaction(input) {
  try {
    return await recordPaymentTransaction(input);
  } catch (_) {
    return null;
  }
}

function paymentTargets(targetType, target) {
  return {
    orderId: targetType === 'order' ? target._id : null,
    appointmentId: targetType === 'appointment' ? target._id : null,
    customerId: targetType === 'appointment' ? (target.senderId || null) : (target.createdBy || null),
  };
}

async function createPaypalOrderHandler(req, res) {
  let context = { provider: 'paypal' };
  try {
    const resolved = await resolveTargetWithPayerAccess(req, req.body);
    const { target, targetType, orderId, appointmentId } = resolved;
    context = { ...context, orderId: orderId || undefined, appointmentId: appointmentId || undefined };
    assertPaymentTargetPayable(target, targetType);
    if (target.paymentMethod !== 'paypal') throw httpError(409, 'Ce paiement n’utilise pas PayPal.');
    const company = await Company.findById(target.companyId);
    if (!company) throw httpError(404, 'Entreprise introuvable.');
    context.companyId = String(company._id);
    assertOnlinePaymentReady('paypal', target.currency, company);
    const checkout = await createPaypalOrder(target, company);
    target.paypalOrderId = checkout.paypalOrderId;
    if (typeof target.save === 'function') await target.save();
    const targets = paymentTargets(targetType, target);
    await recordCreatedTransaction({
      idempotencyKey: `create:paypal:${target._id}:${checkout.paypalOrderId}`,
      provider: 'paypal',
      externalId: checkout.paypalOrderId,
      amount: target.totalMinor,
      currency: target.currency,
      orderId: targets.orderId,
      appointmentId: targets.appointmentId,
      merchantId: company._id,
      customerId: targets.customerId,
      status: 'pending',
    });
    paymentLogger.create('paypal', {
      ...context,
      transactionId: checkout.paypalOrderId,
      amountMinor: target.totalMinor,
      currency: target.currency,
    });
    return res.json({
      success: true,
      data: {
        provider: 'paypal',
        orderId: orderId || null,
        appointmentId: appointmentId || null,
        paypalOrderId: checkout.paypalOrderId,
        checkoutUrl: checkout.url,
        approvalUrl: checkout.url,
      },
    });
  } catch (error) {
    paymentLogger.error('create', error, context);
    return respondPaymentError(res, error, 'Impossible de créer la commande PayPal.');
  }
}

async function capturePaypalOrderHandler(req, res) {
  let context = { provider: 'paypal' };
  try {
    const resolved = await resolveTargetWithMerchantAccess(req, req.body);
    const { target, targetType, orderId, appointmentId, access } = resolved;
    context = { ...context, orderId: orderId || undefined, appointmentId: appointmentId || undefined };
    if (target.paymentMethod !== 'paypal') throw httpError(409, 'Ce paiement n’utilise pas PayPal.');
    if (target.paymentStatus === 'paid') {
      paymentLogger.info('capture', 'payment already captured', { provider: 'paypal', ...context, duplicate: true });
      return res.json({
        success: true,
        data: {
          provider: 'paypal',
          status: 'captured',
          alreadyCaptured: true,
          ...(targetType === 'order' ? { order: target } : { appointment: target }),
        },
      });
    }
    if (target.paymentStatus !== 'authorized') throw httpError(409, 'Aucun paiement PayPal autorisé à capturer.');
    const company = await Company.findById(target.companyId);
    if (!company) throw httpError(404, 'Entreprise introuvable.');
    context.companyId = String(company._id);
    const capture = await captureOnlinePayment(target, company);
    if (!capture?.transactionId || capture.amountMinor !== target.totalMinor) {
      throw httpError(502, 'Le montant capturé ne correspond pas au total.');
    }
    let data;
    if (targetType === 'appointment') {
      const appointment = await recordCapturedAppointment({
        appointmentId: target._id,
        companyId: target.companyId,
        provider: 'paypal',
        transactionId: capture.transactionId,
        amountMinor: capture.amountMinor,
        currency: target.currency,
      });
      data = {
        provider: 'paypal', transactionId: capture.transactionId, amountMinor: capture.amountMinor,
        status: 'captured', appointment,
      };
    } else {
      const recorded = await recordCapturedPayment({
        orderId: target._id,
        companyId: target.companyId,
        provider: 'paypal',
        transactionId: capture.transactionId,
        amountMinor: capture.amountMinor,
        currency: target.currency,
      });
      data = {
        provider: 'paypal', transactionId: capture.transactionId, amountMinor: capture.amountMinor,
        status: 'captured', order: recorded.order, payment: recorded.payment,
      };
    }
    await safeAudit(req, {
      companyId: company._id,
      actorId: access?.user?._id || null,
      actorType: 'user',
      action: targetType === 'appointment' ? 'appointment.update' : 'sales_order.payment',
      entityType: targetType === 'appointment' ? 'appointment' : 'sales_order',
      entityId: target._id,
      changedFields: ['paymentStatus', 'amountMinor', 'reference'],
    });
    paymentLogger.capture('paypal', {
      ...context,
      transactionId: capture.transactionId,
      amountMinor: capture.amountMinor,
      currency: target.currency,
    });
    return res.json({ success: true, data });
  } catch (error) {
    paymentLogger.error('capture', error, context);
    return respondPaymentError(res, error, 'La capture PayPal a échoué.');
  }
}

async function voidPaypalOrderHandler(req, res) {
  let context = { provider: 'paypal' };
  try {
    const resolved = await resolveTargetWithMerchantAccess(req, req.body);
    const { target, targetType, orderId, appointmentId, access } = resolved;
    context = { ...context, orderId: orderId || undefined, appointmentId: appointmentId || undefined };
    if (target.paymentMethod !== 'paypal') throw httpError(409, 'Ce paiement n’utilise pas PayPal.');
    if (target.paymentStatus === 'voided') {
      paymentLogger.info('void', 'payment already voided', { provider: 'paypal', ...context, duplicate: true });
      return res.json({
        success: true,
        data: {
          provider: 'paypal', status: 'voided', alreadyVoided: true,
          ...(targetType === 'order' ? { order: target } : { appointment: target }),
        },
      });
    }
    if (target.paymentStatus !== 'authorized') throw httpError(409, 'Aucun paiement PayPal autorisé à annuler.');
    const company = await Company.findById(target.companyId);
    if (!company) throw httpError(404, 'Entreprise introuvable.');
    context.companyId = String(company._id);
    await voidOnlinePayment(target, company);
    target.paymentStatus = 'voided';
    if (typeof target.save === 'function') await target.save();
    await safeAudit(req, {
      companyId: company._id,
      actorId: access?.user?._id || null,
      actorType: 'user',
      action: targetType === 'appointment' ? 'appointment.update' : 'sales_order.payment',
      entityType: targetType === 'appointment' ? 'appointment' : 'sales_order',
      entityId: target._id,
      changedFields: ['paymentStatus'],
    });
    paymentLogger.voidPayment('paypal', { ...context });
    return res.json({
      success: true,
      data: {
        provider: 'paypal', status: 'voided',
        ...(targetType === 'order' ? { order: target } : { appointment: target }),
      },
    });
  } catch (error) {
    paymentLogger.error('void', error, context);
    return respondPaymentError(res, error, 'L’annulation PayPal a échoué.');
  }
}

async function createStripePaymentIntentHandler(req, res) {
  let context = { provider: 'stripe' };
  try {
    const resolved = await resolveTargetWithPayerAccess(req, req.body);
    const { target, targetType, orderId, appointmentId } = resolved;
    context = { ...context, orderId: orderId || undefined, appointmentId: appointmentId || undefined };
    if (target.paymentMethod !== 'stripe') throw httpError(409, 'Ce paiement n’utilise pas Stripe.');
    if (target.paymentStatus === 'authorized' && target.stripePaymentIntentId) {
      return res.json({
        success: true,
        data: {
          provider: 'stripe', paymentIntentId: target.stripePaymentIntentId,
          status: 'authorized', alreadyAuthorized: true,
        },
      });
    }
    assertPaymentTargetPayable(target, targetType);
    const company = await Company.findById(target.companyId);
    if (!company) throw httpError(404, 'Entreprise introuvable.');
    context.companyId = String(company._id);
    assertOnlinePaymentReady('stripe', target.currency, company);
    const targets = paymentTargets(targetType, target);
    const savedPaymentMethodId = String(req.body?.savedPaymentMethodId || '').trim();
    if (savedPaymentMethodId) {
      const user = await User.findOne({ firebaseUid: req.user.uid })
        .select('_id firebaseUid name email +stripeCustomerId +stripeCardConsentAt');
      if (!user?.stripeCustomerId || !user?.stripeCardConsentAt) {
        throw httpError(403, 'Enregistre une carte et accepte son utilisation future dans ton profil.');
      }
      const paymentIntentId = await authorizeSavedStripeCard(target, company, user, savedPaymentMethodId);
      target.stripePaymentIntentId = paymentIntentId;
      target.paymentStatus = 'authorized';
      if (typeof target.save === 'function') await target.save();
      await recordCreatedTransaction({
        idempotencyKey: `create:stripe:saved:${target._id}:${paymentIntentId}`,
        provider: 'stripe',
        externalId: paymentIntentId,
        amount: target.totalMinor,
        currency: target.currency,
        orderId: targets.orderId,
        appointmentId: targets.appointmentId,
        merchantId: company._id,
        customerId: targets.customerId,
        status: 'authorized',
      });
      paymentLogger.create('stripe', {
        ...context,
        transactionId: paymentIntentId,
        amountMinor: target.totalMinor,
        currency: target.currency,
      });
      return res.json({
        success: true,
        data: { provider: 'stripe', paymentIntentId, status: 'authorized', savedCard: true },
      });
    }

    const checkout = await createStripeCheckoutSession(target, company);
    target.stripeCheckoutSessionId = checkout.stripeCheckoutSessionId;
    target.stripePaymentIntentId = checkout.stripePaymentIntentId || target.stripePaymentIntentId || '';
    if (typeof target.save === 'function') await target.save();
    await recordCreatedTransaction({
      idempotencyKey: `create:stripe:checkout:${target._id}:${checkout.stripeCheckoutSessionId}`,
      provider: 'stripe',
      externalId: checkout.stripePaymentIntentId || checkout.stripeCheckoutSessionId,
      amount: target.totalMinor,
      currency: target.currency,
      orderId: targets.orderId,
      appointmentId: targets.appointmentId,
      merchantId: company._id,
      customerId: targets.customerId,
      status: 'pending',
    });
    paymentLogger.create('stripe', {
      ...context,
      transactionId: checkout.stripeCheckoutSessionId,
      amountMinor: target.totalMinor,
      currency: target.currency,
    });
    return res.json({
      success: true,
      data: {
        provider: 'stripe',
        sessionId: checkout.stripeCheckoutSessionId,
        paymentIntentId: checkout.stripePaymentIntentId || '',
        checkoutUrl: checkout.url,
        url: checkout.url,
        status: 'requires_payment',
      },
    });
  } catch (error) {
    paymentLogger.error('create', error, context);
    return respondPaymentError(res, error, 'Impossible de créer le paiement Stripe.');
  }
}

async function confirmStripePaymentHandler(req, res) {
  let context = { provider: 'stripe' };
  try {
    const resolved = await resolveTargetWithPayerAccess(req, req.body);
    const { target, targetType, orderId, appointmentId, access } = resolved;
    context = { ...context, orderId: orderId || undefined, appointmentId: appointmentId || undefined };
    if (target.paymentMethod !== 'stripe') throw httpError(409, 'Ce paiement n’utilise pas Stripe.');
    if (target.paymentStatus === 'paid') {
      return res.json({ success: true, data: { provider: 'stripe', status: 'paid', alreadyConfirmed: true } });
    }
    if (target.paymentStatus === 'authorized' && target.stripePaymentIntentId) {
      return res.json({
        success: true,
        data: {
          provider: 'stripe', paymentIntentId: target.stripePaymentIntentId,
          status: 'authorized', alreadyConfirmed: true,
        },
      });
    }
    assertPaymentTargetPayable(target, targetType);
    const sessionId = String(req.body?.sessionId || target.stripeCheckoutSessionId || '').trim();
    if (!sessionId) throw httpError(400, 'Session de paiement manquante.');
    const company = await Company.findById(target.companyId);
    if (!company) throw httpError(404, 'Entreprise introuvable.');
    context.companyId = String(company._id);
    context.transactionId = sessionId;
    const paymentIntentId = await verifyStripeCheckoutSession(target, company, sessionId);
    target.stripePaymentIntentId = paymentIntentId;
    target.paymentStatus = 'authorized';
    if (typeof target.save === 'function') await target.save();
    await safeAudit(req, {
      companyId: company._id,
      actorId: access?.user?._id || null,
      actorType: access?.user?._id ? 'user' : 'guest',
      action: targetType === 'appointment' ? 'appointment.update' : 'sales_order.payment',
      entityType: targetType === 'appointment' ? 'appointment' : 'sales_order',
      entityId: target._id,
      changedFields: ['paymentStatus'],
    });
    paymentLogger.info('confirm', 'stripe payment confirmed', {
      provider: 'stripe',
      ...context,
      transactionId: paymentIntentId,
      status: 'authorized',
    });
    return res.json({
      success: true,
      data: { provider: 'stripe', paymentIntentId, status: 'authorized' },
    });
  } catch (error) {
    paymentLogger.error('confirm', error, context);
    return respondPaymentError(res, error, 'Impossible de confirmer le paiement Stripe.');
  }
}

async function handleRefund(req, res, provider) {
  let context = { provider };
  try {
    const resolved = await resolveTargetWithMerchantAccess(req, req.body);
    const { target, targetType, orderId, appointmentId, access } = resolved;
    context = { ...context, orderId: orderId || undefined, appointmentId: appointmentId || undefined };
    const company = await Company.findById(target.companyId);
    if (!company) throw httpError(404, 'Entreprise introuvable.');
    context.companyId = String(company._id);
    const idempotencyKey = String(
      req.body?.idempotencyKey || req.get?.('Idempotency-Key') || ''
    ).trim();
    const result = await refundPayment({
      provider,
      target,
      targetType,
      company,
      amountMinor: req.body?.amountMinor,
      reason: req.body?.reason,
      idempotencyKey,
      actorId: access?.user?._id || null,
    });
    paymentLogger.refund(provider, {
      ...context,
      refundId: result.refund?.refundId || (result.refund?._id ? String(result.refund._id) : undefined),
      transactionId: result.refund?.transactionId || undefined,
      amountMinor: result.amountMinor,
      currency: result.currency,
      status: result.refund?.status,
      duplicate: result.duplicate,
    });
    return res.status(result.duplicate ? 200 : 201).json({
      success: true,
      data: {
        refund: result.refund,
        amountMinor: result.amountMinor,
        currency: result.currency,
        duplicate: result.duplicate,
        ...(targetType === 'order' ? { order: result.target } : { appointment: result.target }),
      },
    });
  } catch (error) {
    paymentLogger.error('refund', error, context);
    return respondPaymentError(res, error, 'Le remboursement a échoué.');
  }
}

function refundPaypalHandler(req, res) {
  return handleRefund(req, res, 'paypal');
}

function refundStripeHandler(req, res) {
  return handleRefund(req, res, 'stripe');
}

module.exports = {
  assertPaymentTargetPayable,
  capturePaypalOrderHandler,
  confirmStripePaymentHandler,
  createPaypalOrderHandler,
  createStripePaymentIntentHandler,
  extractTargetRequest,
  refundPaypalHandler,
  refundStripeHandler,
  voidPaypalOrderHandler,
};
