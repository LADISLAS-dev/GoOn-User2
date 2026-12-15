'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');
const SalesOrderPayment = require('../models/SalesOrderPayment');
const PaymentRefund = require('../models/PaymentRefund');
const PaymentTransaction = require('../models/PaymentTransaction');
const { logAuditEvent } = require('./auditLogService');
const {
  getStripe,
  getStripeAccountIdForOrder,
  paypalRequest,
} = require('./onlinePaymentService');
const { markRefundedTransactions } = require('./paymentTransactionService');
const paymentLogger = require('../utils/paymentLogger');

const PROVIDERS = ['stripe', 'paypal'];
const REFUNDABLE_STATUSES = ['paid', 'partially_refunded'];
const REFUND_STATUS = {
  PENDING: 'pending',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
  PENDING_PROVIDER: 'pending_provider',
};

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function normalizeProvider(provider) {
  const value = String(provider || '').toLowerCase();
  if (!PROVIDERS.includes(value)) throw fail(400, 'Fournisseur de paiement invalide.');
  return value;
}

function normalizeCurrency(value, fallback = 'USD') {
  const currency = String(value || fallback).trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw fail(400, 'Devise de remboursement invalide.');
  return currency;
}

function normalizeRefundAmount(amountMinor) {
  if (amountMinor === undefined || amountMinor === null || amountMinor === '') return null;
  const amount = Number(amountMinor);
  if (!Number.isSafeInteger(amount) || amount < 1) throw fail(400, 'Le montant du remboursement est invalide.');
  return amount;
}

function cleanReason(reason) {
  return String(reason || '').trim().slice(0, 300);
}

function mapStripeReason(reason) {
  const value = String(reason || '').trim().toLowerCase();
  if (['duplicate', 'fraudulent', 'requested_by_customer'].includes(value)) return value;
  return undefined;
}

function buildRefundIdempotencyKey({ provider, orderId, appointmentId, amountMinor, explicitKey }) {
  const explicit = String(explicitKey || '').trim();
  if (explicit) return explicit.slice(0, 200);
  const target = orderId ? `order:${orderId}` : `appointment:${appointmentId}`;
  const amountPart = amountMinor ? `amount:${amountMinor}` : 'full';
  return `refund:${provider}:${target}:${amountPart}`.slice(0, 200);
}

function shortProviderRequestId(idempotencyKey) {
  return `goon_rf_${crypto.createHash('sha256').update(String(idempotencyKey)).digest('hex').slice(0, 24)}`;
}

async function resolveQuery(value) {
  if (!value) return null;
  if (typeof value.lean === 'function') return value.lean();
  return value;
}

async function defaultLogAudit(req, event) {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    return await logAuditEvent(req, event);
  } catch (_) {
    return false;
  }
}

async function resolveProviderSource({ provider, target, targetType, company, deps }) {
  if (provider === 'stripe') {
    const intentId = String(target.stripePaymentIntentId || '').trim();
    if (!intentId) throw fail(409, 'Le paiement Stripe à rembourser est introuvable.');
    const stripeAccountId = getStripeAccountIdForOrder(target, company);
    if (!stripeAccountId) throw fail(409, 'Le compte Stripe du marchand est introuvable pour ce remboursement.');
    const payment = targetType === 'order'
      ? await resolveQuery(await SalesOrderPayment.findOne({
        companyId: company._id,
        salesOrderId: target._id,
        method: 'stripe',
        status: { $in: ['captured', 'partially_refunded', 'refunded'] },
      }))
      : null;
    return { payment, transactionId: intentId, stripeAccountId, paypalMerchantId: '' };
  }

  const merchantId = String(company.paymentAccounts?.paypal?.merchantId || '').trim();
  if (!merchantId) throw fail(409, 'Le compte PayPal du marchand n’est pas connecté.');
  let payment = null;
  let captureId = '';
  if (targetType === 'order') {
    payment = await resolveQuery(await SalesOrderPayment.findOne({
      companyId: company._id,
      salesOrderId: target._id,
      method: 'paypal',
      status: { $in: ['captured', 'partially_refunded'] },
    }));
    if (payment?.providerTransactionId) captureId = String(payment.providerTransactionId);
  }
  if (!captureId) {
    const findTransaction = deps.findPaypalTransaction || ((filter) => PaymentTransaction.findOne(filter));
    const transaction = await resolveQuery(await findTransaction({
      provider: 'paypal',
      status: { $in: ['captured', 'partially_refunded'] },
      externalId: { $ne: '' },
      ...(targetType === 'order' ? { orderId: target._id } : { appointmentId: target._id }),
    }));
    if (transaction?.externalId) captureId = String(transaction.externalId);
  }
  if (!captureId) throw fail(409, 'Le paiement PayPal capturé est introuvable pour ce remboursement.');
  return { payment, transactionId: captureId, stripeAccountId: '', paypalMerchantId: merchantId };
}

async function executeRefund({ provider, target, company, source, amountMinor, currency, reason, idempotencyKey, refundRecord, deps }) {
  if (provider === 'stripe') {
    const stripe = deps.stripe || getStripe();
    const params = {
      payment_intent: source.transactionId,
      amount: amountMinor,
      refund_application_fee: true,
      metadata: {
        goonOrderId: String(target._id),
        goonCompanyId: String(company._id),
        goonRefundId: String(refundRecord._id || ''),
      },
    };
    const stripeReason = mapStripeReason(reason);
    if (stripeReason) params.reason = stripeReason;
    const refund = await stripe.refunds.create(params, {
      stripeAccount: source.stripeAccountId,
      idempotencyKey: `goon_refund_${idempotencyKey}`.slice(0, 255),
    });
    if (!refund?.id || !['succeeded', 'pending'].includes(String(refund.status))) {
      throw fail(502, 'Stripe n’a pas accepté le remboursement.');
    }
    return {
      refundId: refund.id,
      status: String(refund.status) === 'succeeded' ? REFUND_STATUS.SUCCEEDED : REFUND_STATUS.PENDING_PROVIDER,
      payload: refund,
    };
  }

  const request = deps.requestPaypal || paypalRequest;
  const body = {
    amount: { currency_code: currency, value: (amountMinor / 100).toFixed(2) },
  };
  if (reason) body.note_to_payer = reason.slice(0, 255);
  const refund = await request(`/v2/payments/captures/${encodeURIComponent(source.transactionId)}/refund`, {
    method: 'POST',
    merchantId: source.paypalMerchantId,
    requestId: shortProviderRequestId(idempotencyKey),
    body,
  });
  const providerStatus = String(refund?.status || '').toUpperCase();
  if (!refund?.id || !['COMPLETED', 'PENDING'].includes(providerStatus)) {
    throw fail(502, 'PayPal n’a pas accepté le remboursement.');
  }
  return {
    refundId: refund.id,
    status: providerStatus === 'COMPLETED' ? REFUND_STATUS.SUCCEEDED : REFUND_STATUS.PENDING_PROVIDER,
    payload: refund,
  };
}

/**
 * Refund a captured Stripe or PayPal payment. Idempotent: the same idempotency key
 * returns the existing history record and never calls the provider twice.
 */
async function refundPayment(options = {}) {
  const provider = normalizeProvider(options.provider);
  const target = options.target;
  const targetType = options.targetType === 'appointment' ? 'appointment' : 'order';
  const company = options.company;
  const deps = options.deps || {};
  if (!target || !target._id || !company || !company._id) {
    throw fail(400, 'Les informations de remboursement sont invalides.');
  }
  if (target.paymentMethod && target.paymentMethod !== provider) {
    throw fail(409, 'Le moyen de paiement ne correspond pas au prestataire demandé.');
  }

  const totalMinor = Number(target.totalMinor || 0);
  const alreadyRefunded = Number(target.refundedMinor || 0);
  const remainingMinor = Math.max(0, totalMinor - alreadyRefunded);
  const explicitAmount = normalizeRefundAmount(options.amountMinor);
  const amountMinor = explicitAmount || remainingMinor;
  const currency = normalizeCurrency(target.currency);
  const reason = cleanReason(options.reason);
  const orderId = targetType === 'order' ? String(target._id) : null;
  const appointmentId = targetType === 'appointment' ? String(target._id) : null;
  const idempotencyKey = buildRefundIdempotencyKey({
    provider,
    orderId,
    appointmentId,
    amountMinor: explicitAmount,
    explicitKey: options.idempotencyKey,
  });

  const existing = await resolveQuery(await PaymentRefund.findOne({ provider, idempotencyKey }));
  if (existing) {
    if (existing.status === REFUND_STATUS.FAILED) {
      throw fail(409, 'Un remboursement avec cette clé a déjà échoué. Vérifie le paiement ou utilise une nouvelle clé.');
    }
    return {
      refund: existing,
      duplicate: true,
      target,
      amountMinor: existing.amountMinor,
      currency: existing.currency,
    };
  }

  if (!REFUNDABLE_STATUSES.includes(String(target.paymentStatus || ''))) {
    if (target.paymentStatus === 'authorized') {
      throw fail(409, 'Le paiement est seulement autorisé. Utilise l’annulation (void) au lieu d’un remboursement.');
    }
    if (target.paymentStatus === 'voided') {
      throw fail(409, 'Le paiement a été annulé, il n’y a rien à rembourser.');
    }
    if (target.paymentStatus === 'refunded') {
      throw fail(409, 'Le paiement est déjà entièrement remboursé.');
    }
    if (target.status === 'cancelled') {
      throw fail(409, 'La commande est annulée et son paiement n’est pas capturé.');
    }
    throw fail(409, 'Aucun paiement capturé à rembourser.');
  }
  if (remainingMinor <= 0) {
    throw fail(409, 'Le paiement est déjà entièrement remboursé.');
  }
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 1) {
    throw fail(400, 'Le montant du remboursement est invalide.');
  }
  if (amountMinor > remainingMinor) {
    throw fail(409, 'Le montant dépasse le solde remboursable.');
  }

  const source = await resolveProviderSource({ provider, target, targetType, company, deps });
  const actorId = options.actorId || null;
  const customerId = targetType === 'appointment' ? (target.senderId || null) : (target.createdBy || null);

  let refundRecord;
  try {
    refundRecord = await PaymentRefund.create({
      provider,
      idempotencyKey,
      status: REFUND_STATUS.PENDING,
      refundId: '',
      transactionId: source.transactionId,
      orderId: targetType === 'order' ? target._id : null,
      appointmentId: targetType === 'appointment' ? target._id : null,
      paymentId: source.payment?._id || null,
      companyId: company._id,
      merchantName: String(company.name || '').slice(0, 160),
      actorId,
      customerId,
      amountMinor,
      currency,
      reason,
    });
  } catch (error) {
    if (error?.code === 11000) {
      const duplicate = await resolveQuery(await PaymentRefund.findOne({ provider, idempotencyKey }));
      if (duplicate) {
        return {
          refund: duplicate,
          duplicate: true,
          target,
          amountMinor: duplicate.amountMinor,
          currency: duplicate.currency,
        };
      }
    }
    throw error;
  }

  let providerResult;
  try {
    providerResult = await executeRefund({
      provider, target, company, source, amountMinor, currency, reason, idempotencyKey, refundRecord, deps,
    });
  } catch (error) {
    refundRecord.status = REFUND_STATUS.FAILED;
    refundRecord.failureMessage = String(error?.message || error || 'Erreur inconnue').slice(0, 300);
    refundRecord.processedAt = new Date();
    if (typeof refundRecord.save === 'function') await refundRecord.save().catch(() => {});
    paymentLogger.error('refund', error, {
      provider,
      orderId: orderId || undefined,
      appointmentId: appointmentId || undefined,
      refundId: refundRecord._id ? String(refundRecord._id) : undefined,
      amountMinor,
      currency,
      merchantId: String(company._id),
    });
    const status = Number(error?.status);
    if (status >= 400 && status < 500) throw error;
    throw fail(502, 'Le remboursement a échoué chez le prestataire. Réessaie ou vérifie son tableau de bord.');
  }

  const newRefundedMinor = alreadyRefunded + amountMinor;
  const targetStatus = newRefundedMinor >= totalMinor ? 'refunded' : 'partially_refunded';

  refundRecord.refundId = providerResult.refundId;
  refundRecord.status = providerResult.status;
  refundRecord.providerPayload = providerResult.payload;
  refundRecord.processedAt = new Date();
  if (typeof refundRecord.save === 'function') await refundRecord.save();

  target.refundedMinor = newRefundedMinor;
  target.paymentStatus = targetStatus;
  if (typeof target.save === 'function') await target.save();

  let payment = source.payment || null;
  if (!payment && targetType === 'order') {
    payment = await resolveQuery(await SalesOrderPayment.findOne({
      companyId: company._id,
      salesOrderId: target._id,
      method: provider,
      status: { $in: ['captured', 'partially_refunded'] },
    }));
  }
  if (payment) {
    const paymentRefundedMinor = Number(payment.refundedMinor || 0) + amountMinor;
    payment.refundedMinor = paymentRefundedMinor;
    payment.refundedAt = new Date();
    payment.refundReason = reason;
    payment.lastRefundId = providerResult.refundId;
    payment.status = paymentRefundedMinor >= Number(payment.amountMinor || amountMinor)
      ? 'refunded'
      : 'partially_refunded';
    if (typeof payment.save === 'function') await payment.save();
    refundRecord.paymentId = payment._id || refundRecord.paymentId || null;
  }

  await markRefundedTransactions({
    provider,
    orderId: targetType === 'order' ? target._id : null,
    appointmentId: targetType === 'appointment' ? target._id : null,
    targetRefundedMinor: newRefundedMinor,
    targetTotalMinor: totalMinor,
  }).catch(() => 0);

  const audit = deps.logAudit || defaultLogAudit;
  await audit({ ip: '', get: () => '' }, {
    companyId: company._id,
    actorId,
    actorType: actorId ? 'user' : 'system',
    action: 'payment.refund',
    entityType: targetType === 'appointment' ? 'appointment' : 'sales_order',
    entityId: target._id,
    changedFields: ['paymentStatus', 'amountMinor', 'status', 'method'],
    reason,
  }).catch(() => false);

  return {
    refund: refundRecord,
    duplicate: false,
    target,
    payment,
    amountMinor,
    currency,
    idempotencyKey,
  };
}

const PaymentRefundService = {
  REFUND_STATUS,
  buildRefundIdempotencyKey,
  mapStripeReason,
  refundPayment,
};

module.exports = {
  PaymentRefundService,
  ...PaymentRefundService,
};
