const crypto = require('crypto');
const mongoose = require('mongoose');
const MeetingEventOutbox = require('../models/MeetingEventOutbox');
const eventBusService = require('./eventBusService');

const OUTBOX_STATUSES = ['pending', 'processing', 'completed', 'failed', 'dead_letter'];
const DUE_STATUSES = ['pending', 'failed'];
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_RETRY_DELAY_MS = 30_000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
const STALE_LOCK_MS = 5 * 60 * 1000;

function invalidOutbox(message, status = 400, code = 'INVALID_MEETING_OUTBOX_EVENT') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function buildEventId(eventType = '') {
  const prefix = String(eventType || 'event').replace(/[^a-z0-9.]/gi, '').slice(0, 40) || 'event';
  return `evt_${prefix}_${crypto.randomUUID()}`;
}

function normalizeOutboxPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  try {
    const serialized = JSON.stringify(payload);
    if (serialized.length > 50000) return {};
    return JSON.parse(serialized);
  } catch (_) {
    return {};
  }
}

function computeOutboxRetryDelayMs(attempt, { baseMs = DEFAULT_RETRY_DELAY_MS, maxMs = MAX_RETRY_DELAY_MS } = {}) {
  const number = Math.max(1, Number(attempt) || 1);
  return Math.min(maxMs, baseMs * (2 ** (number - 1)));
}

function resolveEventFilter(ref) {
  if (ref && typeof ref === 'object') {
    if (ref._id) return { _id: ref._id };
    if (ref.eventId) return { eventId: String(ref.eventId) };
  }
  const text = String(ref || '').trim();
  if (!text) throw invalidOutbox('Identifiant d’événement outbox obligatoire.');
  return mongoose.Types.ObjectId.isValid(text) ? { _id: text } : { eventId: text };
}

// Creates an outbox row. Pass { session } to write it in the same MongoDB transaction as the business change.
async function createEvent({
  eventType,
  aggregateId,
  aggregateType = 'meeting',
  payload = {},
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  eventId = null,
  now = new Date(),
  session = null,
} = {}) {
  const normalizedType = eventBusService.normalizeEventType(eventType);
  const normalizedAggregateId = String(aggregateId || '').trim().slice(0, 120);
  if (!normalizedAggregateId) throw invalidOutbox('Identifiant d’agrégat obligatoire.');
  const normalizedAggregateType = String(aggregateType || 'meeting').trim().toLowerCase().slice(0, 60) || 'meeting';
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
    throw invalidOutbox('Le nombre maximal de tentatives doit être un entier entre 1 et 20.');
  }
  const createdAt = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();

  const doc = {
    eventId: String(eventId || buildEventId(normalizedType)).slice(0, 160),
    eventType: normalizedType,
    aggregateId: normalizedAggregateId,
    aggregateType: normalizedAggregateType,
    payload: normalizeOutboxPayload(payload),
    status: 'pending',
    attempts: 0,
    maxAttempts,
    lastError: '',
    runAt: createdAt,
    processedAt: null,
  };

  if (session) {
    const [created] = await MeetingEventOutbox.create([doc], { session });
    return created;
  }
  return MeetingEventOutbox.create(doc);
}

function dispatchOutboxEvent(event) {
  const payload = event?.payload && typeof event.payload === 'object' ? event.payload : {};
  const data = payload.data && typeof payload.data === 'object' ? payload.data : payload;
  const meetingId = payload.meetingId || (event?.aggregateType === 'meeting' ? event.aggregateId : null);
  return eventBusService.publishMeetingEvent(event.eventType, {
    companyId: payload.companyId || null,
    meetingId,
    actorId: payload.actorId || null,
    traceId: payload.traceId || event.eventId || '',
    payload: data,
  });
}

async function markCompleted(ref, processedAt = new Date()) {
  const filter = resolveEventFilter(ref);
  return MeetingEventOutbox.findOneAndUpdate(
    filter,
    { $set: { status: 'completed', processedAt, lastError: '' } },
    { new: true }
  );
}

async function moveToDeadLetter(ref, error, { now = new Date() } = {}) {
  const filter = resolveEventFilter(ref);
  const at = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const message = String(error?.message || error || 'Outbox dispatch failed').slice(0, 1000);
  return MeetingEventOutbox.findOneAndUpdate(
    filter,
    { $set: { status: 'dead_letter', lastError: message, processedAt: at } },
    { new: true }
  );
}

async function markFailed(ref, error, { now = new Date(), maxAttempts = null } = {}) {
  const at = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const message = String(error?.message || error || 'Outbox dispatch failed').slice(0, 1000);
  const event = ref && typeof ref === 'object'
    ? ref
    : await MeetingEventOutbox.findOne(resolveEventFilter(ref)).lean();
  if (!event) throw invalidOutbox('Événement outbox introuvable.', 404, 'MEETING_OUTBOX_EVENT_NOT_FOUND');

  const filter = event._id ? { _id: event._id } : { eventId: event.eventId };
  const attempts = Number(event.attempts) || 0;
  const allowedAttempts = Number(maxAttempts || event.maxAttempts) || DEFAULT_MAX_ATTEMPTS;

  if (attempts >= allowedAttempts) {
    return moveToDeadLetter(event, error, { now: at });
  }

  const delayMs = computeOutboxRetryDelayMs(attempts);
  return MeetingEventOutbox.findOneAndUpdate(
    filter,
    {
      $set: {
        status: 'failed',
        lastError: message,
        runAt: new Date(at.getTime() + delayMs),
        processedAt: null,
      },
    },
    { new: true }
  );
}

// Atomically claims one due event (or stale processing event) to prevent double processing.
async function lockEvent(ref = null, { now = new Date(), staleMs = STALE_LOCK_MS, session = null } = {}) {
  const at = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const staleBefore = new Date(at.getTime() - Math.max(1000, Number(staleMs) || STALE_LOCK_MS));
  const dueCondition = {
    $or: [
      { status: { $in: DUE_STATUSES }, runAt: { $lte: at } },
      { status: 'processing', lockedAt: { $lte: staleBefore } },
    ],
  };
  const update = { $set: { status: 'processing', lockedAt: at }, $inc: { attempts: 1 } };
  const options = { new: true };
  if (session) options.session = session;

  if (ref) {
    return MeetingEventOutbox.findOneAndUpdate({ ...resolveEventFilter(ref), ...dueCondition }, update, options);
  }
  return MeetingEventOutbox.findOneAndUpdate(dueCondition, update, { ...options, sort: { runAt: 1 } });
}

// Publishes one claimed event, then marks it completed, failed (retry) or dead_letter.
async function publishEvent(event, { now = new Date(), dispatcher = dispatchOutboxEvent } = {}) {
  if (typeof dispatcher !== 'function') throw invalidOutbox('Un répartiteur d’événements est requis.');
  const at = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  let source = event;
  if (!source || typeof source !== 'object') {
    source = await MeetingEventOutbox.findOne(resolveEventFilter(event)).lean();
    if (!source) throw invalidOutbox('Événement outbox introuvable.', 404, 'MEETING_OUTBOX_EVENT_NOT_FOUND');
  }

  try {
    await dispatcher(source);
    const completed = await markCompleted(source, at);
    return { published: true, status: 'completed', eventId: source.eventId || null, event: completed };
  } catch (error) {
    const failed = await markFailed(source, error, { now: at, maxAttempts: source.maxAttempts });
    const status = failed?.status === 'dead_letter' ? 'dead_letter' : 'failed';
    return { published: false, status, eventId: source.eventId || null, event: failed, error };
  }
}

async function retryEvent(ref, { now = new Date() } = {}) {
  const filter = resolveEventFilter(ref);
  const at = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  return MeetingEventOutbox.findOneAndUpdate(
    filter,
    { $set: { status: 'pending', attempts: 0, lastError: '', runAt: at, processedAt: null } },
    { new: true }
  );
}

async function processPendingEvents({ limit = 20, now = new Date(), dispatcher = dispatchOutboxEvent } = {}) {
  if (typeof dispatcher !== 'function') throw invalidOutbox('Un répartiteur d’événements est requis.');
  const at = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const staleBefore = new Date(at.getTime() - STALE_LOCK_MS);
  const dueFilter = {
    status: { $in: [...DUE_STATUSES, 'processing'] },
    $or: [
      { status: { $in: DUE_STATUSES }, runAt: { $lte: at } },
      { status: 'processing', lockedAt: { $lte: staleBefore } },
    ],
  };

  const candidates = await MeetingEventOutbox.find(dueFilter)
    .sort({ runAt: 1 })
    .limit(safeLimit)
    .lean();

  const summary = { processed: 0, completed: 0, failed: 0, deadLettered: 0, skipped: 0, results: [] };

  for (const candidate of candidates || []) {
    const claimed = await MeetingEventOutbox.findOneAndUpdate(
      { _id: candidate._id, status: { $in: [...DUE_STATUSES, 'processing'] }, $or: dueFilter.$or },
      { $set: { status: 'processing', lockedAt: at }, $inc: { attempts: 1 } },
      { new: true }
    );
    if (!claimed) {
      summary.skipped += 1;
      continue;
    }

    summary.processed += 1;
    const outcome = await publishEvent(claimed, { now: at, dispatcher });
    if (outcome.published) {
      summary.completed += 1;
      summary.results.push({ eventId: claimed.eventId, status: 'completed' });
    } else {
      const status = outcome.status === 'dead_letter' ? 'dead_letter' : 'failed';
      if (status === 'dead_letter') summary.deadLettered += 1;
      else summary.failed += 1;
      summary.results.push({
        eventId: claimed.eventId,
        status,
        error: String(outcome.error?.message || outcome.error || '').slice(0, 200),
      });
    }
  }

  return summary;
}

module.exports = {
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_RETRY_DELAY_MS,
  MAX_RETRY_DELAY_MS,
  OUTBOX_STATUSES,
  STALE_LOCK_MS,
  buildEventId,
  computeOutboxRetryDelayMs,
  createEvent,
  dispatchOutboxEvent,
  lockEvent,
  markCompleted,
  markFailed,
  moveToDeadLetter,
  normalizeOutboxPayload,
  processPendingEvents,
  publishEvent,
  retryEvent,
};
