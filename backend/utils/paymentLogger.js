'use strict';

const structuredLogger = require('./structuredLogger');

const state = {
  lastError: null,
  lastWebhookReceived: null,
  lastEventAtByOperation: {},
};

const ALLOWED_META_KEYS = [
  'provider', 'operation', 'orderId', 'appointmentId', 'companyId', 'merchantId',
  'customerId', 'transactionId', 'refundId', 'eventId', 'eventType', 'amount',
  'amountMinor', 'currency', 'status', 'duplicate', 'retries', 'code',
];

function cleanMeta(meta = {}) {
  const clean = {};
  for (const key of ALLOWED_META_KEYS) {
    const value = meta[key];
    if (value !== undefined && value !== null && value !== '') clean[key] = value;
  }
  return clean;
}

function write(level, operation, message, meta = {}) {
  const entry = cleanMeta({ operation, ...meta });
  state.lastEventAtByOperation[operation] = new Date().toISOString();
  const log = structuredLogger[level] || structuredLogger.info;
  log(`payments.${operation}: ${message}`, { component: 'payments', ...entry });
}

const paymentLogger = {
  info(operation, message, meta = {}) {
    write('info', operation, message, meta);
  },
  create(provider, meta = {}) {
    write('info', 'create', `payment creation (${provider})`, { provider, ...meta });
  },
  capture(provider, meta = {}) {
    write('info', 'capture', `payment capture (${provider})`, { provider, ...meta });
  },
  voidPayment(provider, meta = {}) {
    write('info', 'void', `payment void (${provider})`, { provider, ...meta });
  },
  refund(provider, meta = {}) {
    write('info', 'refund', `payment refund (${provider})`, { provider, ...meta });
  },
  webhook(provider, eventType, meta = {}) {
    const receivedAt = new Date().toISOString();
    if ((meta.phase || 'event') === 'received') {
      state.lastWebhookReceived = {
        provider,
        eventType: eventType || '',
        eventId: meta.eventId ? String(meta.eventId) : '',
        duplicate: Boolean(meta.duplicate),
        receivedAt,
      };
    }
    write('info', 'webhook', `webhook ${meta.phase || 'event'} (${provider})`, {
      provider,
      eventType,
      ...meta,
    });
  },
  error(operation, error, meta = {}) {
    const message = String(error?.message || error || 'Erreur inconnue').slice(0, 300);
    state.lastError = {
      operation: operation || 'error',
      provider: meta.provider || null,
      message,
      at: new Date().toISOString(),
    };
    write('error', operation || 'error', message, {
      ...meta,
      code: error?.code || error?.status || '',
    });
  },
  getState() {
    return {
      lastError: state.lastError ? { ...state.lastError } : null,
      lastWebhookReceived: state.lastWebhookReceived ? { ...state.lastWebhookReceived } : null,
      lastEventAtByOperation: { ...state.lastEventAtByOperation },
    };
  },
  resetState() {
    state.lastError = null;
    state.lastWebhookReceived = null;
    state.lastEventAtByOperation = {};
  },
};

module.exports = paymentLogger;
