const mongoose = require('mongoose');
const Customer = require('../models/Customer');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');

const MAX_CUSTOMERS = 5000;
const MAX_RELATED_ROWS = 5000;
const HISTORY_LIMIT = 20;
const LEVELS = [
  { key: 'bronze', label: 'Bronze', min: 0 },
  { key: 'silver', label: 'Silver', min: 500 },
  { key: 'gold', label: 'Gold', min: 2000 },
  { key: 'platinum', label: 'Platinum', min: 5000 },
];

function validationError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePagination(page, limit) {
  const parsedPage = Number.parseInt(page, 10);
  const parsedLimit = Number.parseInt(limit, 10);
  return {
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    limit: Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 25,
  };
}

function levelForPoints(points) {
  const value = Number(points) || 0;
  let level = LEVELS[0];
  for (const candidate of LEVELS) {
    if (value >= candidate.min) level = candidate;
  }
  return level;
}

function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n;]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function buildCsv(rows) {
  const headers = ['Nom', 'Email', 'Téléphone', 'Statut', 'Dépenses', 'Commandes', 'Rendez-vous', 'Points', 'Niveau', 'Dernière visite', 'Favori'];
  const lines = rows.map((row) => [
    row.name,
    row.email,
    row.phone,
    row.status,
    (Number(row.spendMinor || 0) / 100).toFixed(2),
    row.ordersCount,
    row.appointmentsCount,
    row.points,
    row.level,
    row.lastVisitAt ? new Date(row.lastVisitAt).toISOString() : '',
    row.isFavorite ? 'Oui' : 'Non',
  ].map(csvEscape).join(','));
  return `\uFEFF${[headers.join(','), ...lines].join('\r\n')}\r\n`;
}

async function findLean(model, filter, select, { sort, limit } = {}) {
  let query = model.find(filter);
  if (select) query = query.select(select);
  if (sort && typeof query.sort === 'function') query = query.sort(sort);
  if (limit && typeof query.limit === 'function') query = query.limit(limit);
  if (query && typeof query.lean === 'function') return query.lean();
  return query;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function toObjectId(value, label = 'Identifiant invalide.') {
  const text = String(value || '').trim();
  if (!mongoose.Types.ObjectId.isValid(text)) throw validationError(label);
  return new mongoose.Types.ObjectId(text);
}

function emptyStats() {
  return {
    ordersCount: 0,
    appointmentsCount: 0,
    spendMinor: 0,
    currency: '',
    lastVisitAt: null,
    reviewsCount: 0,
    rewardsUsed: 0,
    points: 0,
  };
}

function buildCustomerRecord(customer, stats = emptyStats(), user = null) {
  const points = Number(stats.points || 0);
  const level = levelForPoints(points);
  return {
    _id: String(customer._id),
    name: String(customer.name || ''),
    email: String(customer.email || ''),
    phone: String(customer.phone || ''),
    status: String(customer.status || 'active'),
    tags: asArray(customer.tags),
    notes: String(customer.notes || ''),
    isFavorite: Boolean(customer.isFavorite),
    photo: String(user?.avatar || ''),
    lastVisitAt: stats.lastVisitAt || null,
    ordersCount: Number(stats.ordersCount || 0),
    appointmentsCount: Number(stats.appointmentsCount || 0),
    spendMinor: Number(stats.spendMinor || 0),
    currency: String(stats.currency || 'USD'),
    points,
    level: level.key,
    levelLabel: level.label,
    reviewsCount: Number(stats.reviewsCount || 0),
    rewardsUsed: Number(stats.rewardsUsed || 0),
    createdAt: customer.createdAt || null,
  };
}

function createMerchantCrmService({
  customers = Customer,
  salesOrders = SalesOrder,
  appointments = Appointment,
  users = User,
  loyaltyAccounts = LoyaltyAccount,
  appreciations = AppointmentAppreciation,
  redemptions = GoOnRewardRedemption,
  now = () => new Date(),
} = {}) {
  async function loadContext(companyId) {
    const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
    const [orders, appointmentRows, reviewRows, redemptionRows, accountRows] = await Promise.all([
      findLean(salesOrders, { companyId: companyObjectId, status: { $ne: 'cancelled' } }, 'customerId createdBy paidMinor currency createdAt', { sort: { createdAt: -1 }, limit: MAX_RELATED_ROWS }),
      findLean(appointments, { companyId: companyObjectId, status: { $ne: 'rejected' } }, 'senderId totalMinor paidMinor currency createdAt', { sort: { createdAt: -1 }, limit: MAX_RELATED_ROWS }),
      findLean(appreciations, { companyId: companyObjectId }, 'reviewerId rating createdAt', { sort: { createdAt: -1 }, limit: MAX_RELATED_ROWS }),
      findLean(redemptions, { companyId: companyObjectId, status: 'redeemed' }, 'userId pointsSpent confirmedAt createdAt', { sort: { createdAt: -1 }, limit: MAX_RELATED_ROWS }),
      findLean(loyaltyAccounts, { companyId: companyObjectId }, 'userId pointsBalance currency', { limit: MAX_RELATED_ROWS }),
    ]);
    return {
      companyObjectId,
      orders: asArray(orders),
      appointments: asArray(appointmentRows),
      reviews: asArray(reviewRows),
      redemptions: asArray(redemptionRows),
      accounts: asArray(accountRows),
    };
  }

  async function loadCustomerRows(companyObjectId, filter) {
    const [rows, total] = await Promise.all([
      findLean(customers, filter, 'name email phone status tags notes isFavorite createdAt updatedAt', { sort: { updatedAt: -1 }, limit: MAX_CUSTOMERS }),
      typeof customers.countDocuments === 'function' ? customers.countDocuments(filter) : Promise.resolve(0),
    ]);
    return { rows: asArray(rows), total: Number(total) || 0 };
  }

  async function loadUsersByEmail(customerRows) {
    const emails = [...new Set(customerRows.map((row) => String(row.email || '').trim().toLowerCase()).filter(Boolean))];
    if (!emails.length) return [];
    return asArray(await findLean(users, { email: { $in: emails } }, 'name email avatar', { limit: emails.length }));
  }

  async function enrich(companyId, customerRows) {
    const context = await loadContext(companyId);
    const userRows = await loadUsersByEmail(customerRows);
    const userByEmail = new Map(userRows.map((row) => [String(row.email || '').toLowerCase(), row]));
    const customerByUserId = new Map();
    const statsByCustomer = new Map();
    for (const row of customerRows) {
      const user = userByEmail.get(String(row.email || '').toLowerCase()) || null;
      if (user?._id) customerByUserId.set(String(user._id), String(row._id));
      statsByCustomer.set(String(row._id), emptyStats());
    }

    function statFor(customerId) {
      return statsByCustomer.get(String(customerId)) || null;
    }

    for (const order of context.orders) {
      const customerId = order.customerId
        ? String(order.customerId)
        : customerByUserId.get(String(order.createdBy || ''));
      const stats = customerId ? statFor(customerId) : null;
      if (!stats) continue;
      stats.ordersCount += 1;
      stats.spendMinor += Number(order.paidMinor || 0);
      if (!stats.currency) stats.currency = String(order.currency || '');
      const at = order.createdAt ? new Date(order.createdAt) : null;
      if (at && (!stats.lastVisitAt || at > new Date(stats.lastVisitAt))) stats.lastVisitAt = at;
    }

    for (const appointment of context.appointments) {
      const customerId = customerByUserId.get(String(appointment.senderId || ''));
      const stats = customerId ? statFor(customerId) : null;
      if (!stats) continue;
      stats.appointmentsCount += 1;
      stats.spendMinor += Number(appointment.paidMinor || 0);
      if (!stats.currency) stats.currency = String(appointment.currency || '');
      const at = appointment.createdAt ? new Date(appointment.createdAt) : null;
      if (at && (!stats.lastVisitAt || at > new Date(stats.lastVisitAt))) stats.lastVisitAt = at;
    }

    for (const review of context.reviews) {
      const customerId = customerByUserId.get(String(review.reviewerId || ''));
      const stats = customerId ? statFor(customerId) : null;
      if (stats) stats.reviewsCount += 1;
    }

    for (const redemption of context.redemptions) {
      const customerId = customerByUserId.get(String(redemption.userId || ''));
      const stats = customerId ? statFor(customerId) : null;
      if (stats) stats.rewardsUsed += 1;
    }

    for (const account of context.accounts) {
      const customerId = customerByUserId.get(String(account.userId || ''));
      const stats = customerId ? statFor(customerId) : null;
      if (stats) stats.points += Number(account.pointsBalance || 0);
    }

    return customerRows.map((row) => buildCustomerRecord(row, statsByCustomer.get(String(row._id)), userByEmail.get(String(row.email || '').toLowerCase()) || null));
  }

  function sortRecords(records, sort) {
    const safeSort = ['spend', 'orders', 'points', 'recent'].includes(String(sort)) ? String(sort) : 'recent';
    return [...records].sort((left, right) => {
      if (safeSort === 'spend') return right.spendMinor - left.spendMinor || String(left.name).localeCompare(String(right.name));
      if (safeSort === 'orders') return right.ordersCount - left.ordersCount || String(left.name).localeCompare(String(right.name));
      if (safeSort === 'points') return right.points - left.points || String(left.name).localeCompare(String(right.name));
      const leftDate = left.lastVisitAt ? new Date(left.lastVisitAt).getTime() : new Date(left.createdAt || 0).getTime();
      const rightDate = right.lastVisitAt ? new Date(right.lastVisitAt).getTime() : new Date(right.createdAt || 0).getTime();
      return rightDate - leftDate || String(left.name).localeCompare(String(right.name));
    });
  }

  return {
    async listCustomers({ companyId, q, status, favorite, sort, page, limit } = {}) {
      const { page: safePage, limit: safeLimit } = normalizePagination(page, limit);
      const filter = { companyId: toObjectId(companyId, 'Identifiant d’entreprise invalide.') };
      const normalizedStatus = String(status || '').trim().toLowerCase();
      if (['lead', 'active', 'inactive'].includes(normalizedStatus)) filter.status = normalizedStatus;
      if (favorite === true || favorite === '1' || favorite === 'true') filter.isFavorite = true;
      if (favorite === false || favorite === '0' || favorite === 'false') filter.isFavorite = false;
      const query = String(q || '').trim().slice(0, 100);
      if (query) {
        const safeQuery = new RegExp(escapeRegex(query), 'i');
        filter.$or = [{ name: safeQuery }, { email: safeQuery }, { phone: safeQuery }];
      }

      const { rows, total } = await loadCustomerRows(filter.companyId, filter);
      const enriched = await enrich(companyId, rows);
      const sorted = sortRecords(enriched, sort);
      const start = (safePage - 1) * safeLimit;
      return {
        data: sorted.slice(start, start + safeLimit),
        pagination: { page: safePage, limit: safeLimit, total: total || sorted.length, pages: Math.ceil((total || sorted.length) / safeLimit) },
        generatedAt: now(),
      };
    },

    async getCustomer({ companyId, customerId } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const id = toObjectId(customerId, 'Identifiant client invalide.');
      let query = customers.findOne({ _id: id, companyId: companyObjectId });
      if (query && typeof query.lean === 'function') query = query.lean();
      const customer = await query;
      if (!customer) throw validationError('Client introuvable.', 404);

      const [record] = await enrich(companyId, [customer]);
      const user = customer.email
        ? await findLean(users, { email: String(customer.email).toLowerCase() }, 'name email avatar', { limit: 1 })
        : [];
      const userRow = asArray(user)[0] || null;
      const userId = userRow?._id || null;

      const orderFilter = userId
        ? { companyId: companyObjectId, $or: [{ customerId: id }, { createdBy: userId }] }
        : { companyId: companyObjectId, customerId: id };
      const [orders, appointmentRows, reviewRows, redemptionRows] = await Promise.all([
        findLean(salesOrders, orderFilter, 'orderNumber status channel paidMinor totalMinor currency createdAt', { sort: { createdAt: -1 }, limit: HISTORY_LIMIT }),
        userId ? findLean(appointments, { companyId: companyObjectId, senderId: userId }, 'date status message totalMinor paidMinor currency createdAt', { sort: { createdAt: -1 }, limit: HISTORY_LIMIT }) : [],
        userId ? findLean(appreciations, { companyId: companyObjectId, reviewerId: userId }, 'rating liked comment businessResponse createdAt', { sort: { createdAt: -1 }, limit: HISTORY_LIMIT }) : [],
        userId ? findLean(redemptions, { companyId: companyObjectId, userId }, 'status pointsSpent confirmedAt createdAt', { sort: { createdAt: -1 }, limit: HISTORY_LIMIT }) : [],
      ]);

      return {
        ...record,
        history: {
          orders: asArray(orders),
          appointments: asArray(appointmentRows),
          reviews: asArray(reviewRows),
          rewards: asArray(redemptionRows),
        },
      };
    },

    async setFavorite({ companyId, customerId, favorite } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const id = toObjectId(customerId, 'Identifiant client invalide.');
      let query = customers.findOneAndUpdate(
        { _id: id, companyId: companyObjectId },
        { $set: { isFavorite: Boolean(favorite) } },
        { new: true },
      );
      if (query && typeof query.lean === 'function') query = query.lean();
      const customer = await query;
      if (!customer) throw validationError('Client introuvable.', 404);
      return { _id: String(customer._id), isFavorite: Boolean(customer.isFavorite) };
    },

    async exportCustomersCsv({ companyId } = {}) {
      const { data } = await this.listCustomers({ companyId, sort: 'recent', page: 1, limit: 100 });
      let rows = [...data];
      let page = 1;
      let pages = 1;
      while (page < pages && rows.length < MAX_CUSTOMERS) {
        page += 1;
        const next = await this.listCustomers({ companyId, sort: 'recent', page, limit: 100 });
        pages = next.pagination.pages;
        rows = rows.concat(next.data);
      }
      return { filename: `clients-${new Date().toISOString().slice(0, 10)}.csv`, contentType: 'text/csv; charset=utf-8', body: buildCsv(rows.slice(0, MAX_CUSTOMERS)) };
    },
  };
}

module.exports = {
  LEVELS,
  buildCsv,
  buildCustomerRecord,
  createMerchantCrmService,
  csvEscape,
  levelForPoints,
  normalizePagination,
  merchantCrmService: createMerchantCrmService(),
};
