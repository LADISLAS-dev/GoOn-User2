const { randomUUID } = require('crypto');
const BusinessEvent = require('../models/BusinessEvent');
const BusinessEventDelivery = require('../models/BusinessEventDelivery');
const BusinessEventCheckpoint = require('../models/BusinessEventCheckpoint');
const { getEventTypeDefinition, normalizeBusinessEvent } = require('./businessEventCatalog');
const logger = require('../utils/logger');

const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_LEASE_MS = 60 * 1000;
const MAX_RETRY_DELAY_MS = 15 * 60 * 1000;
const consumers = new Map();

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function registerConsumer({ key, eventTypes, handle, startFrom = 'latest', maxAttempts = 8, retryDelayMs = 1000 }) {
  const consumerKey = String(key || '').trim();
  if (!/^[a-z][a-z0-9_.-]{1,79}$/.test(consumerKey)) throw new Error('Invalid business event consumer key');
  if (consumers.has(consumerKey)) throw new Error(`Business event consumer already registered: ${consumerKey}`);
  if (!Array.isArray(eventTypes) || eventTypes.length === 0 || eventTypes.some((type) => type !== '*' && !getEventTypeDefinition(type))) {
    throw new Error(`Consumer ${consumerKey} must declare registered event types`);
  }
  if (typeof handle !== 'function') throw new Error(`Consumer ${consumerKey} must provide a handler`);
  if (!['latest', 'beginning'].includes(startFrom)) throw new Error('Consumer startFrom must be latest or beginning');
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 100) throw new Error('Consumer maxAttempts must be between 1 and 100');
  if (!Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > MAX_RETRY_DELAY_MS) throw new Error('Consumer retryDelayMs is out of range');

  const consumer = Object.freeze({
    key: consumerKey,
    eventTypes: [...new Set(eventTypes.map((type) => String(type).trim().toUpperCase()))],
    handle,
    startFrom,
    maxAttempts,
    retryDelayMs,
  });
  consumers.set(consumerKey, consumer);
  return consumer;
}

function createBusinessEventEngine({
  events = BusinessEvent,
  deliveries = BusinessEventDelivery,
  checkpoints = BusinessEventCheckpoint,
  registeredConsumers = consumers,
  now = () => new Date(),
  createId = randomUUID,
} = {}) {
  async function findExistingEvent(eventId, session) {
    let query = events.findOne({ eventId });
    if (session && typeof query.session === 'function') query = query.session(session);
    return query;
  }

  return {
    async publish(input, { session } = {}) {
      const event = normalizeBusinessEvent(input, { eventId: createId(), now: now() });
      const document = new events(event);
      try {
        if (session) await document.save({ session });
        else await document.save();
        return document;
      } catch (error) {
        if (error?.code !== 11000) throw error;
        const existing = await findExistingEvent(event.eventId, session);
        if (!existing) throw error;
        const fields = ['eventType', 'schemaVersion', 'businessId', 'userId', 'priority', 'correlationId', 'source'];
        const sameFields = fields.every((field) => String(existing[field] ?? '') === String(event[field] ?? ''));
        const sameOccurredAt = input?.occurredAt == null
          || new Date(existing.occurredAt).getTime() === event.occurredAt.getTime();
        const sameMetadata = stableStringify(existing.metadata || {}) === stableStringify(event.metadata || {});
        if (!sameFields || !sameOccurredAt || !sameMetadata) {
          const conflict = new Error('Business event eventId was already used with a different payload');
          conflict.code = 'BUSINESS_EVENT_ID_CONFLICT';
          throw conflict;
        }
        return existing;
      }
    },

    async initializeConsumers() {
      for (const consumer of registeredConsumers.values()) {
        const existing = await checkpoints.findOne({ consumerKey: consumer.key });
        if (existing) continue;

        let lastEventId = null;
        if (consumer.startFrom === 'latest') {
          const latest = await events.findOne({}).sort({ _id: -1 }).select('_id').lean();
          lastEventId = latest?._id || null;
        }
        try {
          await checkpoints.create({ consumerKey: consumer.key, lastEventId });
        } catch (error) {
          if (error?.code !== 11000) throw error;
        }
      }
    },

    async ensureDeliveries(consumer, batchSize = DEFAULT_BATCH_SIZE) {
      let checkpoint = await checkpoints.findOne({ consumerKey: consumer.key });
      if (!checkpoint) {
        await this.initializeConsumers();
        checkpoint = await checkpoints.findOne({ consumerKey: consumer.key });
      }
      if (!checkpoint) return 0;

      const filter = consumer.eventTypes.includes('*') ? {} : { eventType: { $in: consumer.eventTypes } };
      if (checkpoint.lastEventId) filter._id = { $gt: checkpoint.lastEventId };
      const pendingEvents = await events.find(filter).sort({ _id: 1 }).limit(batchSize).lean();
      let inserted = 0;
      let cursor = checkpoint.lastEventId || null;

      for (const event of pendingEvents) {
        const result = await deliveries.updateOne(
          { eventId: event.eventId, consumerKey: consumer.key },
          { $setOnInsert: { event: event._id, eventId: event.eventId, consumerKey: consumer.key, status: 'pending', attempts: 0, availableAt: event.createdAt || now() } },
          { upsert: true },
        );
        if (result.upsertedCount) inserted += 1;

        await checkpoints.updateOne(
          { consumerKey: consumer.key, lastEventId: cursor },
          { $set: { lastEventId: event._id } },
        );
        cursor = event._id;
      }
      return inserted;
    },

    async processNext(consumer, { leaseMs = DEFAULT_LEASE_MS } = {}) {
      const currentTime = now();
      const leaseToken = createId();
      const delivery = await deliveries.findOneAndUpdate(
        {
          consumerKey: consumer.key,
          $or: [
            { status: { $in: ['pending', 'retry'] }, availableAt: { $lte: currentTime } },
            { status: 'processing', leaseUntil: { $lte: currentTime } },
          ],
        },
        {
          $set: { status: 'processing', leaseToken, leaseUntil: new Date(currentTime.getTime() + leaseMs), lastError: null, lastErrorCode: null },
          $inc: { attempts: 1 },
        },
        { new: true, sort: { availableAt: 1, createdAt: 1 } },
      );
      if (!delivery) return null;

      const event = await events.findById(delivery.event).lean();
      if (!event) {
        await deliveries.updateOne(
          { _id: delivery._id, status: 'processing', leaseToken },
          { $set: { status: 'dead', lastErrorCode: 'EVENT_NOT_FOUND', lastError: 'Referenced business event was not found' }, $unset: { leaseToken: '', leaseUntil: '' } },
        );
        return 'dead';
      }

      try {
        await consumer.handle(event);
        await deliveries.updateOne(
          { _id: delivery._id, status: 'processing', leaseToken },
          { $set: { status: 'processed', processedAt: now() }, $unset: { leaseToken: '', leaseUntil: '', lastError: '', lastErrorCode: '' } },
        );
        return 'processed';
      } catch (error) {
        const dead = delivery.attempts >= consumer.maxAttempts;
        const delay = Math.min(MAX_RETRY_DELAY_MS, consumer.retryDelayMs * (2 ** Math.max(0, delivery.attempts - 1)));
        const message = String(error?.message || 'Business event consumer failed').slice(0, 500);
        const code = String(error?.code || error?.name || 'CONSUMER_ERROR').slice(0, 80);
        await deliveries.updateOne(
          { _id: delivery._id, status: 'processing', leaseToken },
          {
            $set: {
              status: dead ? 'dead' : 'retry',
              availableAt: dead ? currentTime : new Date(currentTime.getTime() + delay),
              lastError: message,
              lastErrorCode: code,
            },
            $unset: { leaseToken: '', leaseUntil: '' },
          },
        );
        logger.warn(`Business event consumer ${consumer.key} ${dead ? 'dead-lettered' : 'scheduled retry'} for event ${event.eventId}: ${code}`);
        return dead ? 'dead' : 'retry';
      }
    },

    async dispatchOnce({ batchSize = DEFAULT_BATCH_SIZE } = {}) {
      if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 500) throw new Error('Event dispatch batchSize must be between 1 and 500');
      const summary = { deliveriesCreated: 0, processed: 0, retried: 0, dead: 0 };
      await this.initializeConsumers();
      for (const consumer of registeredConsumers.values()) {
        summary.deliveriesCreated += await this.ensureDeliveries(consumer, batchSize);
        for (let index = 0; index < batchSize; index += 1) {
          const result = await this.processNext(consumer);
          if (!result) break;
          if (result === 'processed') summary.processed += 1;
          if (result === 'retry') summary.retried += 1;
          if (result === 'dead') summary.dead += 1;
        }
      }
      return summary;
    },
  };
}

let activeDispatchPromise = null;

async function startBusinessEventDispatcher({ intervalMs = Number(process.env.GOON_EVENT_ENGINE_INTERVAL_MS) || 5000 } = {}) {
  if (consumers.size === 0) {
    logger.warn('Business event dispatcher not started: no consumers are registered');
    return null;
  }
  const engine = createBusinessEventEngine();
  await engine.initializeConsumers();
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    activeDispatchPromise = (async () => {
      try {
        await engine.dispatchOnce();
      } catch (error) {
        logger.error(`Business event dispatch failed: ${error.message}`);
      } finally {
        running = false;
        activeDispatchPromise = null;
      }
    })();
  }, Math.max(1000, intervalMs));
  timer.unref?.();
  logger.info('Business event dispatcher started');
  return timer;
}

// Lets shutdown wait for the current dispatch before closing MongoDB.
function waitForBusinessEventIdle() {
  return activeDispatchPromise || Promise.resolve();
}

const businessEventEngine = createBusinessEventEngine();

module.exports = {
  businessEventEngine,
  createBusinessEventEngine,
  registerConsumer,
  startBusinessEventDispatcher,
  waitForBusinessEventIdle,
};