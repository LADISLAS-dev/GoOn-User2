const mongoose = require('mongoose');
const MarketingAutomation = require('../models/MarketingAutomation');
const User = require('../models/User');
const { merchantCampaignService } = require('./merchantCampaignService');
const { notificationEngine } = require('./notificationEngine');
const { sendEmailBatch } = require('./emailTransportService');
const { publishIntegrationEventSafe } = require('./integrationEventService');
const { sendSms } = require('./integrationMessagingService');

const TYPES = ['inactive', 'birthday', 'vip', 'abandoned_cart', 'lunch', 'weekend', 'new_customer', 'custom'];
const CHANNELS = ['push', 'email', 'sms'];
const STATUSES = ['draft', 'scheduled', 'approved', 'sending', 'sent', 'cancelled', 'failed'];
const MAX_RECIPIENTS = 1000;

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function normalizeMarketingInput(input = {}, { partial = false } = {}) {
  const output = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
  if (!partial || has('name')) {
    const name = String(input.name || '').trim();
    if (name.length < 2 || name.length > 120) throw invalid('Le nom de l’automatisation doit contenir de 2 à 120 caractères.');
    output.name = name;
  }
  if (!partial || has('type')) {
    const type = String(input.type || 'custom').trim().toLowerCase();
    if (!TYPES.includes(type)) throw invalid('Type d’automatisation invalide.');
    output.type = type;
  }
  if (!partial || has('channel')) {
    const channel = String(input.channel || 'push').trim().toLowerCase();
    if (!CHANNELS.includes(channel)) throw invalid('Canal marketing invalide.');
    output.channel = channel;
  }
  if (!partial || has('audience')) {
    const audience = String(input.audience || 'all').trim().toLowerCase();
    if (!['all', 'new', 'loyal', 'inactive', 'gold', 'platinum', 'rewards'].includes(audience)) throw invalid('Audience invalide.');
    output.audience = audience;
  }
  if (!partial || has('title')) {
    const title = String(input.title || '').trim();
    if (title.length < 2 || title.length > 120) throw invalid('Le titre doit contenir de 2 à 120 caractères.');
    output.title = title;
  }
  if (!partial || has('body')) {
    const body = String(input.body || '').trim();
    if (body.length < 2 || body.length > 2000) throw invalid('Le message doit contenir de 2 à 2 000 caractères.');
    output.body = body;
  }
  if (!partial || has('scheduledAt')) {
    if (input.scheduledAt === null || input.scheduledAt === undefined || input.scheduledAt === '') output.scheduledAt = null;
    else {
      const date = new Date(input.scheduledAt);
      if (!Number.isFinite(date.getTime())) throw invalid('Date de programmation invalide.');
      output.scheduledAt = date;
    }
  }
  return output;
}

async function loadAudience({ companyId, audience }) {
  const preview = await merchantCampaignService.estimateAudience({ companyId, audience });
  return preview.users.slice(0, MAX_RECIPIENTS);
}

async function createAutomation({ companyId, actorId, input = {} }) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
  const fields = normalizeMarketingInput(input);
  const audience = await loadAudience({ companyId, audience: fields.audience });
  const record = await MarketingAutomation.create({
    ...fields,
    companyId,
    createdBy: actorId,
    updatedBy: actorId,
    status: 'draft',
    stats: { targeted: audience.length, sent: 0, failed: 0, opened: 0, clicked: 0 },
  });
  return record.toObject ? record.toObject() : record;
}

async function updateAutomation({ companyId, automationId, actorId, input = {} }) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId)) || !mongoose.Types.ObjectId.isValid(String(automationId))) throw invalid('Identifiant invalide.');
  const existing = await MarketingAutomation.findOne({ _id: automationId, companyId }).lean();
  if (!existing) throw invalid('Automatisation introuvable.', 404);
  if (['sending', 'sent', 'cancelled'].includes(existing.status)) throw invalid('Cette automatisation ne peut plus être modifiée.', 409);
  const fields = normalizeMarketingInput(input, { partial: true });
  const audience = fields.audience && fields.audience !== existing.audience
    ? await loadAudience({ companyId, audience: fields.audience })
    : null;
  const updated = await MarketingAutomation.findOneAndUpdate(
    { _id: automationId, companyId },
    { $set: { ...fields, updatedBy: actorId, status: 'draft', approvedAt: null, approvedBy: null, ...(audience ? { 'stats.targeted': audience.length } : {}) } },
    { new: true, runValidators: true },
  ).lean();
  return updated;
}

async function approveAutomation({ companyId, automationId, actorId }) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId)) || !mongoose.Types.ObjectId.isValid(String(automationId))) throw invalid('Identifiant invalide.');
  const existing = await MarketingAutomation.findOne({ _id: automationId, companyId }).lean();
  if (!existing) throw invalid('Automatisation introuvable.', 404);
  if (!['draft', 'scheduled', 'approved'].includes(existing.status)) throw invalid('Cette automatisation ne peut pas être approuvée.', 409);
  const status = existing.scheduledAt && existing.scheduledAt > new Date() ? 'scheduled' : 'approved';
  const updated = await MarketingAutomation.findOneAndUpdate(
    { _id: automationId, companyId },
    { $set: { status, approvedAt: new Date(), approvedBy: actorId, updatedBy: actorId } },
    { new: true },
  ).lean();
  return updated;
}

async function cancelAutomation({ companyId, automationId, actorId }) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId)) || !mongoose.Types.ObjectId.isValid(String(automationId))) throw invalid('Identifiant invalide.');
  const updated = await MarketingAutomation.findOneAndUpdate(
    { _id: automationId, companyId, status: { $in: ['draft', 'scheduled', 'approved'] } },
    { $set: { status: 'cancelled', updatedBy: actorId } },
    { new: true },
  ).lean();
  if (!updated) throw invalid('Automatisation introuvable ou déjà envoyée.', 404);
  return updated;
}

async function sendAutomation({ companyId, automationId, actorId, transport = {} }) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId)) || !mongoose.Types.ObjectId.isValid(String(automationId))) throw invalid('Identifiant invalide.');
  const claimed = await MarketingAutomation.findOneAndUpdate(
    { _id: automationId, companyId, status: { $in: ['scheduled', 'approved'] }, approvedAt: { $ne: null } },
    { $set: { status: 'sending', lastSentAt: new Date() } },
    { new: true },
  );
  if (!claimed) throw invalid('La campagne doit être approuvée avant tout envoi.', 409);
  try {
  const audience = await loadAudience({ companyId, audience: claimed.audience });
  const users = audience.length
    ? await User.find({ _id: { $in: audience.map((row) => row.userId) } }).select('_id name email phone expoPushToken expoPushTokens expoPushRegistrations notificationPreferences').lean()
    : [];
  let sent = 0;
  let failed = 0;
  let firstError = '';
  if (claimed.channel === 'sms') {
    const sender = transport.sendSms || sendSms;
    const recipients = users.filter((user) => user.phone);
    for (const user of recipients) {
      try {
        await sender({
          companyId,
          to: user.phone,
          body: claimed.body,
          template: 'campaign',
          data: { message: claimed.body, name: user.name },
          consentRequired: true,
          provider: transport.smsProvider,
        });
        sent += 1;
      } catch (error) {
        failed += 1;
        if (!firstError) firstError = String(error?.message || 'Envoi SMS impossible. Vérifiez l’opt-in et le fournisseur.').slice(0, 500);
      }
    }
  } else if (claimed.channel === 'email') {
    const sender = transport.sendEmailBatch || sendEmailBatch;
    const recipients = users.filter((user) => user.email).map((user) => ({ email: user.email, name: user.name }));
    for (let index = 0; index < recipients.length; index += 100) {
      try {
        const result = await sender(recipients.slice(index, index + 100), { subject: claimed.title, message: claimed.body });
        sent += Number(result?.sentCount || 0);
        failed += Number(result?.failedCount || 0);
      } catch (error) {
        failed += recipients.slice(index, index + 100).length;
        if (!firstError) firstError = String(error?.message || 'Envoi e-mail impossible').slice(0, 500);
      }
    }
  } else {
    const notify = transport.notify || notificationEngine.notify.bind(notificationEngine);
    for (const user of users) {
      try {
        await notify({
          receiver: user,
          notification: {
            title: claimed.title,
            message: claimed.body,
            type: 'campaign',
            priority: 'normal',
            metadata: { companyId: String(companyId), automationId: String(automationId), type: claimed.type },
          },
          data: { companyId: String(companyId), automationId: String(automationId), deepLink: `goon://business/${companyId}` },
        });
        sent += 1;
      } catch (error) {
        failed += 1;
        if (!firstError) firstError = String(error?.message || 'Envoi push impossible').slice(0, 500);
      }
    }
  }
  const status = failed > 0 && sent === 0 ? 'failed' : 'sent';
  const updated = await MarketingAutomation.findOneAndUpdate(
    { _id: automationId, companyId },
    { $set: { status, updatedBy: actorId, stats: { targeted: audience.length, sent, failed, opened: 0, clicked: 0 }, lastError: firstError } },
    { new: true },
  ).lean();
  void publishIntegrationEventSafe({
    companyId,
    eventType: 'campaign.sent',
    idempotencyKey: `campaign.sent:${automationId}:${updated.lastSentAt ? new Date(updated.lastSentAt).getTime() : Date.now()}`,
    source: 'growth-marketing',
    data: {
      campaign_id: String(automationId), name: updated.name, channel: updated.channel,
      status, targeted: audience.length, sent, failed, sent_at: new Date().toISOString(),
    },
  });
  return { automation: updated, sent, failed, targeted: audience.length };
  } catch (error) {
    // A failed audience load or unexpected crash must not leave the campaign stuck in sending.
    await MarketingAutomation.updateOne(
      { _id: automationId, companyId, status: 'sending' },
      { $set: { status: 'failed', lastError: String(error?.message || 'Envoi impossible').slice(0, 500), updatedBy: actorId } },
    ).catch(() => {});
    throw error;
  }
}

async function processDueAutomations({ now = new Date(), limit = 5 } = {}) {
  // Recover campaigns abandoned by a crashed or restarted worker.
  await MarketingAutomation.updateMany(
    { status: 'sending', lastSentAt: { $lte: new Date(now.getTime() - 15 * 60 * 1000) } },
    { $set: { status: 'failed', lastError: 'Envoi interrompu; campagne à relancer.' } },
  ).catch(() => {});
  const due = await MarketingAutomation.find({ status: 'scheduled', approvedAt: { $ne: null }, scheduledAt: { $lte: now } })
    .sort({ scheduledAt: 1 }).limit(Math.max(1, Math.min(20, limit))).lean();
  let sent = 0;
  let failed = 0;
  for (const row of due) {
    try {
      await sendAutomation({ companyId: row.companyId, automationId: row._id, actorId: row.approvedBy });
      sent += 1;
    } catch { failed += 1; }
  }
  return { processed: due.length, sent, failed };
}

async function listAutomations({ companyId, status = '' }) {
  const filter = { companyId };
  if (STATUSES.includes(String(status))) filter.status = status;
  const rows = await MarketingAutomation.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  return rows;
}

function startMarketingAutomationWorker({ intervalMs = 60000 } = {}) {
  const timer = setInterval(() => {
    processDueAutomations().catch(() => {});
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}

module.exports = {
  CHANNELS,
  MAX_RECIPIENTS,
  STATUSES,
  TYPES,
  approveAutomation,
  cancelAutomation,
  createAutomation,
  listAutomations,
  normalizeMarketingInput,
  processDueAutomations,
  sendAutomation,
  startMarketingAutomationWorker,
  updateAutomation,
};
