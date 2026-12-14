const mongoose = require('mongoose');
const MerchantCampaign = require('../models/MerchantCampaign');
const Customer = require('../models/Customer');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const { notificationEngine } = require('./notificationEngine');

const AUDIENCES = ['all', 'new', 'loyal', 'inactive', 'gold', 'platinum', 'rewards'];
const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'sending', 'sent', 'cancelled'];
const MAX_AUDIENCE_CUSTOMERS = 5000;
const MAX_RECIPIENTS = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function validationError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizePagination(page, limit) {
  const parsedPage = Number.parseInt(page, 10);
  const parsedLimit = Number.parseInt(limit, 10);
  return {
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    limit: Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 25,
  };
}

function normalizeDate(value, label) {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw validationError(`${label} est invalide.`);
  return date;
}

function normalizeText(value, label, { min = 2, max = 500 } = {}) {
  const text = String(value ?? '').trim();
  if (text.length < min || text.length > max) {
    throw validationError(`${label} doit contenir de ${min} à ${max} caractères.`);
  }
  return text;
}

function normalizeCampaignInput(input = {}, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw validationError('Les informations de la campagne sont invalides.');
  }
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
  const output = {};

  if (!partial || has('name')) output.name = normalizeText(input.name, 'Le nom', { min: 2, max: 120 });
  if (!partial || has('messageTitle')) output.messageTitle = normalizeText(input.messageTitle, 'Le titre du message', { min: 2, max: 80 });
  if (!partial || has('messageBody')) output.messageBody = normalizeText(input.messageBody, 'Le message', { min: 2, max: 500 });

  if (!partial || has('audience')) {
    output.audience = String(input.audience || 'all').trim().toLowerCase();
    if (!AUDIENCES.includes(output.audience)) throw validationError('Audience de campagne invalide.');
  }

  if (!partial || has('scheduledAt')) output.scheduledAt = normalizeDate(input.scheduledAt, 'La date de programmation');

  if (!partial || has('durationDays')) {
    const days = input.durationDays === undefined || input.durationDays === '' ? 1 : Number(input.durationDays);
    if (!Number.isSafeInteger(days) || days < 1 || days > 30) throw validationError('La durée doit être comprise entre 1 et 30 jours.');
    output.durationDays = days;
  }

  if (!partial || has('budgetMinor')) {
    const budget = input.budgetMinor === undefined || input.budgetMinor === '' ? 0 : Number(input.budgetMinor);
    if (!Number.isSafeInteger(budget) || budget < 0) throw validationError('Le budget doit être un montant positif en centimes.');
    output.budgetMinor = budget;
  }

  if (!partial || has('currency')) {
    output.currency = String(input.currency || 'USD').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(output.currency)) throw validationError('La devise est invalide.');
  }

  return output;
}

function resolveCampaignStatus({ scheduledAt, status = 'draft' }, now = new Date()) {
  if (status === 'scheduled') return 'scheduled';
  if (scheduledAt && new Date(scheduledAt).getTime() > new Date(now).getTime()) return 'scheduled';
  return 'draft';
}

function buildCustomerStats({ customerRows, orderRows, appointmentRows, userByEmail, pointsByUserId, rewardsUserIds, now = new Date() }) {
  const nowDate = new Date(now);
  const customerIdByUserId = new Map();
  for (const customer of customerRows) {
    const user = userByEmail.get(normalizeEmail(customer.email));
    if (user) customerIdByUserId.set(String(user._id), String(customer._id));
  }
  const customerIdByEmail = new Map();
  for (const customer of customerRows) {
    const email = normalizeEmail(customer.email);
    if (email) customerIdByEmail.set(email, String(customer._id));
  }

  const stats = new Map();
  for (const customer of customerRows) {
    stats.set(String(customer._id), {
      customer,
      userId: null,
      ordersCount: 0,
      paidOrdersCount: 0,
      appointmentsCount: 0,
      lastOrderAt: null,
      lastAppointmentAt: null,
      points: 0,
      hasRewards: false,
    });
  }

  for (const order of Array.isArray(orderRows) ? orderRows : []) {
    const customerId = order?.customerId
      ? String(order.customerId)
      : customerIdByEmail.get(normalizeEmail(order?.customer?.email));
    const row = customerId ? stats.get(customerId) : null;
    if (!row) continue;
    if (String(order.status || '') === 'cancelled') continue;
    row.ordersCount += 1;
    if (['paid', 'partially_paid'].includes(String(order.paymentStatus || ''))) row.paidOrdersCount += 1;
    const createdAt = order.createdAt ? new Date(order.createdAt) : null;
    if (createdAt && Number.isFinite(createdAt.getTime()) && (!row.lastOrderAt || createdAt > row.lastOrderAt)) {
      row.lastOrderAt = createdAt;
    }
  }

  for (const appointment of Array.isArray(appointmentRows) ? appointmentRows : []) {
    const customerId = appointment?.senderId ? customerIdByUserId.get(String(appointment.senderId)) : null;
    const row = customerId ? stats.get(customerId) : null;
    if (!row) continue;
    if (String(appointment.status || '') === 'cancelled') continue;
    row.appointmentsCount += 1;
    const createdAt = appointment.createdAt ? new Date(appointment.createdAt) : null;
    if (createdAt && Number.isFinite(createdAt.getTime()) && (!row.lastAppointmentAt || createdAt > row.lastAppointmentAt)) {
      row.lastAppointmentAt = createdAt;
    }
  }

  for (const row of stats.values()) {
    const user = userByEmail.get(normalizeEmail(row.customer.email));
    row.userId = user?._id || null;
    row.user = user || null;
    row.points = Number(pointsByUserId.get(String(row.userId)) || 0);
    row.hasRewards = Boolean(row.userId && rewardsUserIds.has(String(row.userId)));
    const lastActivity = row.lastOrderAt && row.lastAppointmentAt
      ? (row.lastOrderAt > row.lastAppointmentAt ? row.lastOrderAt : row.lastAppointmentAt)
      : row.lastOrderAt || row.lastAppointmentAt;
    row.lastActivityAt = lastActivity;
    row.monthlyCutoff = new Date(nowDate.getTime() - 30 * DAY_MS);
    row.inactiveCutoff = new Date(nowDate.getTime() - 90 * DAY_MS);
  }

  return [...stats.values()];
}

function matchesAudience(row, audience) {
  const hasContact = Boolean(normalizeEmail(row.customer.email) || String(row.customer.phone || '').trim());
  switch (audience) {
    case 'new': return hasContact && Boolean(row.customer.createdAt) && new Date(row.customer.createdAt) >= row.monthlyCutoff;
    case 'loyal': return hasContact && (row.paidOrdersCount >= 2 || row.appointmentsCount >= 2);
    case 'inactive': return hasContact && Boolean(row.lastActivityAt) && row.lastActivityAt < row.inactiveCutoff;
    case 'gold': return hasContact && row.points >= 2000 && row.points < 5000;
    case 'platinum': return hasContact && row.points >= 5000;
    case 'rewards': return hasContact && row.hasRewards;
    case 'all':
    default: return hasContact;
  }
}

function toAudienceUser(row) {
  return {
    customerId: String(row.customer._id),
    userId: String(row.userId),
    name: String(row.customer.name || row.user?.name || ''),
    email: normalizeEmail(row.customer.email) || String(row.user?.email || ''),
  };
}

function createMerchantCampaignService({
  campaigns = MerchantCampaign,
  customers = Customer,
  salesOrders = SalesOrder,
  appointments = Appointment,
  users = User,
  loyaltyAccounts = LoyaltyAccount,
  rewardsAccounts = GoOnRewardsAccount,
  notifications = notificationEngine,
  now = () => new Date(),
} = {}) {
  async function loadAudienceContext({ companyId }) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw validationError('Identifiant d’entreprise invalide.');
    const companyObjectId = new mongoose.Types.ObjectId(String(companyId));
    const nowDate = new Date(now());
    const since = new Date(nowDate.getTime() - 365 * DAY_MS);

    const [customerRows, orderRows, appointmentRows, loyaltyRows] = await Promise.all([
      customers.find({ companyId: companyObjectId })
        .select('_id name email phone status createdAt')
        .limit(MAX_AUDIENCE_CUSTOMERS)
        .lean(),
      salesOrders.find({ companyId: companyObjectId, createdAt: { $gte: since } })
        .select('customerId customer email paidMinor paymentStatus status createdAt')
        .limit(MAX_AUDIENCE_CUSTOMERS)
        .lean(),
      appointments.find({ companyId: companyObjectId, createdAt: { $gte: since } })
        .select('senderId status createdAt')
        .limit(MAX_AUDIENCE_CUSTOMERS)
        .lean(),
      loyaltyAccounts.find({ companyId: companyObjectId })
        .select('userId pointsBalance')
        .lean(),
    ]);

    const safeCustomers = Array.isArray(customerRows) ? customerRows : [];
    const emails = [...new Set(safeCustomers.map((customer) => normalizeEmail(customer.email)).filter(Boolean))];
    const userRows = emails.length
      ? await users.find({ email: { $in: emails } }).select('_id name email').lean()
      : [];
    const userByEmail = new Map();
    for (const user of Array.isArray(userRows) ? userRows : []) {
      const email = normalizeEmail(user.email);
      if (email) userByEmail.set(email, user);
    }

    const pointsByUserId = new Map();
    for (const account of Array.isArray(loyaltyRows) ? loyaltyRows : []) {
      const key = String(account.userId);
      pointsByUserId.set(key, (pointsByUserId.get(key) || 0) + Number(account.pointsBalance || 0));
    }

    const linkedUserIds = [...new Set(safeCustomers
      .map((customer) => userByEmail.get(normalizeEmail(customer.email))?._id)
      .filter(Boolean)
      .map(String))];
    const rewardRows = linkedUserIds.length
      ? await rewardsAccounts.find({ userId: { $in: linkedUserIds } }).select('userId').lean()
      : [];
    const rewardsUserIds = new Set((Array.isArray(rewardRows) ? rewardRows : []).map((row) => String(row.userId)));

    const rows = buildCustomerStats({
      customerRows: safeCustomers,
      orderRows,
      appointmentRows,
      userByEmail,
      pointsByUserId,
      rewardsUserIds,
      now: nowDate,
    });

    return { rows, nowDate };
  }

  function selectAudience(rows, audience) {
    const matching = rows.filter((row) => matchesAudience(row, audience));
    const reachable = matching.filter((row) => row.userId);
    return {
      audience,
      total: matching.length,
      reachable: reachable.length,
      users: reachable.map(toAudienceUser),
    };
  }

  async function estimateAudience({ companyId, audience = 'all' }) {
    const key = String(audience || 'all').trim().toLowerCase();
    if (!AUDIENCES.includes(key)) throw validationError('Audience de campagne invalide.');
    const { rows } = await loadAudienceContext({ companyId });
    return selectAudience(rows, key);
  }

  async function previewCampaign({ companyId, audience = 'all' }) {
    const key = String(audience || 'all').trim().toLowerCase();
    if (!AUDIENCES.includes(key)) throw validationError('Audience de campagne invalide.');
    const { rows } = await loadAudienceContext({ companyId });
    const selected = selectAudience(rows, key);
    const segments = {};
    for (const item of AUDIENCES) segments[item] = selectAudience(rows, item).reachable;
    return {
      audience: key,
      total: selected.total,
      reachable: selected.reachable,
      audienceSize: selected.reachable,
      sample: selected.users.slice(0, 5).map((user) => ({ name: user.name, email: user.email })),
      segments,
    };
  }

  async function createCampaign({ companyId, actorId, input = {} }) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw validationError('Identifiant d’entreprise invalide.');
    const fields = normalizeCampaignInput(input);
    const nowDate = new Date(now());
    const status = resolveCampaignStatus({ scheduledAt: fields.scheduledAt, status: input.status }, nowDate);
    const audience = await estimateAudience({ companyId, audience: fields.audience });
    const campaign = await campaigns.create({
      ...fields,
      companyId: new mongoose.Types.ObjectId(String(companyId)),
      createdBy: actorId,
      updatedBy: actorId,
      status,
      stats: { targeted: audience.reachable, sent: 0, failed: 0 },
    });
    return campaign;
  }

  async function updateCampaign({ companyId, campaignId, input = {}, actorId = null }) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId)) || !mongoose.Types.ObjectId.isValid(String(campaignId))) {
      throw validationError('Identifiant de campagne invalide.');
    }
    const existing = await campaigns.findOne({ _id: campaignId, companyId }).lean();
    if (!existing) throw validationError('Campagne introuvable.', 404);
    if (['sending', 'sent', 'cancelled'].includes(String(existing.status))) {
      throw validationError('Cette campagne ne peut plus être modifiée.', 409);
    }
    const fields = normalizeCampaignInput(input, { partial: true });
    const scheduledAt = Object.prototype.hasOwnProperty.call(fields, 'scheduledAt') ? fields.scheduledAt : existing.scheduledAt;
    const status = resolveCampaignStatus({ scheduledAt, status: input.status || existing.status }, new Date(now()));
    const stats = { ...(existing.stats || {}) };
    if (fields.audience && fields.audience !== existing.audience) {
      const audience = await estimateAudience({ companyId, audience: fields.audience });
      stats.targeted = audience.reachable;
    }
    const updated = await campaigns.findOneAndUpdate(
      { _id: campaignId, companyId },
      { $set: { ...fields, status, stats, updatedBy: actorId } },
      { new: true, runValidators: true },
    ).lean();
    return updated || { ...existing, ...fields, status, stats };
  }

  async function cancelCampaign({ companyId, campaignId, actorId = null }) {
    const updated = await campaigns.findOneAndUpdate(
      { _id: campaignId, companyId, status: { $in: ['draft', 'scheduled'] } },
      { $set: { status: 'cancelled', updatedBy: actorId } },
      { new: true },
    ).lean();
    if (!updated) {
      const existing = await campaigns.findOne({ _id: campaignId, companyId }).select('_id status').lean();
      if (!existing) throw validationError('Campagne introuvable.', 404);
      throw validationError('Cette campagne ne peut plus être annulée.', 409);
    }
    return updated;
  }

  async function sendCampaign({ companyId, campaignId, actorId = null }) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId)) || !mongoose.Types.ObjectId.isValid(String(campaignId))) {
      throw validationError('Identifiant de campagne invalide.');
    }
    const existing = await campaigns.findOne({ _id: campaignId, companyId }).lean();
    if (!existing) throw validationError('Campagne introuvable.', 404);
    if (['sending', 'sent', 'cancelled'].includes(String(existing.status))) {
      throw validationError('Cette campagne a déjà été envoyée ou annulée.', 409);
    }
    const claimed = await campaigns.findOneAndUpdate(
      { _id: campaignId, companyId, status: { $in: ['draft', 'scheduled'] } },
      { $set: { status: 'sending', updatedBy: actorId } },
      { new: true },
    );
    if (!claimed) throw validationError('Cette campagne est déjà en cours d’envoi.', 409);

    const audience = await estimateAudience({ companyId, audience: existing.audience || 'all' });
    const recipients = audience.users.slice(0, MAX_RECIPIENTS);
    let sent = 0;
    let failed = 0;
    let firstError = '';
    for (const recipient of recipients) {
      try {
        await notifications.notify({
          receiver: { _id: recipient.userId },
          notification: {
            title: existing.messageTitle,
            message: existing.messageBody,
            type: 'campaign',
            priority: 'normal',
            metadata: { companyId: String(companyId), campaignId: String(campaignId) },
          },
          data: { companyId: String(companyId), campaignId: String(campaignId), deepLink: `goon://business/${companyId}` },
        });
        sent += 1;
      } catch (error) {
        failed += 1;
        if (!firstError) firstError = String(error?.message || 'Envoi impossible').slice(0, 500);
      }
    }

    const updated = await campaigns.findByIdAndUpdate(
      campaignId,
      {
        $set: {
          status: 'sent',
          stats: { targeted: audience.reachable, sent, failed },
          sentAt: new Date(now()),
          lastError: firstError,
        },
      },
      { new: true },
    ).lean();
    return {
      campaign: updated || { ...existing, status: 'sent', stats: { targeted: audience.reachable, sent, failed } },
      targeted: audience.reachable,
      sent,
      failed,
    };
  }

  async function processDueCampaigns({ now: dueNow = new Date(), limit = 5 } = {}) {
    const due = await campaigns.find({ status: 'scheduled', scheduledAt: { $lte: dueNow } })
      .sort({ scheduledAt: 1 })
      .limit(Math.max(1, Math.min(20, Number(limit) || 5)))
      .lean();
    let sent = 0;
    let failed = 0;
    for (const campaign of Array.isArray(due) ? due : []) {
      try {
        await sendCampaign({ companyId: campaign.companyId, campaignId: campaign._id, actorId: campaign.createdBy });
        sent += 1;
      } catch {
        failed += 1;
      }
    }
    return { processed: (Array.isArray(due) ? due.length : 0), sent, failed };
  }

  async function listCampaigns({ companyId, status = '', q = '', page, limit }) {
    const { page: safePage, limit: safeLimit } = normalizePagination(page, limit);
    const filter = { companyId };
    if (CAMPAIGN_STATUSES.includes(String(status))) filter.status = status;
    const query = String(q || '').trim().slice(0, 100);
    if (query) filter.name = new RegExp(escapeRegex(query), 'i');
    const [rows, total] = await Promise.all([
      campaigns.find(filter).sort({ createdAt: -1, _id: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).lean(),
      campaigns.countDocuments(filter),
    ]);
    return {
      data: Array.isArray(rows) ? rows : [],
      pagination: { page: safePage, limit: safeLimit, total: Number(total) || 0, pages: Math.ceil((Number(total) || 0) / safeLimit) || 1 },
    };
  }

  return {
    estimateAudience,
    previewCampaign,
    createCampaign,
    updateCampaign,
    cancelCampaign,
    sendCampaign,
    processDueCampaigns,
    listCampaigns,
  };
}

module.exports = {
  AUDIENCES,
  CAMPAIGN_STATUSES,
  buildCustomerStats,
  createMerchantCampaignService,
  matchesAudience,
  merchantCampaignService: createMerchantCampaignService(),
  normalizeCampaignInput,
  resolveCampaignStatus,
};
