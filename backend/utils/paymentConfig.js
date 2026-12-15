'use strict';

function envValue(name) {
  return String(process.env[name] || '').trim();
}

function paymentConfigError(status, message) {
  return Object.assign(new Error(message), { status });
}

function getConfiguredPaymentApiBaseUrl() {
  return (envValue('ONLINE_PAYMENT_API_BASE_URL') || envValue('PAYMENTS_API_BASE_URL')).replace(/\/+$/, '');
}

function getPaymentsApiBaseUrl() {
  const value = getConfiguredPaymentApiBaseUrl();
  if (!/^https:\/\//i.test(value)) {
    throw paymentConfigError(503, 'Une URL HTTPS publique est requise pour les retours de paiement.');
  }
  return value;
}

function requireHttpsUrl(value, message) {
  const url = String(value || '').trim();
  if (!/^https:\/\//i.test(url)) throw paymentConfigError(503, message);
  return url;
}

function appendQueryParam(url, key, value) {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}${encodeURIComponent(key)}=${value}`;
}

function paymentTargetParam(payment) {
  const isAppointment = payment?.type === 'appointment' && !payment?.channel;
  const key = isAppointment ? 'appointmentId' : 'orderId';
  return { key, value: encodeURIComponent(payment?._id ?? '') };
}

function getPaypalReturnUrl() {
  const explicit = envValue('PAYPAL_RETURN_URL');
  if (explicit) return requireHttpsUrl(explicit, 'L’URL de retour PayPal doit utiliser HTTPS.');
  return `${getPaymentsApiBaseUrl()}/api/payments/paypal/return`;
}

function getStripeReturnUrl() {
  const explicit = envValue('STRIPE_RETURN_URL');
  const value = explicit
    ? requireHttpsUrl(explicit, 'L’URL de retour Stripe doit utiliser HTTPS.')
    : `${getPaymentsApiBaseUrl()}/api/payments/stripe/return`;
  if (/[?&]session_id=/.test(value)) return value;
  return appendQueryParam(value, 'session_id', '{CHECKOUT_SESSION_ID}');
}

function getPaypalCancelUrl(payment) {
  const explicit = envValue('PAYPAL_CANCEL_URL');
  const value = explicit
    ? requireHttpsUrl(explicit, 'L’URL d’annulation PayPal doit utiliser HTTPS.')
    : `${getPaymentsApiBaseUrl()}/api/payments/paypal/cancel`;
  const { key, value: encodedId } = paymentTargetParam(payment);
  return appendQueryParam(value, key, encodedId);
}

function getStripeCancelUrl(payment) {
  const explicit = envValue('STRIPE_CANCEL_URL');
  const value = explicit
    ? requireHttpsUrl(explicit, 'L’URL d’annulation Stripe doit utiliser HTTPS.')
    : `${getPaymentsApiBaseUrl()}/api/payments/stripe/cancel`;
  const { key, value: encodedId } = paymentTargetParam(payment);
  return appendQueryParam(value, key, encodedId);
}

function getStripeWebhookSecret() {
  return envValue('STRIPE_WEBHOOK_SECRET') || envValue('STRIPE_CONNECT_WEBHOOK_SECRET');
}

function getPaymentSessionTtlMs() {
  const minutes = Number(envValue('PAYMENT_SESSION_TTL_MINUTES') || 24 * 60);
  if (!Number.isFinite(minutes) || minutes <= 0) return 24 * 60 * 60 * 1000;
  return Math.round(minutes * 60 * 1000);
}

module.exports = {
  getConfiguredPaymentApiBaseUrl,
  getPaymentsApiBaseUrl,
  getPaypalReturnUrl,
  getStripeReturnUrl,
  getPaypalCancelUrl,
  getStripeCancelUrl,
  getStripeWebhookSecret,
  getPaymentSessionTtlMs,
};
