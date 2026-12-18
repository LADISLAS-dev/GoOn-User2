const crypto = require('crypto');
const mongoose = require('mongoose');
const GrowthReferralCode = require('../models/GrowthReferralCode');
const GrowthReferral = require('../models/GrowthReferral');
const GrowthEvent = require('../models/GrowthEvent');
const User = require('../models/User');
const {
  REFERRAL_CURRENCY,
  countryNameFor,
  getReferralWalletSummary,
  normalizeCountryCode,
  normalizeTimezone,
} = require('./growthReferralRewardService');
const { getReferralSettings } = require('./referralSettingsService');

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

function hashIdentifier(value = '') {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return '';
  const salt = String(process.env.DELETED_ACCOUNT_EMAIL_SALT || 'goon-referral-anti-fraud-salt');
  return crypto.createHash('sha256').update(`${salt}:${normalized}`).digest('hex');
}

function normalizePhone(value = '') {
  return String(value || '').replace(/[^0-9+]/g, '');
}

function evaluateReferralFraud({
  inviterId,
  inviteeUserId,
  inviteeEmail = '',
  recentInvites = 0,
  maxUses = 10,
  uses = 0,
  sameIp = false,
  sameDevice = false,
  samePhone = false,
  unverified = false,
  maxInvitesPerDay = MAX_INVITES_PER_DAY,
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
  if (Number(recentInvites) >= Number(maxInvitesPerDay || MAX_INVITES_PER_DAY)) {
    flags.push('daily_limit');
    score += 40;
  }
  if (Number(uses) >= Number(maxUses)) {
    flags.push('code_limit');
    score += 100;
  }
  if (sameIp) {
    flags.push('same_network');
    score += 40;
  }
  if (sameDevice) {
    flags.push('same_device');
    score += 60;
  }
  if (samePhone) {
    flags.push('same_phone');
    score += 100;
  }
  if (unverified) {
    flags.push('unverified_account');
    score += 50;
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

async function acceptReferral({ code, inviteeUserId, inviteeEmail = '', ip = '', country = '', timezone = '', deviceId = '', userAgent = '', inviteeVerified = true } = {}) {
  const normalized = normalizeCode(code);
  if (!isValidCode(normalized)) throw invalid('Code d’invitation invalide.');
  if (!mongoose.Types.ObjectId.isValid(String(inviteeUserId))) throw invalid('Compte invité invalide.');
  const referralCode = await GrowthReferralCode.findOne({ code: normalized });
  if (!referralCode || referralCode.status !== 'active') throw invalid('Code d’invitation introuvable ou inactif.', 404);
  if (referralCode.expiresAt && referralCode.expiresAt < new Date()) throw invalid('Ce code d’invitation a expiré.', 410);
  if (String(referralCode.ownerId) === String(inviteeUserId)) throw invalid('Vous ne pouvez pas utiliser votre propre code.', 409);
  const existing = await GrowthReferral.findOne({ codeId: referralCode._id, inviteeUserId }).select('_id status').lean();
  if (existing) throw invalid('Ce code a déjà été utilisé par ce compte.', 409);

  const settings = await getReferralSettings();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentInvites = await GrowthReferral.countDocuments({
    inviterId: referralCode.ownerId,
    createdAt: { $gte: since },
  });
  if (recentInvites >= settings.maxInvitesPerDay) {
    throw invalid(`Limite quotidienne de ${settings.maxInvitesPerDay} parrainages atteinte pour ce parrain.`, 429);
  }

  const [inviterUser, inviteeUser] = await Promise.all([
    User.findById(referralCode.ownerId).select('_id phone lastDeviceIdHash lastIpHash').lean(),
    User.findById(inviteeUserId).select('_id phone lastDeviceIdHash lastIpHash').lean(),
  ]);
  const ipHash = hashIdentifier(ip);
  const deviceIdHash = hashIdentifier(deviceId);
  const samePhone = Boolean(
    inviterUser?.phone && inviteeUser?.phone
    && normalizePhone(inviterUser.phone) === normalizePhone(inviteeUser.phone),
  );
  let sameIp = Boolean(ipHash && inviterUser?.lastIpHash && inviterUser.lastIpHash === ipHash);
  let sameDevice = Boolean(deviceIdHash && inviterUser?.lastDeviceIdHash && inviterUser.lastDeviceIdHash === deviceIdHash);
  if (ipHash || deviceIdHash) {
    const or = [];
    if (ipHash) or.push({ ipHash });
    if (deviceIdHash) or.push({ deviceIdHash });
    const prior = await GrowthReferral.findOne({ inviterId: referralCode.ownerId, $or: or })
      .select('ipHash deviceIdHash')
      .lean();
    if (prior) {
      if (ipHash && prior.ipHash === ipHash) sameIp = true;
      if (deviceIdHash && prior.deviceIdHash === deviceIdHash) sameDevice = true;
    }
  }
  const fraud = evaluateReferralFraud({
    inviterId: referralCode.ownerId,
    inviteeUserId,
    inviteeEmail,
    recentInvites,
    maxUses: referralCode.maxUses,
    uses: referralCode.uses,
    sameIp,
    sameDevice,
    samePhone,
    unverified: settings.requireVerifiedAccount && inviteeVerified === false,
    maxInvitesPerDay: settings.maxInvitesPerDay,
  });
  if (fraud.blocked) throw invalid('Ce parrainage ne peut pas être validé automatiquement.', 409);

  const claimed = await GrowthReferralCode.findOneAndUpdate(
    { _id: referralCode._id, status: 'active', $expr: { $lt: ['$uses', '$maxUses'] } },
    { $inc: { uses: 1 }, $set: { lastUsedAt: new Date() } },
    { new: true },
  );
  if (!claimed) throw invalid('Ce code a atteint sa limite d’utilisation.', 409);

  try {
    const countryCode = normalizeCountryCode(country);
    const safeTimezone = normalizeTimezone(timezone);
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
      rewardAmountMinor: settings.rewardAmountMinor,
      currency: settings.currency || REFERRAL_CURRENCY,
      countryCode,
      countryName: countryNameFor(countryCode),
      timezone: safeTimezone,
      ipHash,
      deviceIdHash,
      metadata: {
        ip: String(ip || '').slice(0, 80),
        countryCode,
        timezone: safeTimezone,
        deviceIdHash,
        userAgent: String(userAgent || '').slice(0, 180),
        inviteeVerified: inviteeVerified !== false,
        verifiedRequired: settings.requireVerifiedAccount,
        rewardTrigger: 'invitee_first_use',
      },
    });
    await GrowthEvent.create({
      name: 'referral.accepted',
      userId: inviteeUserId,
      companyId: referralCode.companyId || null,
      audience: referralCode.ownerType === 'merchant' ? 'merchant' : 'user',
      metadata: { code: normalized, fraudScore: fraud.score, flags: fraud.flags, countryCode },
    });

    const accepted = referral.toObject ? referral.toObject() : referral;
    // The reward is credited automatically when the verified invitee connects and uses the app.
    return accepted;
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
  const ownerObjectId = new mongoose.Types.ObjectId(String(ownerId));
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [stats, wallet, settings, referralDocs, todayInvites] = await Promise.all([
    GrowthReferral.aggregate([
      { $match: { inviterType: ownerType, inviterId: ownerObjectId } },
      { $group: { _id: '$status', count: { $sum: 1 }, points: { $sum: '$rewardPoints' } } },
    ]),
    getReferralWalletSummary(ownerId),
    getReferralSettings(),
    GrowthReferral.find({ inviterType: ownerType, inviterId: ownerId }).sort({ createdAt: -1 }).limit(100).lean(),
    GrowthReferral.countDocuments({ inviterType: ownerType, inviterId: ownerId, createdAt: { $gte: since } }),
  ]);
  const byStatus = Object.fromEntries(stats.map((row) => [row._id, row.count]));
  const inviteeIds = [...new Set(referralDocs.map((row) => String(row.inviteeUserId || '')).filter(Boolean))];
  const inviteeDocs = inviteeIds.length
    ? await User.find({ _id: { $in: inviteeIds } }).select('_id name lastActiveAt').lean()
    : [];
  const inviteesById = new Map(inviteeDocs.map((user) => [String(user._id), user]));
  const referrals = referralDocs.map((row) => {
    const invitee = inviteesById.get(String(row.inviteeUserId));
    const rawName = String(invitee?.name || '').trim();
    const friendName = rawName ? rawName.split(/\s+/)[0].slice(0, 40) : '';
    const flags = Array.isArray(row.fraudFlags) ? row.fraudFlags : [];
    return {
      _id: row._id,
      code: row.code,
      friendName,
      status: row.status,
      fraudFlags: flags,
      rewardAmountMinor: Number(row.rewardAmountMinor ?? settings.rewardAmountMinor),
      currency: row.currency || settings.currency || REFERRAL_CURRENCY,
      acceptedAt: row.createdAt,
      inviteeVerified: row.metadata?.inviteeVerified !== false && !flags.includes('unverified_account'),
      inviteeConnected: Boolean(invitee?.lastActiveAt),
      inviteeUsedApp: Boolean(row.inviteeFirstUsedAt || Number(row.inviteeUsageCount || 0) > 0),
      inviteeFirstUsedAt: row.inviteeFirstUsedAt || null,
      inviteeUsageCount: Number(row.inviteeUsageCount || 0),
      rewardedAt: row.rewardedAt || null,
      rejectionReason: row.rejectionReason || '',
      countryCode: row.countryCode || '',
      countryName: row.countryName || '',
    };
  });
  const pendingRewardMinor = referrals
    .filter((item) => ['pending', 'qualified'].includes(item.status))
    .reduce((sum, item) => sum + Number(item.rewardAmountMinor || 0), 0);
  return {
    codes,
    referrals,
    stats: {
      total: stats.reduce((sum, row) => sum + row.count, 0),
      pending: byStatus.pending || 0,
      qualified: byStatus.qualified || 0,
      rewarded: byStatus.rewarded || 0,
      rejected: byStatus.rejected || 0,
      points: stats.reduce((sum, row) => sum + Number(row.points || 0), 0),
      used: referrals.filter((item) => item.inviteeUsedApp).length,
      connected: referrals.filter((item) => item.inviteeConnected).length,
      pendingRewardMinor,
      rewardAmountMinor: settings.rewardAmountMinor,
      minPayoutMinor: settings.minPayoutMinor,
      maxInvitesPerDay: settings.maxInvitesPerDay,
      todayInvites,
      remainingToday: Math.max(0, settings.maxInvitesPerDay - todayInvites),
      requireVerifiedAccount: settings.requireVerifiedAccount,
      currency: settings.currency || REFERRAL_CURRENCY,
      wallet,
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
