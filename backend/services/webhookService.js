'use strict';

const crypto = require('crypto');
const WebhookEndpoint = require('../models/WebhookEndpoint');
const WebhookDelivery = require('../models/WebhookDelivery');
const IntegrationEvent = require('../models/IntegrationEvent');
const IntegrationApplication = require('../models/IntegrationApplication');
const { decrypt, encrypt, generateWebhookSecret, webhookSignature } = require('./integrationCrypto');
const { EVENT_TYPES, normalizeEvents } = require('./integrationRegistry');
const { logIntegration } = require('./integrationLogService');
const logger = require('../utils/structuredLogger');
const metrics = require('../utils/metrics');

const MAX_ATTEMPTS = 6;
const MAX_RESPONSE_BODY = 1000;

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function retryDelayMs(attempts) {
  return Math.min(60 * 60 * 1000, 15 * 1000 * (2 ** Math.max(0, Number(attempts || 1) - 1)));
}

function isRetryableStatus(status) {
  const code = Number(status);
  return code === 408 || code === 425 || code === 429 || code >= 500;
}

function validateWebhookUrl(rawUrl) {
  const value = String(rawUrl || '').trim();
  let parsed;
  try {
    parsed = new URL(value);
  } catch (_) {
    throw invalid('URL de webhook invalide.');
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) throw invalid('Le webhook doit utiliser HTTPS.');
  if (parsed.protocol === 'http:' && process.env.WEBHOOK_ALLOW_INSECURE !== 'true') {
    throw invalid('HTTPS est requis pour les webhooks.');
  }
  if (parsed.username || parsed.password) throw invalid('Les identifiants dans l’URL sont interdits.');
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) {
    if (process.env.WEBHOOK_ALLOW_INSECURE !== 'true') throw invalid('Les adresses locales sont interdites.');
  }
  if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) && process.env.WEBHOOK_ALLOW_INSECURE !== 'true') {
    throw invalid('Les adresses privées sont interdites.');
  }
  return parsed.toString();
}

async function readLimitedBody(response, max = MAX_RESPONSE_BODY) {
  if (response?.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let output = '';
    try {
      while (output.length < max) {
        const { done, value } = await reader.read();
        if (done) break;
        output += decoder.decode(value, { stream: true });
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return output.slice(0, max);
  }
  if (typeof response?.text === 'function') {
    return String(await response.text() || '').slice(0, max);
  }
  return '';
}

function payloadFor(event) {
  return {
    id: String(event.eventId),
    type: event.eventType,
    api_version: 'v1',
    created_at: new Date(event.createdAt || Date.now()).toISOString(),
    data: event.data || {},
  };
}

async function deliverPayload({
  endpoint,
  payload,
  deliveryId,
  fetchImpl = fetch,
  now = () => new Date(),
  timeoutMs = 10000,
}) {
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(now().getTime() / 1000);
  const secret = decrypt(endpoint.secretCiphertext);
  const signature = webhookSignature(secret, timestamp, body);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  const startedAt = Date.now();
  try {
    const response = await fetchImpl(endpoint.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'GoOn-Webhooks/1.0',
        'X-GoOn-Signature': signature,
        'X-GoOn-Event': payload.type,
        'X-GoOn-Delivery': String(deliveryId || payload.id),
      },
      body,
      redirect: 'manual',
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        status: Number(response.status),
        body: `Redirects are not followed (HTTP ${response.status}).`,
        signature,
        durationMs: Date.now() - startedAt,
      };
    }
    const responseText = await readLimitedBody(response, MAX_RESPONSE_BODY).catch(() => '');
    return {
      ok: response.ok,
      status: Number(response.status),
      body: String(responseText || '').slice(0, MAX_RESPONSE_BODY),
      signature,
      durationMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

function createWebhookService({
  endpoints = WebhookEndpoint,
  deliveries = WebhookDelivery,
  events = IntegrationEvent,
  applications = IntegrationApplication,
  fetchImpl = fetch,
  now = () => new Date(),
  createId = () => crypto.randomUUID(),
} = {}) {
  async function createEndpoint({ applicationId, url, description = '', eventTypes = [], actorId = null } = {}) {
    const application = await applications.findById(applicationId).lean();
    if (!application || application.status !== 'active') throw invalid('Application active introuvable.', 404);
    const normalizedUrl = validateWebhookUrl(url);
    const selected = normalizeEvents(eventTypes);
    if (!selected.length) throw invalid('Choisissez au moins un événement.');
    const secret = generateWebhookSecret();
    const record = await endpoints.create({
      applicationId,
      companyId: application.companyId,
      url: normalizedUrl,
      description: String(description || '').slice(0, 200),
      events: selected,
      status: 'active',
      secretCiphertext: encrypt(secret),
      secretLast4: secret.slice(-4),
      createdBy: actorId,
    });
    await logIntegration('webhook.created', {
      companyId: application.companyId,
      applicationId,
      actorId,
      message: `Webhook ${normalizedUrl} créé.`,
      metadata: { endpointId: String(record._id), events: selected },
    });
    const endpoint = record.toObject ? record.toObject() : { ...record };
    delete endpoint.secretCiphertext;
    return { endpoint, secret };
  }

  async function listEndpoints({ applicationId, companyId, status, limit = 100 } = {}) {
    const filter = {};
    if (applicationId) filter.applicationId = applicationId;
    if (companyId) filter.companyId = companyId;
    if (['active', 'paused', 'disabled'].includes(status)) filter.status = status;
    return endpoints.find(filter).sort({ createdAt: -1 }).limit(Math.max(1, Math.min(500, Number(limit) || 100))).lean();
  }

  async function updateEndpoint({ endpointId, input = {}, actorId = null } = {}) {
    const existing = await endpoints.findById(endpointId).lean();
    if (!existing) throw invalid('Webhook introuvable.', 404);
    const fields = {};
    if (input.url !== undefined) fields.url = validateWebhookUrl(input.url);
    if (input.description !== undefined) fields.description = String(input.description || '').slice(0, 200);
    if (input.eventTypes !== undefined || input.events !== undefined) {
      const selected = normalizeEvents(input.eventTypes || input.events);
      if (!selected.length) throw invalid('Choisissez au moins un événement.');
      fields.events = selected;
    }
    if (input.status !== undefined) {
      if (!['active', 'paused', 'disabled'].includes(input.status)) throw invalid('Statut de webhook invalide.');
      fields.status = input.status;
    }
    const updated = await endpoints.findByIdAndUpdate(endpointId, { $set: fields }, { new: true, runValidators: true }).lean();
    await logIntegration('webhook.updated', {
      companyId: updated.companyId,
      applicationId: updated.applicationId,
      actorId,
      message: 'Webhook modifié.',
      metadata: { endpointId },
    });
    return updated;
  }

  async function rotateEndpointSecret({ endpointId, actorId = null } = {}) {
    const existing = await endpoints.findById(endpointId).lean();
    if (!existing) throw invalid('Webhook introuvable.', 404);
    const secret = generateWebhookSecret();
    const updated = await endpoints.findByIdAndUpdate(
      endpointId,
      { $set: { secretCiphertext: encrypt(secret), secretLast4: secret.slice(-4) } },
      { new: true },
    ).lean();
    await logIntegration('webhook.secret_rotated', {
      level: 'warn',
      companyId: updated.companyId,
      applicationId: updated.applicationId,
      actorId,
      message: 'Secret de webhook renouvelé.',
      metadata: { endpointId },
    });
    return { endpoint: updated, secret };
  }

  async function publishEvent({ companyId, eventType, data = {}, idempotencyKey = '', source = 'goon' } = {}) {
    const type = String(eventType || '').trim().toLowerCase();
    if (!EVENT_TYPES.includes(type)) throw invalid('Type d’événement inconnu.');
    const key = String(idempotencyKey || '').slice(0, 180);
    let event = null;
    if (key) event = await events.findOne({ companyId, idempotencyKey: key }).lean();
    if (!event) {
      try {
        event = await events.create({
          eventId: createId(),
          eventType: type,
          companyId,
          data,
          idempotencyKey: key || null,
          source,
        });
      } catch (error) {
        if (error?.code !== 11000 || !key) throw error;
        event = await events.findOne({ companyId, idempotencyKey: key }).lean();
      }
    }
    if (!event) throw invalid('Impossible de créer l’événement.', 500);
    const subscriptions = await endpoints.find({
      companyId,
      status: 'active',
      events: type,
      $or: [{ applicationId: { $exists: true } }],
    }).lean();
    const payload = payloadFor(event.toObject ? event.toObject() : event);
    let created = 0;
    for (const endpoint of subscriptions) {
      const row = {
        endpointId: endpoint._id,
        applicationId: endpoint.applicationId,
        companyId,
        eventId: event._id,
        eventType: type,
        payload,
        status: 'pending',
        attempts: 0,
        maxAttempts: MAX_ATTEMPTS,
        availableAt: now(),
        replayedFrom: null,
      };
      if (typeof deliveries.updateOne === 'function') {
        // Idempotent: concurrent publishers must not create duplicate deliveries.
        const result = await deliveries.updateOne(
          { eventId: event._id, endpointId: endpoint._id, replayedFrom: null },
          { $setOnInsert: row },
          { upsert: true },
        );
        if (result?.upsertedCount) created += 1;
      } else {
        const delivery = await deliveries.create(row);
        created += 1;
        void delivery;
      }
    }
    if (created > 0) await events.updateOne({ _id: event._id }, { $inc: { endpointCount: created } });
    return { event: event.toObject ? event.toObject() : event, deliveries: created };
  }

  async function processDelivery(deliveryId, { fetchImpl: customFetch = fetchImpl } = {}) {
    const leaseToken = createId();
    const current = now();
    const leaseQuery = deliveries.findOneAndUpdate(
      {
        _id: deliveryId,
        $or: [
          { status: { $in: ['pending', 'retry'] }, availableAt: { $lte: current } },
          { status: 'delivering', leaseUntil: { $lte: current } },
        ],
      },
      { $set: { status: 'delivering', leaseToken, leaseUntil: new Date(current.getTime() + 60000) }, $inc: { attempts: 1 } },
      { new: true },
    );
    const delivery = leaseQuery && typeof leaseQuery.lean === 'function' ? await leaseQuery.lean() : await leaseQuery;
    if (!delivery) return null;
    const endpoint = await endpoints.findById(delivery.endpointId).select('+secretCiphertext').lean();
    if (!endpoint || endpoint.status !== 'active') {
      await deliveries.updateOne(
        { _id: delivery._id, status: 'delivering', leaseToken },
        { $set: { status: 'dead', lastError: 'Endpoint absent ou inactif.' }, $unset: { leaseToken: '', leaseUntil: '' } },
      );
      return 'dead';
    }
    let result;
    try {
      result = await deliverPayload({ endpoint, payload: delivery.payload, deliveryId: delivery._id, fetchImpl: customFetch, now });
    } catch (error) {
      result = { ok: false, status: 0, body: '', error: error?.name === 'AbortError' ? 'Délai dépassé.' : String(error?.message || 'Erreur réseau'), durationMs: 0 };
    }
    const retryable = result.status === 0 || isRetryableStatus(result.status);
    const exhausted = Number(delivery.attempts) >= Number(delivery.maxAttempts || MAX_ATTEMPTS);
    const status = result.ok ? 'delivered' : (!retryable || exhausted ? 'dead' : 'retry');
    const nextAt = status === 'retry' ? new Date(current.getTime() + retryDelayMs(delivery.attempts)) : current;
    await deliveries.updateOne(
      { _id: delivery._id, status: 'delivering', leaseToken },
      {
        $set: {
          status,
          availableAt: nextAt,
          responseStatus: result.status || null,
          responseBody: String(result.body || result.error || '').slice(0, MAX_RESPONSE_BODY),
          durationMs: Number(result.durationMs || 0),
          signature: result.signature || '',
          lastError: result.ok ? '' : String(result.error || result.body || `HTTP ${result.status}`).slice(0, 500),
          deliveredAt: result.ok ? current : null,
          leaseToken: null,
          leaseUntil: null,
        },
      },
    );
    await endpoints.updateOne(
      { _id: endpoint._id },
      result.ok
        ? { $set: { lastDeliveryAt: current, lastSuccessAt: current, failureCount: 0 } }
        : { $set: { lastDeliveryAt: current, lastFailureAt: current }, $inc: { failureCount: 1 } },
    );
    metrics.increment('goon_webhook_deliveries_total', { status, event_type: delivery.eventType });
    metrics.observe('goon_webhook_delivery_duration_ms', { event_type: delivery.eventType }, Number(result.durationMs || 0));
    if (!result.ok) {
      logger.warn('Webhook delivery failed', { deliveryId: String(delivery._id), status, responseStatus: result.status });
    }
    return status;
  }

  async function processPending({ limit = 25, fetchImpl: customFetch = fetchImpl } = {}) {
    const rows = await deliveries.find({
      $or: [
        { status: { $in: ['pending', 'retry'] }, availableAt: { $lte: now() } },
        { status: 'delivering', leaseUntil: { $lte: now() } },
      ],
    }).sort({ availableAt: 1 }).limit(Math.max(1, Math.min(100, Number(limit) || 25))).select('_id').lean();
    const summary = { processed: 0, delivered: 0, retry: 0, dead: 0 };
    for (const row of rows) {
      const result = await processDelivery(row._id, { fetchImpl: customFetch });
      if (!result) continue;
      summary.processed += 1;
      if (result === 'delivered') summary.delivered += 1;
      if (result === 'retry') summary.retry += 1;
      if (result === 'dead') summary.dead += 1;
    }
    return summary;
  }

  async function replayDelivery({ deliveryId, actorId = null } = {}) {
    const original = await deliveries.findById(deliveryId).lean();
    if (!original) throw invalid('Livraison introuvable.', 404);
    const replay = await deliveries.create({
      endpointId: original.endpointId,
      applicationId: original.applicationId,
      companyId: original.companyId,
      eventId: original.eventId,
      eventType: original.eventType,
      payload: original.payload,
      status: 'pending',
      attempts: 0,
      maxAttempts: original.maxAttempts,
      availableAt: now(),
      replayedFrom: original._id,
    });
    await logIntegration('webhook.replayed', {
      companyId: original.companyId,
      applicationId: original.applicationId,
      actorId,
      message: 'Livraison webhook rejouée.',
      metadata: { deliveryId: String(original._id), replayId: String(replay._id) },
    });
    return replay.toObject ? replay.toObject() : replay;
  }

  async function listDeliveries({ applicationId, endpointId, status, limit = 100 } = {}) {
    const filter = {};
    if (applicationId) filter.applicationId = applicationId;
    if (endpointId) filter.endpointId = endpointId;
    if (['pending', 'delivering', 'retry', 'delivered', 'dead'].includes(status)) filter.status = status;
    return deliveries.find(filter).sort({ createdAt: -1 }).limit(Math.max(1, Math.min(500, Number(limit) || 100))).lean();
  }

  return {
    createEndpoint,
    listDeliveries,
    listEndpoints,
    processDelivery,
    processPending,
    publishEvent,
    replayDelivery,
    rotateEndpointSecret,
    updateEndpoint,
  };
}

const webhookService = createWebhookService();

function startWebhookWorker({ intervalMs = 15000, service = webhookService } = {}) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await service.processPending({ limit: 25 });
    } catch (error) {
      logger.error('Webhook worker failed', { error: String(error?.message || error) });
    } finally {
      running = false;
    }
  }, Math.max(5000, intervalMs));
  timer.unref?.();
  return () => clearInterval(timer);
}

module.exports = {
  MAX_ATTEMPTS,
  createWebhookService,
  deliverPayload,
  isRetryableStatus,
  payloadFor,
  retryDelayMs,
  startWebhookWorker,
  validateWebhookUrl,
  webhookService,
};
