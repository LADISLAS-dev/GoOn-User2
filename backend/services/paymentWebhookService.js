'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');
const WebhookEvent = require('../models/WebhookEvent');
const paymentLogger = require('../utils/paymentLogger');

const MEMORY_LIMIT = 2000;
const TERMINAL_STATUSES = new Set(['processed', 'ignored']);
const memoryStore = new Map();

function isDatabaseReady() {
  return mongoose.connection.readyState === 1;
}

function computeEventId(payload) {
  if (payload && typeof payload === 'object' && payload.id) return String(payload.id);
  let serialized;
  try {
    serialized = JSON.stringify(payload ?? {});
  } catch (_) {
    serialized = String(payload);
  }
  return `sha256:${crypto.createHash('sha256').update(serialized).digest('hex')}`;
}

function memoryKey(provider, eventId) {
  return `${provider}:${eventId}`;
}

function setMemory(key, record) {
  if (!memoryStore.has(key) && memoryStore.size >= MEMORY_LIMIT) {
    const oldest = memoryStore.keys().next().value;
    memoryStore.delete(oldest);
  }
  memoryStore.set(key, record);
}

function isTerminal(record) {
  return Boolean(record && TERMINAL_STATUSES.has(record.status));
}

/**
 * Run a webhook handler exactly once per provider event.
 * The event is persisted in WebhookEvent when MongoDB is connected and kept in memory otherwise
 * (unit tests / degraded mode). Failed events can be retried by the provider.
 */
async function processWebhookEvent({ provider, eventId, eventType, payload, handler }) {
  const normalizedProvider = String(provider || '').toLowerCase();
  const key = String(eventId || '').trim() || computeEventId(payload);
  let useDatabase = isDatabaseReady();

  if (useDatabase) {
    try {
      const existing = await WebhookEvent.findOne({ provider: normalizedProvider, eventId: key }).lean();
      if (isTerminal(existing)) {
        paymentLogger.webhook(normalizedProvider, eventType, { eventId: key, duplicate: true });
        return { duplicate: true, result: null };
      }
      if (!existing) {
        try {
          await WebhookEvent.create({
            provider: normalizedProvider,
            eventId: key,
            eventType: eventType || '',
            payload: payload ?? {},
            status: 'processing',
            retries: 0,
          });
        } catch (error) {
          if (error?.code !== 11000) throw error;
          const winner = await WebhookEvent.findOne({ provider: normalizedProvider, eventId: key }).lean();
          if (isTerminal(winner)) {
            paymentLogger.webhook(normalizedProvider, eventType, { eventId: key, duplicate: true });
            return { duplicate: true, result: null };
          }
          await WebhookEvent.updateOne(
            { provider: normalizedProvider, eventId: key },
            { $set: { status: 'processing', eventType: eventType || '', payload: payload ?? {} } },
          );
        }
      } else {
        await WebhookEvent.updateOne(
          { provider: normalizedProvider, eventId: key },
          { $set: { status: 'processing', eventType: eventType || '', payload: payload ?? {} } },
        );
      }
    } catch (error) {
      useDatabase = false;
      paymentLogger.error('webhook_store', error, { provider: normalizedProvider, eventId: key });
    }
  }

  const memKey = memoryKey(normalizedProvider, key);
  if (!useDatabase) {
    const stored = memoryStore.get(memKey);
    if (isTerminal(stored)) {
      paymentLogger.webhook(normalizedProvider, eventType, { eventId: key, duplicate: true });
      return { duplicate: true, result: null };
    }
    setMemory(memKey, {
      provider: normalizedProvider,
      eventId: key,
      eventType: eventType || '',
      payload: payload ?? {},
      status: 'processing',
      retries: stored?.retries || 0,
      lastError: '',
      receivedAt: stored?.receivedAt || new Date().toISOString(),
      processedAt: null,
    });
  }

  paymentLogger.webhook(normalizedProvider, eventType, { eventId: key, phase: 'received' });

  try {
    const result = await handler();
    const ignored = result === 'ignored' || result?.ignored === true;
    const status = ignored ? 'ignored' : 'processed';
    if (useDatabase) {
      await WebhookEvent.updateOne(
        { provider: normalizedProvider, eventId: key },
        { $set: { status, processedAt: new Date(), lastError: '' } },
      ).catch(() => {});
    } else {
      const stored = memoryStore.get(memKey);
      if (stored) {
        stored.status = status;
        stored.processedAt = new Date().toISOString();
        stored.lastError = '';
      }
    }
    paymentLogger.webhook(normalizedProvider, eventType, { eventId: key, phase: 'processed' });
    return { duplicate: false, result };
  } catch (error) {
    const message = String(error?.message || error || 'Erreur inconnue').slice(0, 500);
    if (useDatabase) {
      await WebhookEvent.updateOne(
        { provider: normalizedProvider, eventId: key },
        { $set: { status: 'failed', lastError: message }, $inc: { retries: 1 } },
      ).catch(() => {});
    } else {
      const stored = memoryStore.get(memKey);
      if (stored) {
        stored.status = 'failed';
        stored.lastError = message;
        stored.retries = (stored.retries || 0) + 1;
      }
    }
    paymentLogger.error('webhook', error, { provider: normalizedProvider, eventId: key, eventType });
    throw error;
  }
}

async function getWebhookQueueStats() {
  if (isDatabaseReady()) {
    try {
      const [processed, failed, pending, latest] = await Promise.all([
        WebhookEvent.countDocuments({ status: 'processed' }).maxTimeMS(1500),
        WebhookEvent.countDocuments({ status: 'failed' }).maxTimeMS(1500),
        WebhookEvent.countDocuments({ status: { $in: ['received', 'processing'] } }).maxTimeMS(1500),
        WebhookEvent.findOne({ status: 'processed' })
          .sort({ processedAt: -1 })
          .select('provider eventType eventId processedAt')
          .maxTimeMS(1500)
          .lean(),
      ]);
      return {
        processed,
        failed,
        pending,
        total: processed + failed + pending,
        lastEvent: latest
          ? {
              source: 'database',
              provider: latest.provider,
              eventType: latest.eventType || '',
              eventId: latest.eventId || '',
              processedAt: latest.processedAt,
            }
          : null,
      };
    } catch (error) {
      paymentLogger.error('webhook_store', error, { provider: 'monitoring' });
    }
  }

  let processed = 0;
  let failed = 0;
  let pending = 0;
  let latest = null;
  for (const item of memoryStore.values()) {
    if (item.status === 'processed' || item.status === 'ignored') processed += 1;
    else if (item.status === 'failed') failed += 1;
    else pending += 1;
    if (item.status === 'processed' && (!latest || String(item.processedAt) > String(latest.processedAt))) {
      latest = {
        source: 'memory',
        provider: item.provider,
        eventType: item.eventType || '',
        eventId: item.eventId || '',
        processedAt: item.processedAt,
      };
    }
  }
  return { processed, failed, pending, total: processed + failed + pending, lastEvent: latest };
}

function resetWebhookStore() {
  memoryStore.clear();
}

module.exports = {
  computeEventId,
  getWebhookQueueStats,
  processWebhookEvent,
  resetWebhookStore,
};
