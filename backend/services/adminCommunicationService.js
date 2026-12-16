const mongoose = require('mongoose');
const User = require('../models/User');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const AdminCommunicationCampaign = require('../models/AdminCommunicationCampaign');
const { notificationEngine } = require('./notificationEngine');
const { isTypeAllowedByPreferences, resolveNotificationPreferences } = require('../utils/expoPush');
const { MAX_EMAIL_BATCH_SIZE, sendEmailBatch } = require('./emailTransportService');
const { logAuditEvent } = require('./auditLogService');

const MAX_CAMPAIGN_RECIPIENTS = 50000;
const PUSH_CAMPAIGN_BATCH_SIZE = 10;
const CAMPAIGN_LEASE_MS = 2 * 60 * 1000;
const CAMPAIGN_SEGMENTS = new Set(['all', 'users', 'professionals', 'individual']);
const CAMPAIGN_CHANNELS = new Set(['email', 'push']);

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function isEligibleCommunicationRecipient(user, channel) {
  if (!user?._id) return false;
  if (channel === 'email') return isValidEmail(user.email);
  if (channel !== 'push') return false;
  return isTypeAllowedByPreferences(resolveNotificationPreferences(user), 'announcement');
}

function normalizeCommunicationInput(input = {}) {
  const channel = String(input.channel || '').trim().toLowerCase();
  const audience = String(input.audience || '').trim().toLowerCase();
  const title = String(input.title || '').trim();
  const message = String(input.message || '').trim();
  const recipientId = String(input.recipientId || '').trim();
  const mediaUrl = String(input.mediaUrl || '').trim();
  const mediaType = String(input.mediaType || (mediaUrl ? '' : 'none')).trim().toLowerCase();

  if (!CAMPAIGN_CHANNELS.has(channel)) throw Object.assign(new Error('Canal de communication invalide.'), { status: 400 });
  if (!CAMPAIGN_SEGMENTS.has(audience)) throw Object.assign(new Error('Audience invalide.'), { status: 400 });
  if (audience === 'individual' && !mongoose.Types.ObjectId.isValid(recipientId)) {
    throw Object.assign(new Error('Sélectionne un compte destinataire valide.'), { status: 400 });
  }
  if (!title || title.length > 160) throw Object.assign(new Error('Le titre doit contenir entre 1 et 160 caractères.'), { status: 400 });
  if (!message || message.length > 5000) throw Object.assign(new Error('Le message doit contenir entre 1 et 5 000 caractères.'), { status: 400 });
  if (!['none', 'image', 'video'].includes(mediaType) || Boolean(mediaUrl) !== (mediaType !== 'none')) {
    throw Object.assign(new Error('Média de campagne invalide.'), { status: 400 });
  }
  if (mediaUrl.startsWith('/uploads/')) {
    if (!/^\/uploads\/[a-zA-Z0-9._/-]+$/.test(mediaUrl) || mediaUrl.includes('..')) {
      throw Object.assign(new Error('URL du média invalide.'), { status: 400 });
    }
  } else if (mediaUrl) {
    let parsedMediaUrl;
    try { parsedMediaUrl = new URL(mediaUrl); } catch (_) { throw Object.assign(new Error('URL du média invalide.'), { status: 400 }); }
    if (!['http:', 'https:'].includes(parsedMediaUrl.protocol)) throw Object.assign(new Error('URL du média invalide.'), { status: 400 });
  }
  if (channel === 'email' && mediaUrl.startsWith('/uploads/')
    && !(process.env.PUBLIC_API_URL || process.env.ONLINE_PAYMENT_API_BASE_URL)) {
    throw Object.assign(new Error('Configure PUBLIC_API_URL pour envoyer par e-mail un média stocké localement.'), { status: 503 });
  }
  if (channel === 'email' && (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM)) {
    throw Object.assign(new Error('E-mail désactivé : configure RESEND_API_KEY et EMAIL_FROM côté serveur.'), { status: 503 });
  }

  return { channel, audience, title, message, mediaUrl, mediaType, ...(recipientId ? { recipientId } : {}) };
}

async function getProfessionalIds() {
  const [owners, employees] = await Promise.all([
    Company.distinct('ownerId'),
    Employee.distinct('userId', { status: 'active' }),
  ]);
  return [...new Set([...owners, ...employees].filter(Boolean).map(String))]
    .map((id) => new mongoose.Types.ObjectId(id));
}

function buildBaseUserFilter({ audience, recipientId, search }, professionalIds) {
  const conditions = [];
  if (audience === 'individual' && recipientId) conditions.push({ _id: recipientId });
  if (audience === 'professionals') conditions.push({ _id: { $in: professionalIds } });
  if (audience === 'users') conditions.push({ _id: { $nin: professionalIds } });
  const needle = String(search || '').trim().slice(0, 100);
  if (needle) {
    const matcher = new RegExp(escapeRegex(needle), 'i');
    conditions.push({ $or: [{ name: matcher }, { email: matcher }] });
  }
  return conditions.length ? { $and: conditions } : {};
}

async function findCommunicationRecipients(input, { limit = MAX_CAMPAIGN_RECIPIENTS + 1 } = {}) {
  const professionalIds = ['users', 'professionals'].includes(input.audience)
    ? await getProfessionalIds()
    : [];
  const filter = buildBaseUserFilter(input, professionalIds);
  const users = await User.find(filter)
    .select('_id name email expoPushToken expoPushTokens expoPushRegistrations notificationPreferences')
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean();
  return users.filter((user) => isEligibleCommunicationRecipient(user, input.channel));
}

async function getAudiencePreview(input) {
  const normalized = {
    channel: CAMPAIGN_CHANNELS.has(String(input.channel || '').toLowerCase()) ? String(input.channel).toLowerCase() : 'email',
    audience: CAMPAIGN_SEGMENTS.has(String(input.audience || '').toLowerCase()) ? String(input.audience).toLowerCase() : 'all',
    recipientId: String(input.recipientId || '').trim(),
    search: String(input.q || '').trim(),
  };
  if (normalized.audience === 'individual' && !normalized.search && !normalized.recipientId) {
    return { count: null, matches: [] };
  }
  if (normalized.audience === 'individual' && normalized.search && !normalized.recipientId) {
    const matches = await findCommunicationRecipients(normalized, { limit: 20 });
    return {
      count: matches.length,
      matches: matches.map(({ _id, name, email }) => ({ id: String(_id), name, email })),
    };
  }
  const recipients = await findCommunicationRecipients(normalized);
  return {
    count: recipients.length,
    matches: normalized.audience === 'individual'
      ? recipients.slice(0, 1).map(({ _id, name, email }) => ({ id: String(_id), name, email }))
      : [],
  };
}

async function createCommunicationCampaign(input, actorId) {
  const normalized = normalizeCommunicationInput(input);
  const recipients = await findCommunicationRecipients(normalized);
  if (recipients.length > MAX_CAMPAIGN_RECIPIENTS) {
    throw Object.assign(new Error(`Une campagne est limitée à ${MAX_CAMPAIGN_RECIPIENTS.toLocaleString('fr-FR')} comptes.`), { status: 413 });
  }
  if (!recipients.length) throw Object.assign(new Error('Aucun compte ne peut recevoir ce message pour cette audience.'), { status: 400 });

  const campaign = await AdminCommunicationCampaign.create({
    ...normalized,
    recipientIds: recipients.map((recipient) => recipient._id),
    totalRecipients: recipients.length,
    createdBy: actorId,
    status: 'draft',
  });
  return campaign;
}

async function sendPushBatch(campaign, users) {
  const eligibleUsers = users.filter((user) => isEligibleCommunicationRecipient(user, 'push'));
  const skippedCount = users.length - eligibleUsers.length;
  const results = await Promise.allSettled(eligibleUsers.map((receiver) => notificationEngine.notify({
    receiver,
    notification: {
      senderType: 'system',
      senderName: 'GoOn',
      title: campaign.title,
      message: campaign.message,
      ...(campaign.mediaType === 'image' ? { imageUrl: campaign.mediaUrl } : {}),
      metadata: {
        campaignId: String(campaign._id),
        ...(campaign.mediaUrl ? { mediaUrl: campaign.mediaUrl, mediaType: campaign.mediaType } : {}),
      },
      type: 'announcement',
      priority: 'normal',
      read: false,
      status: 'new',
      idempotencyKey: `admin-campaign:${campaign._id}:${receiver._id}`,
    },
    data: {
      campaignId: String(campaign._id),
      type: 'announcement',
      ...(campaign.mediaUrl ? { mediaUrl: campaign.mediaUrl, mediaType: campaign.mediaType } : {}),
      ...(campaign.mediaType === 'image' ? { imageUrl: campaign.mediaUrl } : {}),
    },
  })));
  return results.reduce((totals, result) => {
    if (result.status === 'fulfilled') {
      totals.deliveredCount += 1;
      if (result.value?.deliveryState === 'failed' || result.value?.deliveryUncertain) totals.pushFailedCount += 1;
    }
    else {
      totals.failedCount += 1;
      if (!totals.error) totals.error = result.status === 'rejected'
        ? result.reason?.message || 'Échec de livraison push.'
        : result.value?.errorMessage || 'Échec de livraison push.';
    }
    return totals;
  }, { deliveredCount: 0, failedCount: 0, skippedCount, pushFailedCount: 0, error: '' });
}

async function processCampaignBatch() {
  const now = new Date();
  const interruptedCampaign = await AdminCommunicationCampaign.findOneAndUpdate(
    { status: 'sending', leaseExpiresAt: { $lte: now } },
    {
      $set: {
        status: 'uncertain',
        finishedAt: now,
        leaseExpiresAt: null,
        lastError: 'Traitement interrompu après le début de la livraison. Aucun renvoi automatique n’a été effectué.',
      },
    },
    { new: true, sort: { leaseExpiresAt: 1 } },
  );
  if (interruptedCampaign) return true;

  const campaign = await AdminCommunicationCampaign.findOneAndUpdate(
    { status: 'queued' },
    { $set: { status: 'sending', startedAt: now, leaseExpiresAt: new Date(now.getTime() + CAMPAIGN_LEASE_MS) } },
    { new: true, sort: { createdAt: 1 } },
  );
  if (!campaign) return false;

  const start = campaign.processedRecipients;
  const batchSize = campaign.channel === 'email' ? MAX_EMAIL_BATCH_SIZE : PUSH_CAMPAIGN_BATCH_SIZE;
  const recipientIds = campaign.recipientIds.slice(start, start + batchSize);
  const users = await User.find({ _id: { $in: recipientIds } })
    .select('_id name email expoPushToken expoPushTokens expoPushRegistrations notificationPreferences')
    .lean();
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const batch = recipientIds.map((id) => userById.get(String(id))).filter(Boolean);
  let deliveredCount = 0;
  let failedCount = recipientIds.length - batch.length;
  let skippedCount = 0;
  let pushFailedCount = 0;
  let lastError = failedCount ? 'Un compte destinataire a été supprimé avant le traitement.' : '';

  if (batch.length) {
    try {
      if (campaign.channel === 'email') {
        const result = await sendEmailBatch(batch, {
          subject: campaign.title,
          message: campaign.message,
          mediaUrl: campaign.mediaUrl,
          mediaType: campaign.mediaType,
        });
        deliveredCount += result.sentCount;
        failedCount += result.failedCount;
      } else {
        const result = await sendPushBatch(campaign, batch);
        deliveredCount += result.deliveredCount;
        failedCount += result.failedCount;
        skippedCount += result.skippedCount;
        pushFailedCount += result.pushFailedCount;
        lastError = lastError || result.error;
      }
    } catch (error) {
      failedCount += batch.length;
      lastError = String(error.message || 'Échec de livraison.').slice(0, 500);
    }
  }

  const processedRecipients = start + recipientIds.length;
  const nextDelivered = campaign.deliveredCount + deliveredCount;
  const nextFailed = campaign.failedCount + failedCount;
  const isComplete = processedRecipients >= campaign.totalRecipients;
  const status = isComplete
    ? nextFailed === 0 ? 'completed' : nextDelivered > 0 ? 'partial' : 'failed'
    : 'queued';
  await AdminCommunicationCampaign.updateOne(
    { _id: campaign._id, status: 'sending' },
    {
      $set: {
        processedRecipients,
        deliveredCount: nextDelivered,
        failedCount: nextFailed,
        skippedCount: campaign.skippedCount + skippedCount,
        pushFailedCount: campaign.pushFailedCount + pushFailedCount,
        status,
        leaseExpiresAt: isComplete ? null : new Date(Date.now() + CAMPAIGN_LEASE_MS),
        ...(lastError ? { lastError } : {}),
        ...(isComplete ? { finishedAt: new Date() } : {}),
      },
    },
  );
  if (isComplete) {
    await logAuditEvent(null, {
      scope: 'platform',
      actorId: campaign.createdBy,
      action: 'communication.send',
      entityType: 'communication_campaign',
      entityId: String(campaign._id),
      changedFields: [],
    });
  }
  return true;
}

let workerTimer = null;
let workerBusy = false;

function startAdminCommunicationWorker() {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(async () => {
    if (workerBusy) return;
    workerBusy = true;
    try { await processCampaignBatch(); } catch (error) { console.error('[ADMIN COMMUNICATIONS] Worker failed:', error.message); }
    finally { workerBusy = false; }
  }, 2000);
  workerTimer.unref?.();
  return workerTimer;
}

function stopAdminCommunicationWorker() {
  if (!workerTimer) return;
  clearInterval(workerTimer);
  workerTimer = null;
}

module.exports = {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_SEGMENTS,
  MAX_CAMPAIGN_RECIPIENTS,
  createCommunicationCampaign,
  getAudiencePreview,
  isEligibleCommunicationRecipient,
  normalizeCommunicationInput,
  processCampaignBatch,
  startAdminCommunicationWorker,
  stopAdminCommunicationWorker,
};