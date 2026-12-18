'use strict';

const fetch = require('node-fetch');

function providerError(message, status = 502) {
  return Object.assign(new Error(message), { status });
}

function isPayPalPayoutConfigured() {
  return Boolean(String(process.env.PAYPAL_CLIENT_ID || '').trim() && String(process.env.PAYPAL_CLIENT_SECRET || '').trim());
}

function isStripePayoutConfigured() {
  return Boolean(String(process.env.STRIPE_SECRET_KEY || '').trim());
}

function getAutoPayoutProviders() {
  return {
    paypal: isPayPalPayoutConfigured(),
    stripe: isStripePayoutConfigured(),
  };
}

function getPayPalBaseUrl() {
  const explicit = String(process.env.PAYPAL_API_BASE_URL || '').trim();
  if (explicit) return explicit.replace(/\/$/, '');
  return String(process.env.PAYPAL_MODE || '').trim().toLowerCase() === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
}

async function sendPayPalPayout({ destination, amountMinor, currency, payoutId, note }) {
  if (!isPayPalPayoutConfigured()) {
    throw providerError('PayPal Payouts n’est pas configuré (PAYPAL_CLIENT_ID et PAYPAL_CLIENT_SECRET manquants).', 503);
  }
  const baseUrl = getPayPalBaseUrl();
  const authorization = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString('base64');
  let tokenResponse;
  try {
    tokenResponse = await fetch(`${baseUrl}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authorization}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
  } catch (_) {
    throw providerError('Service PayPal indisponible. Réessayez plus tard.', 502);
  }
  const tokenBody = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !tokenBody.access_token) {
    throw providerError('PayPal a refusé l’authentification du paiement.', 502);
  }

  const senderBatchId = `goon-referral-${String(payoutId)}-${Date.now()}`;
  let payoutResponse;
  try {
    payoutResponse = await fetch(`${baseUrl}/v1/payments/payouts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenBody.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender_batch_header: {
          sender_batch_id: senderBatchId,
          email_subject: 'Votre paiement de parrainage GoOn',
          email_message: 'Votre récompense de parrainage GoOn a été envoyée.',
        },
        items: [{
          recipient_type: 'EMAIL',
          amount: { value: (Number(amountMinor) / 100).toFixed(2), currency: String(currency || 'USD').toUpperCase() },
          note: String(note || 'Récompense de parrainage GoOn').slice(0, 120),
          receiver: destination,
          sender_item_id: String(payoutId),
        }],
      }),
    });
  } catch (_) {
    throw providerError('Service PayPal indisponible pendant l’envoi du paiement.', 502);
  }
  const payoutBody = await payoutResponse.json().catch(() => ({}));
  if (!payoutResponse.ok) {
    const detail = payoutBody?.name || payoutBody?.message || payoutBody?.details?.[0]?.issue || '';
    throw providerError(`PayPal a refusé le paiement${detail ? ` : ${detail}` : '.'}`, 502);
  }
  return {
    provider: 'paypal',
    providerPayoutId: String(payoutBody?.batch_header?.payout_batch_id || senderBatchId),
    providerStatus: String(payoutBody?.batch_header?.batch_status || 'PENDING'),
  };
}

async function sendStripePayout({ destination, amountMinor, currency, payoutId, note }) {
  if (!isStripePayoutConfigured()) {
    throw providerError('Stripe n’est pas configuré (STRIPE_SECRET_KEY manquant).', 503);
  }
  if (!/^acct_[A-Za-z0-9]+$/.test(String(destination || '').trim())) {
    throw providerError('Pour Stripe, la destination doit être un compte connecté Stripe (acct_...).', 422);
  }
  try {
    const Stripe = require('stripe');
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const transfer = await stripe.transfers.create({
      amount: Number(amountMinor),
      currency: String(currency || 'USD').toLowerCase(),
      destination: String(destination).trim(),
      description: String(note || `Paiement de parrainage GoOn ${payoutId}`).slice(0, 200),
      metadata: { type: 'referral_payout', payoutId: String(payoutId) },
    }, { idempotencyKey: `referral-payout-${String(payoutId)}` });
    return { provider: 'stripe', providerPayoutId: String(transfer.id), providerStatus: 'PAID' };
  } catch (error) {
    if (error?.status && error.status < 500 && error?.message) {
      throw providerError(`Stripe a refusé le paiement : ${error.message}`, 422);
    }
    throw providerError('Stripe n’a pas pu envoyer le paiement. Réessayez plus tard.', 502);
  }
}

async function executeReferralPayout({ method, destination, amountMinor, currency = 'USD', payoutId, note = '' }) {
  if (method === 'paypal') return sendPayPalPayout({ destination, amountMinor, currency, payoutId, note });
  if (method === 'stripe') return sendStripePayout({ destination, amountMinor, currency, payoutId, note });
  throw providerError('Ce moyen de paiement n’est pas disponible en paiement automatique.', 422);
}

module.exports = {
  executeReferralPayout,
  getAutoPayoutProviders,
  isPayPalPayoutConfigured,
  isStripePayoutConfigured,
};
