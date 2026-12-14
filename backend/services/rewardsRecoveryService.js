'use strict';

const crypto = require('node:crypto');
const mongoose = require('mongoose');
const GoOnRewardsRule = require('../models/GoOnRewardsRule');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const GoOnRewardsRecoveryPreview = require('../models/GoOnRewardsRecoveryPreview');
const GoOnRewardsRecoveryRun = require('../models/GoOnRewardsRecoveryRun');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const {
  calculateGlobalOrderPoints,
  awardGoOnPointsForPaidOrderResult,
  awardGoOnPointsForPaidAppointmentResult,
} = require('./goOnRewardsService');

const { ERROR_CODES } = GoOnRewardsRecoveryRun;

const DEFAULT_WINDOW_DAYS = 30;
const MAX_WINDOW_DAYS = 90;
const DEFAULT_BATCH = 50;
const MAX_BATCH = 200;

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const PREVIEW_TTL_MS = positiveNumber(process.env.REWARDS_RECOVERY_PREVIEW_TTL_MS, 15 * 60 * 1000);
const MAX_RUN_MS = positiveNumber(process.env.REWARDS_RECOVERY_MAX_RUN_MS, 8 * 60 * 1000);
const LOCK_TTL_MS = positiveNumber(process.env.REWARDS_RECOVERY_LOCK_TTL_MS, 2 * 60 * 1000);
const LOCK_RENEW_MS = Math.min(
  positiveNumber(process.env.REWARDS_RECOVERY_LOCK_RENEW_MS, 30 * 1000),
  Math.floor(LOCK_TTL_MS / 2),
);
const ITEM_BATCH_SIZE = 10;
const STALE_RUN_MS = 30 * 60 * 1000;

const MESSAGES = {
  ALREADY_REWARDED: 'Points déjà attribués pour cette opération.',
  SOURCE_NOT_ELIGIBLE: 'Opération non éligible aux points.',
  SOURCE_NOT_FOUND: 'Opération source introuvable.',
  INVALID_SOURCE: 'Opération source invalide.',
  USER_NOT_FOUND: 'Utilisateur introuvable.',
  ACCOUNT_ERROR: 'Compte de points indisponible.',
  TRANSACTION_ERROR: 'Écriture atomique impossible.',
  DAILY_LIMIT_REACHED: 'Plafond journalier atteint.',
  CONCURRENT_MODIFICATION: 'Opération modifiée pendant la récupération.',
  DATABASE_ERROR: 'Erreur de base de données.',
  UNKNOWN_ERROR: 'Erreur technique.',
};
const SKIPPED_CODES = new Set(['SOURCE_NOT_ELIGIBLE', 'DAILY_LIMIT_REACHED']);

function recoveryError(message, status = 400, code = null) {
  return Object.assign(new Error(message), { status, code });
}

function normalizeRecoveryParams({ sinceDays, limit } = {}) {
  const days = sinceDays == null || sinceDays === '' ? DEFAULT_WINDOW_DAYS : Number(sinceDays);
  if (!Number.isSafeInteger(days) || days < 1 || days > MAX_WINDOW_DAYS) {
    throw recoveryError(`Indique une période rétroactive de 1 à ${MAX_WINDOW_DAYS} jours.`);
  }
  const batch = limit == null || limit === '' ? DEFAULT_BATCH : Number(limit);
  if (!Number.isSafeInteger(batch) || batch < 1 || batch > MAX_BATCH) {
    throw recoveryError(`Indique un nombre d’opérations par lot de 1 à ${MAX_BATCH}.`);
  }
  return { sinceDays: days, limit: batch };
}

/**
 * Paid operations without a Rewards entry.
 * The $lookup runs before $limit, so credited operations never hide older ones.
 */
function missingAwardsPipeline(kind, since, limit) {
  const transactionCollection = GoOnRewardsTransaction.collection.name;
  const ledgerPrefix = kind === 'order' ? 'paid_order:' : 'paid_appointment:';
  const match = kind === 'order'
    ? { paymentStatus: 'paid', createdBy: { $ne: null }, channel: { $in: ['restaurant_app', 'retail_app'] }, createdAt: { $gte: since } }
    : {
      paymentStatus: 'paid',
      senderId: { $ne: null },
      paymentMethod: { $in: ['stripe', 'paypal'] },
      createdAt: { $gte: since },
      $expr: { $eq: ['$paidMinor', '$totalMinor'] },
    };
  const project = kind === 'order'
    ? { _id: 1, createdBy: 1, channel: 1, totalMinor: 1, tipMinor: 1, deliveryFeeMinor: 1, currency: 1, createdAt: 1 }
    : { _id: 1, senderId: 1, paymentMethod: 1, totalMinor: 1, paidMinor: 1, currency: 1, createdAt: 1 };
  return [
    { $match: match },
    { $addFields: { ledgerKey: { $concat: [ledgerPrefix, { $toString: '$_id' }] } } },
    { $lookup: { from: transactionCollection, localField: 'ledgerKey', foreignField: 'idempotencyKey', as: 'ledger' } },
    { $match: { ledger: { $size: 0 } } },
    { $sort: { _id: 1 } },
    { $limit: limit },
    { $project: project },
  ];
}

async function collectMissingAwards({ sinceDays, limit, now = new Date() }) {
  const rule = await GoOnRewardsRule.findOne({ key: 'paid_order' }).lean();
  const since = new Date(now.getTime() - sinceDays * 86400000);
  const [orders, appointments] = await Promise.all([
    SalesOrder.aggregate(missingAwardsPipeline('order', since, limit)),
    Appointment.aggregate(missingAwardsPipeline('appointment', since, limit)),
  ]);
  const ruleEnabled = Boolean(rule?.enabled);
  const outputs = [];
  if (ruleEnabled) {
    for (const order of orders) {
      const eligibleAmount = Math.max(0, Number(order.totalMinor || 0) - Number(order.tipMinor || 0) - Number(order.deliveryFeeMinor || 0));
      const points = calculateGlobalOrderPoints(eligibleAmount, order.currency, Number(rule.pointsPerMajorUnit), Number(rule.maxPointsPerOrder));
      if (points < 1) continue;
      outputs.push({
        candidate: { kind: 'order', sourceId: String(order._id), userId: String(order.createdBy), points, eligibleAmount, currency: order.currency, createdAt: order.createdAt },
        payload: order,
      });
    }
    for (const appointment of appointments) {
      const eligibleAmount = Number(appointment.totalMinor || 0);
      const points = calculateGlobalOrderPoints(eligibleAmount, appointment.currency, Number(rule.pointsPerMajorUnit), Number(rule.maxPointsPerOrder));
      if (points < 1) continue;
      outputs.push({
        candidate: { kind: 'appointment', sourceId: String(appointment._id), userId: String(appointment.senderId), points, eligibleAmount, currency: appointment.currency, createdAt: appointment.createdAt },
        payload: appointment,
      });
    }
  }
  return { ruleEnabled, ordersScanned: orders.length, appointmentsScanned: appointments.length, outputs };
}

function operationKeyOf(candidate) {
  return `${candidate.kind === 'order' ? 'paid_order' : 'paid_appointment'}:${candidate.sourceId}`;
}

// The fingerprint covers the window, the batch and each operation with its points,
// so a changed amount also invalidates the preview.
function fingerprintOf({ sinceDays, limit, operations }) {
  const normalized = operations.map((operation) => `${operation.key}:${Number(operation.points) || 0}`).sort();
  return crypto.createHash('sha256')
    .update(JSON.stringify({ sinceDays, limit, operations: normalized }))
    .digest('hex');
}

/** Real dry run. Writes only the preview proof, never points. */
async function previewRewardsRecovery({ sinceDays, limit, actorId, now = new Date(), previewTtlMs = PREVIEW_TTL_MS } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(actorId || ''))) throw recoveryError('Administrateur non identifié.', 401);
  const params = normalizeRecoveryParams({ sinceDays, limit });
  const collected = await collectMissingAwards({ ...params, now });
  const candidates = collected.outputs.map((row) => row.candidate);
  const keys = candidates.map(operationKeyOf);
  const operations = candidates.map((candidate) => ({ key: operationKeyOf(candidate), points: candidate.points }));
  const token = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(now.getTime() + previewTtlMs);
  await GoOnRewardsRecoveryPreview.create({
    token, actorId, sinceDays: params.sinceDays, limit: params.limit,
    operationKeys: keys, operationCount: candidates.length,
    totalPoints: candidates.reduce((sum, row) => sum + row.points, 0),
    fingerprint: fingerprintOf({ ...params, operations }), expiresAt,
  });
  return {
    dryRun: true,
    previewId: token,
    expiresAt,
    sinceDays: params.sinceDays,
    limit: params.limit,
    ruleEnabled: collected.ruleEnabled,
    scanned: collected.ordersScanned + collected.appointmentsScanned,
    operationCount: candidates.length,
    totalPoints: candidates.reduce((sum, row) => sum + row.points, 0),
    hasMore: candidates.length >= params.limit,
    candidates,
  };
}

async function loadPendingPreview({ previewId, actorId, now }) {
  const token = String(previewId || '').trim();
  if (!/^[a-f0-9]{32,64}$/.test(token)) throw recoveryError('Identifiant d’aperçu invalide.', 400);
  if (!mongoose.Types.ObjectId.isValid(String(actorId || ''))) throw recoveryError('Administrateur non identifié.', 401);
  const preview = await GoOnRewardsRecoveryPreview.findOne({ token }).lean();
  if (!preview) throw recoveryError('Aperçu introuvable.', 404);
  if (preview.status === 'used' || preview.usedAt) throw recoveryError('Cet aperçu a déjà été utilisé.', 409, 'PREVIEW_USED');
  if (new Date(preview.expiresAt).getTime() <= now.getTime()) throw recoveryError('Aperçu expiré. Relance un aperçu.', 409, 'PREVIEW_EXPIRED');
  if (String(preview.actorId) !== String(actorId)) throw recoveryError('Cet aperçu appartient à un autre administrateur.', 403, 'PREVIEW_FORBIDDEN');
  if (preview.status !== 'pending') throw recoveryError('Cet aperçu ne peut plus être utilisé.', 409, 'PREVIEW_UNAVAILABLE');
  return preview;
}

async function ensurePlatformRule() {
  await GoOnRewardsRule.updateOne({ key: 'paid_order' }, { $setOnInsert: { key: 'paid_order' } }, { upsert: true });
}

async function acquireRecoveryLock(owner, now = new Date(), ttlMs = LOCK_TTL_MS) {
  await ensurePlatformRule();
  const locked = await GoOnRewardsRule.findOneAndUpdate(
    {
      key: 'paid_order',
      $or: [
        { recoveryLockExpiresAt: null },
        { recoveryLockExpiresAt: { $exists: false } },
        { recoveryLockExpiresAt: { $lte: now } },
      ],
    },
    { $set: { recoveryLockOwner: owner, recoveryLockExpiresAt: new Date(now.getTime() + ttlMs) } },
    { new: true },
  ).lean();
  return Boolean(locked);
}

async function renewRecoveryLock(owner, now = new Date(), ttlMs = LOCK_TTL_MS) {
  const renewed = await GoOnRewardsRule.findOneAndUpdate(
    { key: 'paid_order', recoveryLockOwner: owner, recoveryLockExpiresAt: { $gt: now } },
    { $set: { recoveryLockExpiresAt: new Date(now.getTime() + ttlMs) } },
    { new: true },
  ).lean();
  return Boolean(renewed);
}

async function ownsRecoveryLock(owner) {
  const owned = await GoOnRewardsRule.findOne({ key: 'paid_order', recoveryLockOwner: owner }).lean();
  return Boolean(owned);
}

async function releaseRecoveryLock(owner) {
  await GoOnRewardsRule.updateOne(
    { key: 'paid_order', recoveryLockOwner: owner },
    { $set: { recoveryLockOwner: null, recoveryLockExpiresAt: null } },
  );
}

function startLease(owner, ttlMs, renewMs, onLost) {
  const timer = setInterval(async () => {
    try {
      if (!await renewRecoveryLock(owner, new Date(), ttlMs)) onLost();
    } catch (error) {
      console.warn('[REWARDS] lease renewal failed:', error?.message || error);
    }
  }, renewMs);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

function stopLease(timer) {
  if (timer) clearInterval(timer);
}

function emptySummary(recoverable) {
  return {
    scanned: 0, recoverable, credited: 0, alreadyRewarded: 0, skipped: 0, failed: 0, creditedPoints: 0, errors: {},
  };
}

async function markStaleRuns(now) {
  await GoOnRewardsRecoveryRun.updateMany(
    { status: 'running', startedAt: { $lt: new Date(now.getTime() - STALE_RUN_MS) } },
    { $set: { status: 'interrupted', finishedAt: now } },
  );
}

function buildItem(candidate, outcome, at) {
  let status = 'credited';
  if (!(outcome.points > 0)) {
    if (outcome.code === 'ALREADY_REWARDED') status = 'already_rewarded';
    else if (SKIPPED_CODES.has(outcome.code)) status = 'skipped';
    else status = 'failed';
  }
  const errorCode = status === 'credited' ? null : (ERROR_CODES.includes(outcome.code) ? outcome.code : 'UNKNOWN_ERROR');
  return {
    kind: candidate.kind,
    sourceId: candidate.sourceId,
    status,
    pointsCalculated: candidate.points,
    pointsCredited: outcome.points,
    errorCode,
    message: errorCode ? MESSAGES[errorCode] : '',
    idempotencyKey: operationKeyOf(candidate),
    at,
  };
}

function addToSummary(summary, item) {
  if (item.status === 'credited') {
    summary.credited += 1;
    summary.creditedPoints += item.pointsCredited;
  } else if (item.status === 'already_rewarded') summary.alreadyRewarded += 1;
  else if (item.status === 'skipped') summary.skipped += 1;
  else {
    summary.failed += 1;
    summary.errors[item.errorCode] = (summary.errors[item.errorCode] || 0) + 1;
  }
}

async function knownUserIds(outputs) {
  const ids = [...new Set(outputs.map((row) => String(row.candidate.userId)))]
    .filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (!ids.length) return new Set();
  const users = await User.find({ _id: { $in: ids } }).select('_id').lean();
  return new Set(users.map((user) => String(user._id)));
}

async function executeItems({ runId, outputs, collected, deadline, owner, lockState }) {
  const summary = emptySummary(outputs.length);
  summary.scanned = collected.ordersScanned + collected.appointmentsScanned;
  const items = [];
  const users = await knownUserIds(outputs);
  let interrupted = false;
  for (let start = 0; start < outputs.length; start += ITEM_BATCH_SIZE) {
    if (Date.now() >= deadline) { interrupted = true; break; }
    if (!await ownsRecoveryLock(owner)) { lockState.lost = true; interrupted = true; break; }
    const batch = outputs.slice(start, start + ITEM_BATCH_SIZE);
    for (const row of batch) {
      if (Date.now() >= deadline) { interrupted = true; break; }
      if (lockState.lost) { interrupted = true; break; }
      const { candidate, payload } = row;
      let outcome;
      if (!users.has(String(candidate.userId))) {
        outcome = { points: 0, code: 'USER_NOT_FOUND' };
      } else if (candidate.kind === 'order') {
        outcome = await awardGoOnPointsForPaidOrderResult({
          _id: payload._id, createdBy: payload.createdBy, channel: payload.channel, paymentStatus: 'paid',
          totalMinor: payload.totalMinor, tipMinor: payload.tipMinor, deliveryFeeMinor: payload.deliveryFeeMinor, currency: payload.currency,
        });
      } else {
        outcome = await awardGoOnPointsForPaidAppointmentResult({
          _id: payload._id, senderId: payload.senderId, paymentMethod: payload.paymentMethod, paymentStatus: 'paid',
          totalMinor: payload.totalMinor, paidMinor: payload.paidMinor, currency: payload.currency,
        });
      }
      const item = buildItem(candidate, outcome, new Date());
      items.push(item);
      addToSummary(summary, item);
    }
    if (interrupted) break;
    await GoOnRewardsRecoveryRun.updateOne({ runId }, { $set: { items, summary } });
  }
  return { items, summary, interrupted };
}

/** Consumes one real preview, then credits at most `limit` items. Idempotent. */
async function runRewardsRecovery({
  previewId,
  actorId,
  now = new Date(),
  maxDurationMs = MAX_RUN_MS,
  lockTtlMs = LOCK_TTL_MS,
  lockRenewMs = LOCK_RENEW_MS,
} = {}) {
  const preview = await loadPendingPreview({ previewId, actorId, now });
  const collected = await collectMissingAwards({ sinceDays: preview.sinceDays, limit: preview.limit, now });
  const operations = collected.outputs.map((row) => ({ key: operationKeyOf(row.candidate), points: row.candidate.points }));
  if (fingerprintOf({ sinceDays: preview.sinceDays, limit: preview.limit, operations }) !== preview.fingerprint) {
    throw recoveryError('Les opérations récupérables ont changé depuis l’aperçu. Relance un aperçu.', 409, 'PREVIEW_STALE');
  }

  const runId = crypto.randomUUID();
  const owner = `recovery:${runId}`;
  if (!await acquireRecoveryLock(owner, now, lockTtlMs)) {
    throw recoveryError('Une récupération est déjà en cours. Réessaie après la fin du lot en cours.', 409, 'RECOVERY_BUSY');
  }
  let lease = null;
  let runCreated = false;
  const lockState = { lost: false };
  const onLockLost = () => { lockState.lost = true; };
  const deadline = now.getTime() + maxDurationMs;
  try {
    const consumed = await GoOnRewardsRecoveryPreview.findOneAndUpdate(
      { token: preview.token, status: 'pending', expiresAt: { $gt: now }, usedAt: null },
      { $set: { status: 'used', usedAt: now, usedBy: actorId, runId } },
      { new: true },
    ).lean();
    if (!consumed) throw recoveryError('Cet aperçu a déjà été utilisé.', 409, 'PREVIEW_USED');

    await markStaleRuns(now);
    await GoOnRewardsRecoveryRun.create({
      runId, actorId, previewToken: preview.token, sinceDays: preview.sinceDays, limit: preview.limit,
      status: 'running', startedAt: now, deadlineAt: new Date(deadline), items: [], summary: emptySummary(collected.outputs.length),
    });
    runCreated = true;

    lease = startLease(owner, lockTtlMs, lockRenewMs, onLockLost);
    const execution = await executeItems({ runId, outputs: collected.outputs, collected, deadline, owner, lockState });
    const status = execution.interrupted ? 'interrupted' : 'completed';
    await GoOnRewardsRecoveryRun.updateOne(
      { runId },
      { $set: { status, finishedAt: new Date(), items: execution.items, summary: execution.summary } },
    );
    return {
      runId,
      dryRun: false,
      status,
      sinceDays: preview.sinceDays,
      limit: preview.limit,
      ruleEnabled: collected.ruleEnabled,
      ...execution.summary,
      interrupted: execution.interrupted,
    };
  } catch (error) {
    if (runCreated) {
      await GoOnRewardsRecoveryRun.updateOne(
        { runId },
        { $set: { status: 'failed', finishedAt: new Date() } },
      ).catch(() => {});
    }
    throw error;
  } finally {
    stopLease(lease);
    await releaseRecoveryLock(owner);
  }
}

/** Paginated execution history plus platform-wide recovery totals. */
async function listRecoveryRuns({ page = 1, limit = 20 } = {}) {
  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(limit) || 20));
  const [runs, total, totals] = await Promise.all([
    GoOnRewardsRecoveryRun.find({})
      .select('-items')
      .sort({ startedAt: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    GoOnRewardsRecoveryRun.countDocuments({}),
    GoOnRewardsRecoveryRun.aggregate([
      { $group: {
        _id: null,
        runs: { $sum: 1 },
        creditedPoints: { $sum: '$summary.creditedPoints' },
        credited: { $sum: '$summary.credited' },
        scanned: { $sum: '$summary.scanned' },
        failed: { $sum: '$summary.failed' },
      } },
    ]),
  ]);
  const aggregate = totals[0] || { runs: 0, creditedPoints: 0, credited: 0, scanned: 0, failed: 0 };
  return {
    runs,
    totals: {
      runs: aggregate.runs || 0,
      creditedPoints: aggregate.creditedPoints || 0,
      credited: aggregate.credited || 0,
      scanned: aggregate.scanned || 0,
      failed: aggregate.failed || 0,
    },
    lastRun: runs[0] || null,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      pages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

/** Paginated results of an earlier run. */
async function getRecoveryRun({ runId, page = 1, limit = 25, status = '' } = {}) {
  const id = String(runId || '').trim();
  if (!id) throw recoveryError('Identifiant d’exécution invalide.', 400);
  const run = await GoOnRewardsRecoveryRun.findOne({ runId: id }).lean();
  if (!run) throw recoveryError('Exécution introuvable.', 404);
  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 25));
  const allItems = Array.isArray(run.items) ? run.items : [];
  const itemStatuses = ['credited', 'already_rewarded', 'skipped', 'failed'];
  const wantedStatus = String(status || '').trim();
  const items = itemStatuses.includes(wantedStatus) ? allItems.filter((item) => item.status === wantedStatus) : allItems;
  const start = (pageNumber - 1) * pageSize;
  return {
    runId: run.runId,
    status: run.status,
    actorId: run.actorId,
    sinceDays: run.sinceDays,
    limit: run.limit,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    summary: run.summary || emptySummary(0),
    items: items.slice(start, start + pageSize),
    statusFilter: itemStatuses.includes(wantedStatus) ? wantedStatus : '',
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total: items.length,
      pages: Math.max(1, Math.ceil(items.length / pageSize)),
    },
  };
}

module.exports = {
  DEFAULT_WINDOW_DAYS,
  MAX_WINDOW_DAYS,
  DEFAULT_BATCH,
  MAX_BATCH,
  PREVIEW_TTL_MS,
  MAX_RUN_MS,
  LOCK_TTL_MS,
  LOCK_RENEW_MS,
  ERROR_CODES,
  MESSAGES,
  normalizeRecoveryParams,
  missingAwardsPipeline,
  collectMissingAwards,
  operationKeyOf,
  fingerprintOf,
  previewRewardsRecovery,
  acquireRecoveryLock,
  renewRecoveryLock,
  ownsRecoveryLock,
  releaseRecoveryLock,
  runRewardsRecovery,
  getRecoveryRun,
  listRecoveryRuns,
};
