'use strict';

const mongoose = require('mongoose');
const PaymentTransaction = require('../models/PaymentTransaction');
const paymentLogger = require('../utils/paymentLogger');

const memoryTransactions = new Map();

function isDatabaseReady() {
  return mongoose.connection.readyState === 1;
}

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function normalizeTransactionInput(input = {}) {
  const provider = String(input.provider || '').toLowerCase();
  if (!['stripe', 'paypal'].includes(provider)) throw fail(400, 'Fournisseur de paiement invalide.');
  const idempotencyKey = String(input.idempotencyKey || '').trim().slice(0, 200);
  if (!idempotencyKey) throw fail(400, 'Clé d’idempotence manquante.');
  const amount = Number(input.amount ?? input.amountMinor);
  if (!Number.isSafeInteger(amount) || amount < 1) throw fail(400, 'Le montant de la transaction est invalide.');
  const currency = String(input.currency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw fail(400, 'La devise de la transaction est invalide.');
  const status = String(input.status || 'pending');
  if (!['pending', 'authorized', 'captured', 'voided', 'failed', 'partially_refunded', 'refunded'].includes(status)) {
    throw fail(400, 'Le statut de la transaction est invalide.');
  }
  return {
    provider,
    idempotencyKey,
    externalId: String(input.externalId || '').trim().slice(0, 200),
    amount,
    currency,
    orderId: input.orderId || null,
    appointmentId: input.appointmentId || null,
    merchantId: input.merchantId || null,
    customerId: input.customerId || null,
    status,
  };
}

function assertIdempotentMatch(existing, normalized) {
  if (!existing) return;
  const sameProvider = existing.provider === normalized.provider;
  const sameAmount = Number(existing.amount) === normalized.amount;
  const sameCurrency = String(existing.currency || '').toUpperCase() === normalized.currency;
  const sameTarget = String(existing.orderId || '') === String(normalized.orderId || '')
    && String(existing.appointmentId || '') === String(normalized.appointmentId || '');
  if (!sameProvider || !sameAmount || !sameCurrency || !sameTarget) {
    throw fail(409, 'Cette clé d’idempotence est déjà utilisée pour un autre paiement.');
  }
}

/**
 * Record a payment transaction once per idempotency key.
 * Never creates a second identical transaction: duplicate keys return the existing record.
 */
async function recordPaymentTransaction(input = {}) {
  let normalized;
  try {
    normalized = normalizeTransactionInput(input);
  } catch (error) {
    paymentLogger.error('transaction', error, { provider: input?.provider });
    return { transaction: null, duplicate: false, skipped: true };
  }

  if (isDatabaseReady()) {
    try {
      const existing = await PaymentTransaction.findOne({ idempotencyKey: normalized.idempotencyKey }).lean();
      if (existing) {
        assertIdempotentMatch(existing, normalized);
        return { transaction: existing, duplicate: true };
      }
      try {
        const created = await PaymentTransaction.create(normalized);
        return { transaction: typeof created?.toObject === 'function' ? created.toObject() : created, duplicate: false };
      } catch (error) {
        if (error?.code === 11000) {
          const winner = await PaymentTransaction.findOne({ idempotencyKey: normalized.idempotencyKey }).lean();
          if (winner) {
            assertIdempotentMatch(winner, normalized);
            return { transaction: winner, duplicate: true };
          }
        }
        throw error;
      }
    } catch (error) {
      paymentLogger.error('transaction', error, { provider: normalized.provider });
      if (error?.status === 409) throw error;
      return { transaction: null, duplicate: false, skipped: true };
    }
  }

  const existing = memoryTransactions.get(normalized.idempotencyKey);
  if (existing) {
    assertIdempotentMatch(existing, normalized);
    return { transaction: existing, duplicate: true };
  }
  const now = new Date().toISOString();
  const record = { ...normalized, _id: `mem_tx_${memoryTransactions.size + 1}`, createdAt: now, updatedAt: now };
  memoryTransactions.set(normalized.idempotencyKey, record);
  return { transaction: record, duplicate: false };
}

function targetFilter(provider, { orderId, appointmentId } = {}) {
  const filter = { provider };
  if (orderId) filter.orderId = orderId;
  else if (appointmentId) filter.appointmentId = appointmentId;
  else return null;
  return filter;
}

async function updatePaymentTransactionsStatus({ provider, orderId = null, appointmentId = null, fromStatuses, status }) {
  const filter = targetFilter(String(provider || '').toLowerCase(), { orderId, appointmentId });
  if (!filter || !Array.isArray(fromStatuses) || !fromStatuses.length) return 0;
  filter.status = { $in: fromStatuses };
  if (isDatabaseReady()) {
    try {
      const result = await PaymentTransaction.updateMany(filter, { $set: { status } });
      return Number(result?.modifiedCount ?? result?.nModified ?? 0);
    } catch (error) {
      paymentLogger.error('transaction', error, { provider: filter.provider });
      return 0;
    }
  }
  let updated = 0;
  for (const record of memoryTransactions.values()) {
    if (record.provider !== filter.provider) continue;
    if (orderId && String(record.orderId || '') !== String(orderId)) continue;
    if (!orderId && appointmentId && String(record.appointmentId || '') !== String(appointmentId)) continue;
    if (!fromStatuses.includes(record.status)) continue;
    record.status = status;
    record.updatedAt = new Date().toISOString();
    updated += 1;
  }
  return updated;
}

async function recordCaptureTransaction({
  provider, companyId, orderId = null, appointmentId = null, customerId = null,
  transactionId, amountMinor, currency,
}) {
  if (!transactionId) return null;
  const normalizedProvider = String(provider || '').toLowerCase();
  const result = await recordPaymentTransaction({
    idempotencyKey: `capture:${normalizedProvider}:${transactionId}`.slice(0, 200),
    provider: normalizedProvider,
    externalId: transactionId,
    amount: amountMinor,
    currency,
    orderId,
    appointmentId,
    merchantId: companyId,
    customerId,
    status: 'captured',
  });
  await updatePaymentTransactionsStatus({
    provider: normalizedProvider,
    orderId,
    appointmentId,
    fromStatuses: ['pending', 'authorized'],
    status: 'captured',
  });
  return result;
}

async function markRefundedTransactions({ provider, orderId = null, appointmentId = null, targetRefundedMinor, targetTotalMinor }) {
  const status = Number(targetRefundedMinor) >= Number(targetTotalMinor) ? 'refunded' : 'partially_refunded';
  return updatePaymentTransactionsStatus({
    provider,
    orderId,
    appointmentId,
    fromStatuses: ['captured', 'partially_refunded', 'refunded'],
    status,
  });
}

function resetInMemoryPaymentTransactions() {
  memoryTransactions.clear();
}

module.exports = {
  recordPaymentTransaction,
  recordCaptureTransaction,
  updatePaymentTransactionsStatus,
  markRefundedTransactions,
  resetInMemoryPaymentTransactions,
};
