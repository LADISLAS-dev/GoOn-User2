const express = require('express');
const mongoose = require('mongoose');
const Company = require('../models/company');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const { logAuditEvent } = require('../services/auditLogService');
const { publishIntegrationEventSafe } = require('../services/integrationEventService');
const {
  disconnectStripeOAuthAccount,
  getPaypalBaseUrl,
  paypalAccessToken,
} = require('../services/paymentAccountService');
const {
  getStripeAccountIdForOrder,
  recordCapturedAppointment,
  recordCapturedPayment,
  verifyStripeCheckoutSession,
  voidOnlinePayment,
} = require('../services/onlinePaymentService');
const { processWebhookEvent } = require('../services/paymentWebhookService');
const { getStripeWebhookSecret } = require('../utils/paymentConfig');
const paymentLogger = require('../utils/paymentLogger');

const router = express.Router();

function webhookFailure(status, message) {
  return Object.assign(new Error(message), { status, webhookMessage: message });
}

async function auditWebhookEvent(req, event) {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    return await logAuditEvent(req, event);
  } catch (_) {
    return false;
  }
}

async function reconcileStripeEvent(req, event) {
  const resource = event.data?.object;
  if (event.type === 'account.application.deauthorized') {
    if (!event.account) return 'ignored';
    try {
      const company = await Company.findOne({ 'paymentAccounts.stripe.accountId': String(event.account) });
      if (company) {
        await disconnectStripeOAuthAccount(company, event.account, event.livemode ? 'live' : 'test');
      }
      return 'processed';
    } catch (error) {
      console.error('Stripe OAuth deauthorization handler failed:', error?.message || error);
      throw Object.assign(new Error('Impossible de déconnecter le compte Stripe.'), { status: 500 });
    }
  }
  if (!resource?.id || !event.account) {
    return 'ignored';
  }

  if (event.type === 'checkout.session.completed' && resource.object === 'checkout.session') {
    const sessionOrder = await SalesOrder.findOne({
      stripeCheckoutSessionId: resource.id,
      channel: 'restaurant_app',
    });
    if (!sessionOrder) return 'ignored';
    const sessionCompany = await Company.findById(sessionOrder.companyId).select('paymentAccounts');
    if (!sessionCompany || getStripeAccountIdForOrder(sessionOrder, sessionCompany) !== String(event.account)) {
      throw webhookFailure(400, 'Compte Stripe non correspondant.');
    }
    const paymentIntentId = await verifyStripeCheckoutSession(sessionOrder, sessionCompany, resource.id);
    if (sessionOrder.status === 'cancelled') {
      await voidOnlinePayment({
        ...sessionOrder.toObject(),
        paymentStatus: 'authorized',
        stripePaymentIntentId: paymentIntentId,
      }, sessionCompany);
      sessionOrder.stripePaymentIntentId = paymentIntentId;
      sessionOrder.paymentStatus = 'voided';
      await sessionOrder.save();
      return 'processed';
    }
    if (sessionOrder.paymentStatus === 'unpaid') {
      sessionOrder.stripePaymentIntentId = paymentIntentId;
      sessionOrder.paymentStatus = 'authorized';
      await sessionOrder.save();
      await auditWebhookEvent(req, {
        companyId: sessionOrder.companyId,
        actorId: null,
        actorType: 'system',
        action: 'sales_order.payment',
        entityType: 'sales_order',
        entityId: sessionOrder._id,
        changedFields: ['paymentStatus'],
      });
    }
    return 'processed';
  }

  const intent = resource;
  if (!intent.object?.includes('payment_intent')) return 'ignored';
  const order = await SalesOrder.findOne({ stripePaymentIntentId: intent.id });
  if (!order) {
    const appointment = await Appointment.findOne({ stripePaymentIntentId: intent.id, paymentMethod: 'stripe' });
    if (!appointment) return 'ignored';
    const company = await Company.findById(appointment.companyId).select('paymentAccounts');
    if (!company || getStripeAccountIdForOrder(appointment, company) !== String(event.account)) {
      throw webhookFailure(400, 'Compte Stripe non correspondant.');
    }
    if (event.type === 'payment_intent.succeeded' && intent.status === 'succeeded') {
      await recordCapturedAppointment({
        appointmentId: appointment._id, companyId: appointment.companyId, provider: 'stripe', transactionId: intent.id,
        amountMinor: intent.amount_received, currency: intent.currency,
      });
      return 'processed';
    }
    if (String(intent.currency || '').toUpperCase() !== String(appointment.currency || '').toUpperCase() || intent.amount !== appointment.totalMinor) {
      throw webhookFailure(400, 'Montant Stripe non correspondant.');
    }
    if (event.type === 'payment_intent.amount_capturable_updated' && intent.status === 'requires_capture') {
      if (appointment.paymentStatus === 'unpaid') {
        appointment.paymentStatus = 'authorized';
        await appointment.save();
        await auditWebhookEvent(req, {
          companyId: appointment.companyId,
          actorId: null,
          actorType: 'system',
          action: 'appointment.payment',
          entityType: 'appointment',
          entityId: appointment._id,
          changedFields: ['paymentStatus'],
        });
      }
      return 'processed';
    }
    if (event.type === 'payment_intent.canceled' && appointment.paymentStatus !== 'paid') {
      appointment.paymentStatus = 'voided';
      await appointment.save();
      return 'processed';
    }
    if (event.type === 'payment_intent.payment_failed') {
      appointment.paymentStatus = 'failed';
      await appointment.save();
      return 'processed';
    }
    return 'ignored';
  }
  const company = await Company.findById(order.companyId).select('paymentAccounts');
  if (!company || getStripeAccountIdForOrder(order, company) !== String(event.account)) {
    throw webhookFailure(400, 'Compte Stripe non correspondant.');
  }
  if (String(intent.currency || '').toUpperCase() !== order.currency || intent.amount !== order.totalMinor) {
    throw webhookFailure(400, 'Montant Stripe non correspondant.');
  }

  if (event.type === 'payment_intent.amount_capturable_updated'
    && intent.status === 'requires_capture'
    && order.status === 'cancelled') {
    await voidOnlinePayment({ ...order.toObject(), paymentStatus: 'authorized' }, company);
    order.paymentStatus = 'voided';
    await order.save();
  } else if (event.type === 'payment_intent.amount_capturable_updated' && intent.status === 'requires_capture') {
    if (order.paymentStatus === 'unpaid') {
      order.paymentStatus = 'authorized';
      await order.save();
      await auditWebhookEvent(req, {
        companyId: order.companyId,
        actorId: null,
        actorType: 'system',
        action: 'sales_order.payment',
        entityType: 'sales_order',
        entityId: order._id,
        changedFields: ['paymentStatus'],
      });
    }
  } else if (event.type === 'payment_intent.succeeded' && intent.status === 'succeeded') {
    await recordCapturedPayment({
      orderId: order._id,
      companyId: order.companyId,
      provider: 'stripe',
      transactionId: intent.id,
      amountMinor: intent.amount_received || intent.amount,
      currency: intent.currency,
    });
  } else if (event.type === 'payment_intent.canceled' && order.paymentStatus !== 'paid') {
    order.paymentStatus = 'voided';
    await order.save();
  } else if (event.type === 'payment_intent.payment_failed') {
    order.paymentStatus = 'failed';
    await order.save();
    void publishIntegrationEventSafe({
      companyId: order.companyId,
      eventType: 'payment.failed',
      idempotencyKey: `payment.failed:${intent.id}:${event.id || intent.status}`,
      source: 'stripe',
      data: {
        order_id: String(order._id), order_number: order.orderNumber,
        payment_intent_id: String(intent.id), amount_minor: Number(intent.amount || 0),
        currency: String(intent.currency || order.currency || '').toUpperCase(),
        failure_message: String(intent.last_payment_error?.message || '').slice(0, 300),
      },
    });
  }
  return 'processed';
}

async function stripeWebhookHandler(req, res) {
  const webhookSecret = getStripeWebhookSecret();
  if (!process.env.STRIPE_SECRET_KEY || !webhookSecret) {
    paymentLogger.error('webhook', new Error('Stripe webhook not configured'), { provider: 'stripe' });
    return res.status(503).json({ error: 'Le webhook Stripe Connect n’est pas configuré.' });
  }
  let event;
  try {
    const Stripe = require('stripe');
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    event = stripe.webhooks.constructEvent(
      req.body,
      req.get('stripe-signature'),
      webhookSecret
    );
  } catch (_) {
    paymentLogger.error('webhook', new Error('Invalid Stripe signature'), { provider: 'stripe' });
    return res.status(400).json({ error: 'Signature Stripe invalide.' });
  }

  try {
    await processWebhookEvent({
      provider: 'stripe',
      eventId: event.id || null,
      eventType: event.type,
      payload: event,
      handler: () => reconcileStripeEvent(req, event),
    });
    return res.json({ received: true });
  } catch (error) {
    const status = Number(error?.status) || 500;
    return res.status(status).json({
      error: status >= 500
        ? 'Impossible de rapprocher l’événement Stripe.'
        : (error?.webhookMessage || error?.message || 'Requête Stripe invalide.'),
    });
  }
}

async function verifyPaypalWebhook(req) {
  if (!process.env.PAYPAL_WEBHOOK_ID) return false;
  const accessToken = await paypalAccessToken();
  const response = await fetch(`${getPaypalBaseUrl()}/v1/notifications/verify-webhook-signature`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(process.env.PAYPAL_PARTNER_ATTRIBUTION_ID
        ? { 'PayPal-Partner-Attribution-Id': process.env.PAYPAL_PARTNER_ATTRIBUTION_ID }
        : {}),
    },
    body: JSON.stringify({
      auth_algo: req.get('paypal-auth-algo'),
      cert_url: req.get('paypal-cert-url'),
      transmission_id: req.get('paypal-transmission-id'),
      transmission_sig: req.get('paypal-transmission-sig'),
      transmission_time: req.get('paypal-transmission-time'),
      webhook_id: process.env.PAYPAL_WEBHOOK_ID,
      webhook_event: req.body,
    }),
  });
  const result = await response.json();
  return response.ok && result.verification_status === 'SUCCESS';
}

async function reconcilePaypalEvent(req, event) {
  const resource = event.resource || {};
  const related = resource.supplementary_data?.related_ids || {};
  const paypalOrderId = related.order_id || resource.id;
  if (!paypalOrderId) return 'ignored';
  const order = await SalesOrder.findOne({ paypalOrderId, paymentMethod: 'paypal' });
  if (!order) {
    if (event.event_type !== 'PAYMENT.CAPTURE.COMPLETED' || resource.status !== 'COMPLETED' || !related.order_id) {
      return 'ignored';
    }
    const appointment = await Appointment.findOne({ paypalOrderId: related.order_id, paymentMethod: 'paypal' });
    if (!appointment) return 'ignored';
    const company = await Company.findById(appointment.companyId).select('paymentAccounts');
    if (!company?.paymentAccounts?.paypal?.merchantId) throw webhookFailure(400, 'Compte PayPal non connecté.');
    await recordCapturedAppointment({
      appointmentId: appointment._id, companyId: appointment.companyId, provider: 'paypal', transactionId: resource.id,
      amountMinor: Math.round(Number(resource.amount?.value || 0) * 100), currency: resource.amount?.currency_code,
    });
    return 'processed';
  }
  const company = await Company.findById(order.companyId).select('paymentAccounts');
  if (!company?.paymentAccounts?.paypal?.merchantId) throw webhookFailure(400, 'Compte PayPal non connecté.');

  if (event.event_type === 'PAYMENT.AUTHORIZATION.CREATED') {
    if (resource.status !== 'CREATED'
      || resource.amount?.currency_code !== order.currency
      || Math.round(Number(resource.amount?.value || 0) * 100) !== order.totalMinor) {
      throw webhookFailure(400, 'Autorisation PayPal non correspondante.');
    }
    if (order.paymentStatus === 'unpaid' || order.paymentStatus === 'authorized') {
      if (order.status === 'cancelled') {
        await voidOnlinePayment({
          ...order.toObject(),
          paymentStatus: 'authorized',
          paypalAuthorizationId: resource.id,
        }, company);
        order.paymentStatus = 'voided';
        order.paypalAuthorizationId = resource.id;
        await order.save();
        return 'processed';
      }
      order.paypalAuthorizationId = resource.id;
      order.paymentStatus = 'authorized';
      await order.save();
      await auditWebhookEvent(req, {
        companyId: order.companyId,
        actorId: null,
        actorType: 'system',
        action: 'sales_order.payment',
        entityType: 'sales_order',
        entityId: order._id,
        changedFields: ['paymentStatus'],
      });
    }
  } else if (event.event_type === 'PAYMENT.CAPTURE.COMPLETED') {
    if (resource.status !== 'COMPLETED'
      || resource.amount?.currency_code !== order.currency
      || Math.round(Number(resource.amount?.value || 0) * 100) !== order.totalMinor) {
      throw webhookFailure(400, 'Capture PayPal non correspondante.');
    }
    await recordCapturedPayment({
      orderId: order._id,
      companyId: order.companyId,
      provider: 'paypal',
      transactionId: resource.id,
      amountMinor: Math.round(Number(resource.amount.value) * 100),
      currency: resource.amount.currency_code,
    });
  } else if (event.event_type === 'PAYMENT.AUTHORIZATION.VOIDED' && order.paymentStatus !== 'paid') {
    order.paymentStatus = 'voided';
    await order.save();
  }
  return 'processed';
}

async function paypalWebhookHandler(req, res) {
  const event = req.body || {};
  try {
    if (!await verifyPaypalWebhook(req)) {
      paymentLogger.error('webhook', new Error('Invalid PayPal signature'), { provider: 'paypal' });
      return res.status(400).json({ error: 'Signature PayPal invalide.' });
    }
    await processWebhookEvent({
      provider: 'paypal',
      eventId: event.id || null,
      eventType: event.event_type,
      payload: event,
      handler: () => reconcilePaypalEvent(req, event),
    });
    return res.json({ received: true });
  } catch (error) {
    const status = Number(error?.status) || 500;
    return res.status(status).json({
      error: status >= 500
        ? 'Impossible de rapprocher l’événement PayPal.'
        : (error?.webhookMessage || error?.message || 'Requête PayPal invalide.'),
    });
  }
}

router.post('/paypal', paypalWebhookHandler);

module.exports = { router, stripeWebhookHandler, paypalWebhookHandler };
