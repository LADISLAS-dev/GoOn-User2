const crypto = require('crypto');
const mongoose = require('mongoose');
const GrowthReferralCode = require('../models/GrowthReferralCode');
const GrowthReferral = require('../models/GrowthReferral');
const GrowthEvent = require('../models/GrowthEvent');

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com',
  'throwawaymail.com', 'yopmail.com', 'sharklasers.com', 'trashmail.com',
]);
const MAX_INVITES_PER_DAY = 20;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function normalizeCode(value) {
  return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function isValidCode(value) {
  return /^[A-Z0-9]{6,16}$/.test(normalizeCode(value));
}

function generateReferralCode(length = 8) {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let index = 0; index < length; index += 1) code += CODE_ALPHABET[bytes[index] % CODE_ALPHABET.length];
  return code;
}

function hashEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!email) return '';
  const salt = String(process.env.DELETED_ACCOUNT_EMAIL_SALT || 'goon-growth-referral-salt');
  return crypto.createHash('sha256').update(`${salt}:${email}`).digest('hex');
}

function emailDomain(value) {
  const email = String(value || '').trim().toLowerCase();
  return email.includes('@') ? email.split('@').pop() : '';
}

function evaluateReferralFraud({
  inviterId,
  inviteeUserId,
  inviteeEmail = '',
  recentInvites = 0,
  maxUses = 10,
  uses = 0,
  sameIp = false,
}) {
  const flags = [];
  let score = 0;
  if (String(inviterId) === String(inviteeUserId)) {
    flags.push('self_referral');
    score += 100;
  }
  if (DISPOSABLE_DOMAINS.has(emailDomain(inviteeEmail))) {
    flags.push('disposable_email');
    score += 60;
  }
  if (Number(recentInvites) >= MAX_INVITES_PER_DAY) {
    flags.push('daily_limit');
    score += 40;
  }
  if (Number(uses) >= Number(maxUses)) {
    flags.push('code_limit');
    score += 100;
  }
  if (sameIp) {
    flags.push('same_network');
    score += 20;
  }
  return { score: Math.min(100, score), flags, blocked: score >= 100 };
}

async function createReferralCode({
  ownerType = 'user',
  ownerId,
  companyId = null,
  maxUses = 10,
  rewardPoints = 200,
  inviteeRewardPoints = 100,
  rewardDescription = 'Parrainage GoOn',
  expiresAt = null,
  code = '',
} = {}) {
  if (!['user', 'merchant', 'admin'].includes(ownerType)) throw invalid('Type de parrainage invalide.');
  if (!mongoose.Types.ObjectId.isValid(String(ownerId))) throw invalid('Identifiant du parrain invalide.');
  const safeMaxUses = Math.min(1000, Math.max(1, Number(maxUses) || 10));
  const safeReward = Math.min(100000, Math.max(0, Number(rewardPoints) || 0));
  const safeInviteeReward = Math.min(100000, Math.max(0, Number(inviteeRewardPoints) || 0));
  let candidate = normalizeCode(code);
  if (candidate && !isValidCode(candidate)) throw invalid('Code d’invitation invalide.');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (!candidate) candidate = generateReferralCode();
    const existing = await GrowthReferralCode.findOne({ code: candidate }).select('_id').lean();
    if (!existing) break;
    candidate = '';
  }
  if (!candidate) throw invalid('Impossible de générer un code unique.', 503);
  const record = await GrowthReferralCode.create({
    code: candidate,
    ownerType,
    ownerId,
    companyId: companyId && mongoose.Types.ObjectId.isValid(String(companyId)) ? companyId : null,
    maxUses: safeMaxUses,
    rewardPoints: safeReward,
    inviteeRewardPoints: safeInviteeReward,
    rewardDescription: String(rewardDescription || 'Parrainage GoOn').trim().slice(0, 200),
    expiresAt: expiresAt ? new Date(expiresAt) : null,
  });
  return record.toObject ? record.toObject() : record;
}

async function acceptReferral({ code, inviteeUserId, inviteeEmail = '', ip = '' } = {}) {
  const normalized = normalizeCode(code);
  if (!isValidCode(normalized)) throw invalid('Code d’invitation invalide.');
  if (!mongoose.Types.ObjectId.isValid(String(inviteeUserId))) throw invalid('Compte invité invalide.');
  const referralCode = await GrowthReferralCode.findOne({ code: normalized });
  if (!referralCode || referralCode.status !== 'active') throw invalid('Code d’invitation introuvable ou inactif.', 404);
  if (referralCode.expiresAt && referralCode.expiresAt < new Date()) throw invalid('Ce code d’invitation a expiré.', 410);
  if (String(referralCode.ownerId) === String(inviteeUserId)) throw invalid('Vous ne pouvez pas utiliser votre propre code.', 409);
  const existing = await GrowthReferral.findOne({ codeId: referralCode._id, inviteeUserId }).select('_id status').lean();
  if (existing) throw invalid('Ce code a déjà été utilisé par ce compte.', 409);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentInvites = await GrowthReferral.countDocuments({
    inviterId: referralCode.ownerId,
    createdAt: { $gte: since },
  });
  const fraud = evaluateReferralFraud({
    inviterId: referralCode.ownerId,
    inviteeUserId,
    inviteeEmail,
    recentInvites,
    maxUses: referralCode.maxUses,
    uses: referralCode.uses,
    sameIp: false,
  });
  if (fraud.blocked) throw invalid('Ce parrainage ne peut pas être validé automatiquement.', 409);

  const claimed = await GrowthReferralCode.findOneAndUpdate(
    { _id: referralCode._id, status: 'active', $expr: { $lt: ['$uses', '$maxUses'] } },
    { $inc: { uses: 1 }, $set: { lastUsedAt: new Date() } },
    { new: true },
  );
  if (!claimed) throw invalid('Ce code a atteint sa limite d’utilisation.', 409);

  try {
    const referral = await GrowthReferral.create({
      codeId: referralCode._id,
      code: normalized,
      inviterType: referralCode.ownerType,
      inviterId: referralCode.ownerId,
      companyId: referralCode.companyId,
      inviteeUserId,
      inviteeEmailHash: hashEmail(inviteeEmail),
      status: fraud.score >= 40 ? 'pending' : 'qualified',
      fraudScore: fraud.score,
      fraudFlags: fraud.flags,
      qualifiedAt: fraud.score >= 40 ? null : new Date(),
      rewardPoints: referralCode.rewardPoints,
      inviteeRewardPoints: referralCode.inviteeRewardPoints,
      metadata: { ip: String(ip || '').slice(0, 80) },
    });
    await GrowthEvent.create({
      name: 'referral.accepted',
      userId: inviteeUserId,
      companyId: referralCode.companyId || null,
      audience: referralCode.ownerType === 'merchant' ? 'merchant' : 'user',
      metadata: { code: normalized, fraudScore: fraud.score, flags: fraud.flags },
    });
    return referral.toObject ? referral.toObject() : referral;
  } catch (error) {
    await GrowthReferralCode.updateOne({ _id: referralCode._id, uses: { $gt: 0 } }, { $inc: { uses: -1 } });
    throw error;
  }
}

async function qualifyReferral(referralId, actorId = null) {
  if (!mongoose.Types.ObjectId.isValid(String(referralId))) throw invalid('Parrainage invalide.');
  const referral = await GrowthReferral.findOneAndUpdate(
    { _id: referralId, status: { $in: ['pending', 'qualified'] } },
    { $set: { status: 'qualified', qualifiedAt: new Date(), 'metadata.qualifiedBy': actorId ? String(actorId) : '' } },
    { new: true },
  ).lean();
  if (!referral) throw invalid('Parrainage introuvable ou déjà traité.', 404);
  await GrowthEvent.create({
    name: 'referral.qualified',
    userId: referral.inviteeUserId,
    companyId: referral.companyId || null,
    audience: referral.inviterType === 'merchant' ? 'merchant' : 'user',
    metadata: { referralId: String(referral._id), actorId: actorId ? String(actorId) : null },
  });
  return referral;
}

async function markReferralRewarded(referralId) {
  const referral = await GrowthReferral.findOneAndUpdate(
    { _id: referralId, status: 'qualified' },
    { $set: { status: 'rewarded', rewardedAt: new Date() } },
    { new: true },
  ).lean();
  if (!referral) throw invalid('Parrainage introuvable ou non qualifié.', 404);
  await GrowthEvent.create({
    name: 'referral.rewarded',
    userId: referral.inviteeUserId,
    companyId: referral.companyId || null,
    audience: referral.inviterType === 'merchant' ? 'merchant' : 'user',
    metadata: { referralId: String(referral._id), points: referral.rewardPoints },
  });
  return referral;
}

async function listReferralCodes({ ownerType, ownerId }) {
  const codes = await GrowthReferralCode.find({ ownerType, ownerId }).sort({ createdAt: -1 }).lean();
  const stats = await GrowthReferral.aggregate([
    { $match: { inviterType: ownerType, inviterId: new mongoose.Types.ObjectId(String(ownerId)) } },
    { $group: { _id: '$status', count: { $sum: 1 }, points: { $sum: '$rewardPoints' } } },
  ]);
  const byStatus = Object.fromEntries(stats.map((row) => [row._id, row.count]));
  return {
    codes,
    stats: {
      total: stats.reduce((sum, row) => sum + row.count, 0),
      pending: byStatus.pending || 0,
      qualified: byStatus.qualified || 0,
      rewarded: byStatus.rewarded || 0,
      rejected: byStatus.rejected || 0,
      points: stats.reduce((sum, row) => sum + Number(row.points || 0), 0),
    },
  };
}

async function revokeReferralCode({ codeId, ownerId, ownerType }) {
  if (!mongoose.Types.ObjectId.isValid(String(codeId))) throw invalid('Code invalide.');
  const updated = await GrowthReferralCode.findOneAndUpdate(
    { _id: codeId, ownerId, ownerType },
    { $set: { status: 'revoked' } },
    { new: true },
  ).lean();
  if (!updated) throw invalid('Code d’invitation introuvable.', 404);
  return updated;
}

module.exports = {
  DISPOSABLE_DOMAINS,
  MAX_INVITES_PER_DAY,
  acceptReferral,
  createReferralCode,
  evaluateReferralFraud,
  generateReferralCode,
  hashEmail,
  isValidCode,
  listReferralCodes,
  markReferralRewarded,
  normalizeCode,
  qualifyReferral,
  revokeReferralCode,
};
