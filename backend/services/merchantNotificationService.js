const mongoose = require('mongoose');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const Message = require('../models/Message');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const MerchantCampaign = require('../models/MerchantCampaign');
const SalesOrderPayment = require('../models/SalesOrderPayment');
const MerchantNotificationState = require('../models/MerchantNotificationState');

const NOTIFICATION_CATEGORIES = ['orders', 'appointments', 'messages', 'reviews', 'rewards', 'campaigns', 'payments', 'stats'];
const MAX_NOTIFICATION_KEYS = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

function validationError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function normalizePagination(page, limit) {
  const parsedPage = Number.parseInt(page, 10);
  const parsedLimit = Number.parseInt(limit, 10);
  return {
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    limit: Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 25,
  };
}

function truncate(value, max = 110) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

function formatMoney(minor, currency = 'USD') {
  const amount = Number(minor || 0) / 100;
  return `${amount.toFixed(2)} ${String(currency || 'USD').toUpperCase()}`;
}

function asDate(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

function normalizeKeys(keys) {
  if (!Array.isArray(keys) || !keys.length) throw validationError('Sélectionnez au moins une notification.');
  if (keys.length > MAX_NOTIFICATION_KEYS) throw validationError(`Vous pouvez traiter ${MAX_NOTIFICATION_KEYS} notifications à la fois.`);
  const normalized = [...new Set(keys.map((key) => String(key || '').trim()))];
  if (normalized.some((key) => !key || key.length > 140)) throw validationError('Identifiant de notification invalide.');
  return normalized;
}

async function safeFind(model, filter, { sort = 'createdAt', direction = -1, limit = 20, select = '' } = {}) {
  try {
    let query = model.find(filter);
    if (select && typeof query.select === 'function') query = query.select(select);
    if (typeof query.sort === 'function') query = query.sort({ [sort]: direction });
    if (typeof query.limit === 'function') query = query.limit(limit);
    const rows = typeof query.lean === 'function' ? await query.lean() : await query;
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function createMerchantNotificationService({
  salesOrders = SalesOrder,
  appointments = Appointment,
  messages = Message,
  appreciations = AppointmentAppreciation,
  redemptions = GoOnRewardRedemption,
  offers = GoOnRewardOffer,
  campaigns = MerchantCampaign,
  salesOrderPayments = SalesOrderPayment,
  states = MerchantNotificationState,
  now = () => new Date(),
} = {}) {
  async function buildItems(companyId) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw validationError('Identifiant d’entreprise invalide.');
    const nowDate = new Date(now());
    const since = new Date(nowDate.getTime() - 60 * DAY_MS);
    const companyObjectId = new mongoose.Types.ObjectId(String(companyId));
    const filter = { companyId: companyObjectId };

    const [orderRows, appointmentRows, messageRows, reviewRows, redemptionRows, offerRows, campaignRows, paymentRows, stateRows] = await Promise.all([
      safeFind(salesOrders, { ...filter, status: { $ne: 'cancelled' }, createdAt: { $gte: since } }, { limit: 20, select: 'orderNumber customer totalMinor paidMinor currency status paymentStatus createdAt' }),
      safeFind(appointments, { ...filter, createdAt: { $gte: since } }, { limit: 20, select: 'date message serviceSelection serviceSelections status createdAt' }),
      safeFind(messages, { ...filter, createdAt: { $gte: since } }, { limit: 20, select: 'text senderId receiverId attachmentName createdAt' }),
      safeFind(appreciations, { ...filter, hiddenAt: null, createdAt: { $gte: since } }, { limit: 20, select: 'rating comment businessResponse reviewerId createdAt' }),
      safeFind(redemptions, { ...filter, status: 'reserved', expiresAt: { $gt: nowDate } }, { limit: 20, select: 'offerId pointsSpent expiresAt createdAt' }),
      safeFind(offers, filter, { limit: 100, select: 'title quantityLimit redeemedQuantity reservedQuantity' }),
      safeFind(campaigns, { ...filter, createdAt: { $gte: since } }, { limit: 20, select: 'name status scheduledAt sentAt stats createdAt' }),
      safeFind(salesOrderPayments, { ...filter, status: 'captured', receivedAt: { $gte: since } }, { sort: 'receivedAt', limit: 20, select: 'amountMinor currency method salesOrderId receivedAt createdAt' }),
      safeFind(states, filter, { limit: 1000, select: 'notificationKey readAt dismissedAt' }),
    ]);

    const offerById = new Map(offerRows.map((offer) => [String(offer._id), offer]));
    const stateByKey = new Map(stateRows.map((state) => [String(state.notificationKey), state]));
    const items = [];

    function push(item) {
      const state = stateByKey.get(item.key);
      if (state?.dismissedAt) return;
      items.push({
        key: item.key,
        category: item.category,
        title: item.title,
        body: item.body,
        createdAt: asDate(item.createdAt) || nowDate,
        read: Boolean(state?.readAt),
        link: item.link || '',
      });
    }

    for (const order of orderRows) {
      push({
        key: `order:${order._id}`,
        category: 'orders',
        title: `Nouvelle commande ${order.orderNumber || ''}`.trim(),
        body: `${order.customer?.name || 'Client'} · ${formatMoney(order.paidMinor || order.totalMinor, order.currency)}`,
        createdAt: order.createdAt,
        link: `/orders?order=${order._id}`,
      });
    }

    for (const appointment of appointmentRows) {
      const service = appointment.serviceSelection?.name
        || appointment.serviceSelections?.[0]?.name
        || truncate(appointment.message, 60);
      push({
        key: `appointment:${appointment._id}`,
        category: 'appointments',
        title: appointment.status === 'pending' ? 'Demande de rendez-vous à traiter' : 'Rendez-vous',
        body: [service, appointment.date].filter(Boolean).join(' · ') || 'Nouveau rendez-vous',
        createdAt: appointment.createdAt,
        link: `/appointments?appointment=${appointment._id}`,
      });
    }

    for (const message of messageRows) {
      push({
        key: `message:${message._id}`,
        category: 'messages',
        title: 'Nouveau message client',
        body: truncate(message.text || message.attachmentName || 'Pièce jointe reçue'),
        createdAt: message.createdAt,
        link: `/messages?message=${message._id}`,
      });
    }

    for (const review of reviewRows) {
      if (String(review.businessResponse || '').trim()) continue;
      push({
        key: `review:${review._id}`,
        category: 'reviews',
        title: review.rating ? `Nouvel avis · ${review.rating}/5` : 'Nouvel avis client',
        body: truncate(review.comment || 'Un client attend votre réponse.'),
        createdAt: review.createdAt,
        link: `/reviews?review=${review._id}`,
      });
    }

    for (const redemption of redemptionRows) {
      const offer = offerById.get(String(redemption.offerId));
      push({
        key: `reward:${redemption._id}`,
        category: 'rewards',
        title: 'Récompense à valider',
        body: `${offer?.title || 'Récompense'} · ${Number(redemption.pointsSpent || 0)} points`,
        createdAt: redemption.createdAt,
        link: `/rewards?redemption=${redemption._id}`,
      });
    }

    for (const campaign of campaignRows) {
      const stats = campaign.stats || {};
      const title = campaign.status === 'sent'
        ? 'Campagne envoyée'
        : campaign.status === 'scheduled' ? 'Campagne programmée' : 'Campagne';
      push({
        key: `campaign:${campaign._id}`,
        category: 'campaigns',
        title,
        body: `${campaign.name || 'Campagne'} · ${Number(stats.sent || 0)}/${Number(stats.targeted || 0)} envoyés`,
        createdAt: campaign.sentAt || campaign.scheduledAt || campaign.createdAt,
        link: `/campaigns?campaign=${campaign._id}`,
      });
    }

    for (const payment of paymentRows) {
      push({
        key: `payment:${payment._id}`,
        category: 'payments',
        title: 'Paiement reçu',
        body: `${formatMoney(payment.amountMinor, payment.currency)} · ${String(payment.method || '').replace(/_/g, ' ')}`,
        createdAt: payment.receivedAt || payment.createdAt,
        link: `/orders?order=${payment.salesOrderId}`,
      });
    }

    const today = nowDate.toISOString().slice(0, 10);
    const todayOrders = orderRows.filter((order) => {
      const date = asDate(order.createdAt);
      return date && date.toISOString().slice(0, 10) === today && ['paid', 'partially_paid'].includes(String(order.paymentStatus || ''));
    });
    if (todayOrders.length) {
      const revenueMinor = todayOrders.reduce((sum, order) => sum + Number(order.paidMinor || 0), 0);
      const currency = todayOrders[0]?.currency || 'USD';
      push({
        key: `stats:${today}`,
        category: 'stats',
        title: 'Résumé du jour',
        body: `${todayOrders.length} commande${todayOrders.length > 1 ? 's' : ''} payée${todayOrders.length > 1 ? 's' : ''} · ${formatMoney(revenueMinor, currency)}`,
        createdAt: nowDate,
        link: '/dashboard',
      });
    }

    return items.sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  }

  async function listNotifications({ companyId, category = '', unread = false, q = '', page, limit } = {}) {
    const { page: safePage, limit: safeLimit } = normalizePagination(page, limit);
    if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw validationError('Identifiant d’entreprise invalide.');
    const allItems = await buildItems(String(companyId));

    const counts = Object.fromEntries(NOTIFICATION_CATEGORIES.map((key) => [key, 0]));
    let unreadCount = 0;
    for (const item of allItems) {
      counts[item.category] = (counts[item.category] || 0) + 1;
      if (!item.read) unreadCount += 1;
    }

    const normalizedCategory = NOTIFICATION_CATEGORIES.includes(String(category)) ? String(category) : '';
    const query = String(q || '').trim().toLowerCase().slice(0, 100);
    const filtered = allItems.filter((item) => (!normalizedCategory || item.category === normalizedCategory)
      && (!unread || !item.read)
      && (!query || `${item.title} ${item.body}`.toLowerCase().includes(query)));
    const start = (safePage - 1) * safeLimit;
    const data = filtered.slice(start, start + safeLimit);

    return {
      data,
      counts,
      unreadCount,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total: filtered.length,
        pages: Math.ceil(filtered.length / safeLimit) || 1,
      },
    };
  }

  async function markRead({ companyId, keys, read = true }) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw validationError('Identifiant d’entreprise invalide.');
    const normalized = normalizeKeys(keys);
    const companyObjectId = new mongoose.Types.ObjectId(String(companyId));
    const nowDate = new Date(now());
    if (read) {
      await states.bulkWrite(normalized.map((key) => ({
        updateOne: {
          filter: { companyId: companyObjectId, notificationKey: key },
          update: { $set: { readAt: nowDate }, $setOnInsert: { companyId: companyObjectId, notificationKey: key } },
          upsert: true,
        },
      })));
    } else {
      await states.updateMany({ companyId: companyObjectId, notificationKey: { $in: normalized } }, { $set: { readAt: null } });
    }
    return { updated: normalized.length, read: Boolean(read) };
  }

  async function markAllRead({ companyId }) {
    const keys = new Set();
    let page = 1;
    let unread = 0;
    do {
      const result = await listNotifications({ companyId, page, limit: 100 });
      for (const item of result.data) keys.add(item.key);
      unread = result.unreadCount;
      if (result.pagination.page >= result.pagination.pages) break;
      page += 1;
    } while (page <= 10);
    if (!keys.size) return { updated: 0, unreadCount: unread };
    await markRead({ companyId, keys: [...keys], read: true });
    return { updated: keys.size, unreadCount: 0 };
  }

  async function dismiss({ companyId, keys }) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw validationError('Identifiant d’entreprise invalide.');
    const normalized = normalizeKeys(keys);
    const companyObjectId = new mongoose.Types.ObjectId(String(companyId));
    const nowDate = new Date(now());
    await states.bulkWrite(normalized.map((key) => ({
      updateOne: {
        filter: { companyId: companyObjectId, notificationKey: key },
        update: {
          $set: { dismissedAt: nowDate },
          $setOnInsert: { companyId: companyObjectId, notificationKey: key, readAt: nowDate },
        },
        upsert: true,
      },
    })));
    return { dismissed: normalized.length };
  }

  return { listNotifications, markRead, markAllRead, dismiss };
}

module.exports = {
  NOTIFICATION_CATEGORIES,
  createMerchantNotificationService,
  merchantNotificationService: createMerchantNotificationService(),
  normalizeKeys,
};
