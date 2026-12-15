'use strict';

const mongoose = require('mongoose');
const { getStripeMode } = require('../services/paymentAccountService');
const { getWebhookQueueStats } = require('../services/paymentWebhookService');
const { getConfiguredPaymentApiBaseUrl, getStripeWebhookSecret } = require('../utils/paymentConfig');
const paymentLogger = require('../utils/paymentLogger');

function envConfigured(...names) {
  return names.every((name) => Boolean(String(process.env[name] || '').trim()));
}

async function paymentsHealthHandler(req, res) {
  let queue = { processed: 0, failed: 0, pending: 0, total: 0, lastEvent: null };
  try {
    queue = await getWebhookQueueStats();
  } catch (_) {
    // Monitoring must always answer even if MongoDB is unreachable.
  }
  let stripeMode = null;
  try {
    stripeMode = getStripeMode();
  } catch (_) {
    stripeMode = null;
  }
  const mongoConnected = mongoose.connection.readyState === 1;
  const state = paymentLogger.getState();
  return res.status(200).json({
    status: mongoConnected ? 'ok' : 'degraded',
    paypal: {
      configured: envConfigured('PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_PARTNER_ID'),
      mode: String(process.env.PAYPAL_MODE || '').toLowerCase() === 'live' ? 'live' : 'sandbox',
      partnerConfigured: envConfigured('PAYPAL_PARTNER_ID'),
      webhookConfigured: envConfigured('PAYPAL_WEBHOOK_ID'),
    },
    stripe: {
      configured: envConfigured('STRIPE_SECRET_KEY'),
      mode: stripeMode || 'unconfigured',
      webhookConfigured: Boolean(getStripeWebhookSecret()),
      apiBaseConfigured: Boolean(getConfiguredPaymentApiBaseUrl()),
    },
    mongodb: {
      connected: mongoConnected,
      status: mongoConnected ? 'connected' : 'disconnected',
    },
    webhookQueue: {
      processed: queue.processed || 0,
      failed: queue.failed || 0,
      pending: queue.pending || 0,
      total: queue.total || 0,
    },
    lastWebhookReceived: state.lastWebhookReceived || queue.lastEvent || null,
    lastError: state.lastError || null,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
}

module.exports = { paymentsHealthHandler };
