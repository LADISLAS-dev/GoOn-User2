'use strict';

const mongoose = require('mongoose');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const GoOnRewardsRule = require('../models/GoOnRewardsRule');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const GoOnRewardsPointClaim = require('../models/GoOnRewardsPointClaim');
const { notifyRewardsEvent } = require('./rewardsNotificationService');
const { awardGoOnPointsForPaidOrderResult, awardGoOnPointsForPaidAppointmentResult } = require('./goOnRewardsService');

const SOURCE_TYPES = ['order', 'appointment'];
const CLAIM_STATUSES = ['pending', 'in_review', 'resolved', 'rejected'];

function claimError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function ledgerKeyOf(sourceType, sourceId) {
  return `${sourceType === 'order' ? 'paid_order' : 'paid_appointment'}:${sourceId}`;
}

/**
 * Read-only diagnosis. It never credits points and never trusts a client amount.
 * status: already_awarded | pending_award | not_eligible | not_found | needs_manual_check
 */
async function checkMissingPoints({ userId, sourceType, sourceId, now = new Date() }) {
  if (!SOURCE_TYPES.includes(sourceType)) throw claimError('Type d’opération invalide.');
  if (!mongoose.Types.ObjectId.isValid(String(sourceId || ''))) throw claimError('Identifiant d’opération invalide.');
  const source = sourceType === 'order'
    ? await SalesOrder.findById(sourceId).lean()
    : await Appointment.findById(sourceId).lean();
  if (!source) return { status: 'not_found', reason: 'source_not_found', message: 'Cette opération est introuvable.' };
  const ownerId = sourceType === 'order' ? source.createdBy : source.senderId;
  // Another user's operation is reported as not found, never as a permission error.
  if (!ownerId || String(ownerId) !== String(userId)) return { status: 'not_found', reason: 'source_not_found', message: 'Cette opération est introuvable.' };

  const transaction = await GoOnRewardsTransaction.findOne({ idempotencyKey: ledgerKeyOf(sourceType, sourceId) })
    .select('points createdAt').lean();
  if (transaction) {
    return { status: 'already_awarded', points: Number(transaction.points || 0), awardedAt: transaction.createdAt, message: 'Les points de cette opération sont déjà attribués.' };
  }

  const nowDate = new Date(now);
  if (source.paymentStatus !== 'paid') {
    return { status: 'not_eligible', reason: 'payment_not_completed', message: 'Le paiement n’est pas terminé. Les points arrivent après le paiement complet.' };
  }
  if (sourceType === 'order' && source.channel && !['restaurant_app', 'retail_app'].includes(source.channel)) {
    return { status: 'not_eligible', reason: 'channel_not_eligible', message: 'Cette commande n’entre pas dans le programme GoOn Rewards.' };
  }
  if (sourceType === 'appointment' && !['stripe', 'paypal'].includes(source.paymentMethod)) {
    return { status: 'not_eligible', reason: 'payment_method_not_eligible', message: 'Ce moyen de paiement n’est pas éligible aux GoOn Points.' };
  }
  const rule = await GoOnRewardsRule.findOne({ key: 'paid_order' }).lean();
  if (!rule?.enabled) {
    return { status: 'not_eligible', reason: 'program_disabled', message: 'Le programme GoOn Rewards est désactivé. Aucun point n’est prévu pour cette opération.' };
  }
  const existing = await GoOnRewardsPointClaim.findOne({ userId, sourceType, sourceId, status: { $in: ['pending', 'in_review'] } }).lean();
  if (existing) {
    return { status: 'pending_award', claimId: existing._id, claimStatus: existing.status, message: 'Une vérification est déjà en cours pour cette opération.' };
  }
  if (nowDate.getTime() - new Date(source.createdAt || nowDate).getTime() > 90 * 86400000) {
    return { status: 'needs_manual_check', reason: 'outside_recovery_window', message: 'Cette opération est trop ancienne pour une correction automatique. Une vérification manuelle est nécessaire.' };
  }
  return { status: 'pending_award', reason: 'ledger_missing', message: 'Le paiement est valide. Les points n’apparaissent pas encore : une vérification est nécessaire.' };
}

/**
 * Creates one verification request per source. Before asking for help, the server tries
 * to fix the award itself with the existing idempotent engine.
 */
async function createPointClaim({
  userId, sourceType, sourceId, comment = '', now = new Date(),
  awardOrder = awardGoOnPointsForPaidOrderResult, awardAppointment = awardGoOnPointsForPaidAppointmentResult,
}) {
  const check = await checkMissingPoints({ userId, sourceType, sourceId, now });
  if (check.status === 'not_found') throw claimError(check.message, 404);
  if (check.status === 'already_awarded') return { check, claim: null, created: false };
  if (check.status === 'not_eligible') return { check, claim: null, created: false };

  const source = sourceType === 'order' ? await SalesOrder.findById(sourceId).lean() : await Appointment.findById(sourceId).lean();
  const doc = {
    userId,
    sourceType,
    sourceId: String(sourceId),
    companyId: source?.companyId || null,
    reference: String(source?.orderNumber || source?.appointmentNumber || sourceId),
    amountMinor: Number.isFinite(Number(source?.paidMinor ?? source?.totalMinor)) ? Number(source.paidMinor ?? source.totalMinor) : null,
    currency: source?.currency || '',
    status: 'pending',
    comment: String(comment || '').trim().slice(0, 500),
    updates: [{ status: 'pending', message: 'Demande reçue. Vérification en cours.', at: new Date(now) }],
  };
  // Automatic correction: eligibility was checked, points are computed server-side.
  if (check.status === 'pending_award' && check.reason !== 'outside_recovery_window') {
    const outcome = sourceType === 'order' ? await awardOrder(source) : await awardAppointment(source);
    if (outcome?.points > 0) {
      const resolved = await GoOnRewardsPointClaim.findOneAndUpdate(
        { userId, sourceType, sourceId: String(sourceId) },
        { $setOnInsert: {
          ...doc, status: 'resolved', outcome: 'points_added',
          resolutionNote: 'Points ajoutés automatiquement.',
          updates: [
            { status: 'pending', message: 'Vérification automatique lancée.', at: new Date(now) },
            { status: 'resolved', message: `Points ajoutés automatiquement (${outcome.points}).`, at: new Date() },
          ],
        } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean().catch(() => null);
      return {
        check: { ...check, status: 'already_awarded', points: outcome.points, autoFixed: true, message: `Points ajoutés automatiquement (${outcome.points}).` },
        claim: resolved, created: false, autoFixed: true,
      };
    }
  }

  let claim;
  try {
    claim = await GoOnRewardsPointClaim.findOneAndUpdate(
      { userId, sourceType, sourceId: String(sourceId) },
      { $setOnInsert: doc },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();
  } catch (error) {
    if (error?.code !== 11000) throw error;
    claim = await GoOnRewardsPointClaim.findOne({ userId, sourceType, sourceId: String(sourceId) }).lean();
  }
  if (!claim) throw claimError('Impossible d’enregistrer la demande.', 500);
  const created = Array.isArray(claim.updates) && claim.updates.length === 1 && claim.status === 'pending';
  if (created) {
    await notifyRewardsEvent({
      userId,
      category: 'verification',
      kind: 'claim_created',
      title: 'Demande de vérification envoyée',
      message: 'Nous vérifions les points de ton opération. Tu recevras une mise à jour.',
      deepLink: 'GoOnRewardsClaims',
      dedupeKey: `claim-created:${claim._id}`,
      metadata: { claimId: String(claim._id), sourceType, sourceId: String(sourceId) },
    });
  }
  return { check, claim, created };
}

async function listAllPointClaims({ status = '', search = '', page = 1, limit = 20 } = {}) {
  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 20));
  const filter = {};
  if (CLAIM_STATUSES.includes(status)) filter.status = status;
  const term = String(search || '').trim();
  if (term) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ reference: new RegExp(escaped, 'i') }, { sourceId: new RegExp(escaped, 'i') }];
  }
  const [claims, total] = await Promise.all([
    GoOnRewardsPointClaim.find(filter).populate('userId', 'name email').sort({ createdAt: -1 }).skip((pageNumber - 1) * pageSize).limit(pageSize).lean(),
    GoOnRewardsPointClaim.countDocuments(filter),
  ]);
  return { claims, pagination: { page: pageNumber, limit: pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) } };
}

/** Admin decision. "resolve with points" reuses the idempotent award engine. */
async function resolvePointClaimByAdmin({
  claimId, action = 'resolve', message = '', addPoints = false, actorId = null,
  awardOrder = awardGoOnPointsForPaidOrderResult, awardAppointment = awardGoOnPointsForPaidAppointmentResult,
}) {
  const claim = await GoOnRewardsPointClaim.findById(claimId).lean();
  if (!claim) throw claimError('Demande introuvable.', 404);
  if (claim.status === 'resolved' || claim.status === 'rejected') throw claimError('Cette demande est déjà traitée.', 409);
  if (action === 'reject') {
    return updatePointClaimStatus({ claimId, status: 'rejected', message: message || 'Demande refusée.', actorId });
  }
  let awarded = 0;
  if (addPoints) {
    const source = claim.sourceType === 'order'
      ? await SalesOrder.findById(claim.sourceId).lean()
      : await Appointment.findById(claim.sourceId).lean();
    if (!source) throw claimError('Opération source introuvable.', 404);
    const outcome = claim.sourceType === 'order' ? await awardOrder(source) : await awardAppointment(source);
    awarded = outcome?.points || 0;
  }
  return updatePointClaimStatus({
    claimId, status: 'resolved', actorId,
    message: message || (awarded > 0 ? `Points ajoutés (${awarded}).` : 'Vérification terminée.'),
    outcome: awarded > 0 ? 'points_added' : 'no_anomaly',
  });
}

async function listPointClaims({ userId, page = 1, limit = 10 } = {}) {
  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(limit) || 10));
  const [claims, total] = await Promise.all([
    GoOnRewardsPointClaim.find({ userId }).sort({ createdAt: -1 }).skip((pageNumber - 1) * pageSize).limit(pageSize).lean(),
    GoOnRewardsPointClaim.countDocuments({ userId }),
  ]);
  return { claims, pagination: { page: pageNumber, limit: pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) } };
}

async function getPointClaimByAdmin(claimId) {
  if (!mongoose.Types.ObjectId.isValid(String(claimId || ''))) throw claimError('Demande introuvable.', 404);
  const claim = await GoOnRewardsPointClaim.findById(claimId).populate('userId', 'name email').lean();
  if (!claim) throw claimError('Demande introuvable.', 404);
  return claim;
}

async function getPointClaim({ userId, claimId }) {
  if (!mongoose.Types.ObjectId.isValid(String(claimId || ''))) throw claimError('Demande introuvable.', 404);
  const claim = await GoOnRewardsPointClaim.findOne({ _id: claimId, userId }).lean();
  if (!claim) throw claimError('Demande introuvable.', 404);
  return claim;
}

/** Used by the support team to move a request forward. Every change is traced in `updates`. */
async function updatePointClaimStatus({ claimId, status, message = '', outcome = null, actorId = null, now = new Date() }) {
  if (!CLAIM_STATUSES.includes(status)) throw claimError('Statut de demande invalide.');
  const claim = await GoOnRewardsPointClaim.findById(claimId);
  if (!claim) throw claimError('Demande introuvable.', 404);
  claim.status = status;
  if (outcome !== null) claim.outcome = outcome;
  claim.resolutionNote = String(message || '').slice(0, 500);
  claim.updates.push({ status, message: claim.resolutionNote, at: new Date(now), actorId });
  await claim.save();
  await notifyRewardsEvent({
    userId: claim.userId,
    category: 'verification',
    kind: `claim_${status}`,
    title: status === 'resolved' ? 'Vérification terminée' : status === 'rejected' ? 'Demande refusée' : 'Vérification mise à jour',
    message: claim.resolutionNote || 'Ta demande de vérification a changé de statut.',
    deepLink: 'GoOnRewardsClaims',
    dedupeKey: `claim-${status}:${claim._id}:${claim.updates.length}`,
    metadata: { claimId: String(claim._id), status },
  });
  return claim.toObject();
}

/** Recent paid operations of the user, with their current points state. */
async function listClaimSources({ userId } = {}) {
  const [orders, appointments] = await Promise.all([
    SalesOrder.find({ createdBy: userId, paymentStatus: 'paid' }).select('orderNumber totalMinor currency companyId createdAt channel').sort({ createdAt: -1 }).limit(10).lean(),
    Appointment.find({ senderId: userId, paymentStatus: 'paid' }).select('totalMinor paidMinor currency companyId createdAt paymentMethod').sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  const keys = [
    ...orders.map((row) => ledgerKeyOf('order', row._id)),
    ...appointments.map((row) => ledgerKeyOf('appointment', row._id)),
  ];
  const credited = new Set((await GoOnRewardsTransaction.find({ idempotencyKey: { $in: keys } }).select('idempotencyKey points').lean())
    .map((row) => `${row.idempotencyKey}:${row.points}`));
  const claimed = new Set((await GoOnRewardsPointClaim.find({ userId, status: { $in: ['pending', 'in_review'] } }).select('sourceType sourceId').lean())
    .map((row) => `${row.sourceType}:${row.sourceId}`));
  const shape = (sourceType, row) => {
    const key = ledgerKeyOf(sourceType, row._id);
    const creditedEntry = [...credited].find((entry) => entry.startsWith(`${key}:`));
    return {
      sourceType,
      sourceId: String(row._id),
      reference: row.orderNumber || String(row._id),
      amountMinor: Number(row.paidMinor ?? row.totalMinor ?? 0),
      currency: row.currency || '',
      createdAt: row.createdAt,
      hasPoints: Boolean(creditedEntry),
      points: creditedEntry ? Number(creditedEntry.split(':').at(-1)) : 0,
      claimPending: claimed.has(`${sourceType}:${row._id}`),
    };
  };
  return [
    ...orders.map((row) => shape('order', row)),
    ...appointments.map((row) => shape('appointment', row)),
  ].sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt)).slice(0, 15);
}

module.exports = {
  SOURCE_TYPES,
  CLAIM_STATUSES,
  checkMissingPoints,
  createPointClaim,
  listPointClaims,
  getPointClaim,
  getPointClaimByAdmin,
  updatePointClaimStatus,
  listClaimSources,
  listAllPointClaims,
  resolvePointClaimByAdmin,
};
