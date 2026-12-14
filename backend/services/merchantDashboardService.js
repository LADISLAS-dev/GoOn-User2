const mongoose = require('mongoose');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const Customer = require('../models/Customer');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const PromotionCoupon = require('../models/PromotionCoupon');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const LoyaltyTransaction = require('../models/LoyaltyTransaction');

const PERIOD_KEYS = ['today', 'week', 'month', 'year'];
const PERIOD_LENGTHS = { today: 1, week: 7, month: 30, year: 365 };
const DAY_MS = 24 * 60 * 60 * 1000;

function dayStart(value) {
  const date = new Date(value);
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

function startOfDay(value) {
  return dayStart(value);
}

function addDays(value, days) {
  return new Date(dayStart(value).getTime() + days * DAY_MS);
}

function resolvePeriod(period, now = new Date()) {
  const key = PERIOD_KEYS.includes(String(period || '').toLowerCase()) ? String(period).toLowerCase() : 'month';
  const days = PERIOD_LENGTHS[key];
  const end = new Date(now);
  const start = key === 'today' ? startOfDay(now) : addDays(now, -(days - 1));
  const previousEnd = new Date(start.getTime() - 1);
  const previousStart = addDays(start, -days);
  return { key, start, end, previousStart, previousEnd, days };
}

function percentageChange(current, previous) {
  const next = Number(current);
  const before = Number(previous);
  if (!Number.isFinite(next) || !Number.isFinite(before) || before <= 0) return null;
  return Number((((next - before) / before) * 100).toFixed(1));
}

function sumRows(rows, field) {
  return (Array.isArray(rows) ? rows : []).reduce((sum, row) => sum + (Number(row?.[field]) || 0), 0);
}

function byId(rows) {
  const map = new Map();
  for (const row of Array.isArray(rows) ? rows : []) map.set(String(row?._id ?? ''), row);
  return map;
}

function buildKpis({
  orderTotals = [],
  appointmentTotals = [],
  orderCustomers = [],
  appointmentCustomers = [],
  newCustomers = 0,
  loyaltyTotals = [],
  rewardsUsed = 0,
  activeCoupons = 0,
  reviewStats = [],
} = {}) {
  const orders = sumRows(orderTotals, 'count');
  const cancelledOrders = Number(byId(orderTotals).get('cancelled')?.count || 0);
  const paidOrders = orderTotals.reduce((sum, row) => (
    String(row?._id) === 'cancelled' ? sum : sum + (Number(row?.paidCount) || 0)
  ), 0);
  const orderRevenueMinor = orderTotals.reduce((sum, row) => (
    String(row?._id) === 'cancelled' ? sum : sum + (Number(row?.revenueMinor) || 0)
  ), 0);

  const appointments = sumRows(appointmentTotals, 'count');
  const cancelledAppointments = (Array.isArray(appointmentTotals) ? appointmentTotals : [])
    .filter((row) => ['rejected', 'cancelled'].includes(String(row?._id)))
    .reduce((sum, row) => sum + (Number(row?.count) || 0), 0);
  const appointmentRevenue = (Array.isArray(appointmentTotals) ? appointmentTotals : [])
    .filter((row) => !['rejected', 'cancelled'].includes(String(row?._id)))
    .reduce((sum, row) => sum + (Number(row?.revenueMinor) || 0), 0);

  const customerVisits = new Map();
  for (const row of [...(orderCustomers || []), ...(appointmentCustomers || [])]) {
    const key = String(row?._id || '').trim();
    if (!key) continue;
    customerVisits.set(key, (customerVisits.get(key) || 0) + (Number(row?.count) || 0));
  }
  const transactingCustomers = customerVisits.size;
  const returningCustomers = [...customerVisits.values()].filter((count) => count >= 2).length;

  const loyalty = byId(loyaltyTotals);
  const pointsDistributed = Number(loyalty.get('earn')?.points || 0);
  const loyaltyRedeemed = Number(loyalty.get('redeem')?.count || 0);
  const ratingRows = Array.isArray(reviewStats) ? reviewStats : [];
  const ratingCount = ratingRows.reduce((sum, row) => sum + (Number(row?.count) || 0), 0);
  const ratingWeighted = ratingRows.reduce((sum, row) => sum + ((Number(row?.average) || 0) * (Number(row?.count) || 0)), 0);

  const totalOrders = orders + appointments;

  return {
    revenueMinor: Math.round(orderRevenueMinor + appointmentRevenue),
    orders,
    appointments,
    newCustomers: Number(newCustomers) || 0,
    returningCustomers,
    averageBasketMinor: paidOrders > 0 ? Math.round(orderRevenueMinor / paidOrders) : 0,
    pointsDistributed,
    rewardsUsed: Number(rewardsUsed) + loyaltyRedeemed,
    activeCoupons: Number(activeCoupons) || 0,
    returnRate: transactingCustomers > 0 ? Number(((returningCustomers / transactingCustomers) * 100).toFixed(1)) : 0,
    conversionRate: orders > 0 ? Number(((paidOrders / orders) * 100).toFixed(1)) : 0,
    cancellationRate: totalOrders > 0 ? Number((((cancelledOrders + cancelledAppointments) / totalOrders) * 100).toFixed(1)) : 0,
    averageRating: ratingCount > 0 ? Number((ratingWeighted / ratingCount).toFixed(2)) : null,
    reviewsCount: ratingCount,
  };
}

function buildCurrency(orderTotals = []) {
  for (const row of orderTotals) {
    const currency = Array.isArray(row?.currencies) ? row.currencies.find(Boolean) : null;
    if (currency) return String(currency).toUpperCase();
  }
  return 'USD';
}

function weekKey(date) {
  const value = new Date(date);
  const thursday = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  const day = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((thursday - yearStart) / DAY_MS) + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function bucketKey(value, range) {
  if (!value) return '';
  return range.days > 120 ? weekKey(value) : new Date(value).toISOString().slice(0, 10);
}

function buildBucketSequence(range) {
  if (range.days > 120) {
    const keys = [];
    const seen = new Set();
    for (let cursor = new Date(dayStart(range.start)); cursor <= range.end; cursor = addDays(cursor, 7)) {
      const key = weekKey(cursor);
      if (!seen.has(key)) { seen.add(key); keys.push(key); }
    }
    const last = weekKey(range.end);
    if (!seen.has(last)) keys.push(last);
    return keys;
  }
  const keys = [];
  for (let index = 0; index < range.days; index += 1) {
    keys.push(new Date(addDays(range.start, index)).toISOString().slice(0, 10));
  }
  return keys;
}

function mergeSeries(range, orderRows = [], appointmentRows = []) {
  const orders = byId(orderRows);
  const appointments = byId(appointmentRows);
  return buildBucketSequence(range).map((day) => ({
    day,
    revenueMinor: Number(orders.get(day)?.revenueMinor || 0) + Number(appointments.get(day)?.revenueMinor || 0),
    orders: Number(orders.get(day)?.count || 0),
    appointments: Number(appointments.get(day)?.count || 0),
  }));
}

function createMerchantDashboardService({
  salesOrders = SalesOrder,
  appointments = Appointment,
  customers = Customer,
  redemptions = GoOnRewardRedemption,
  offers = GoOnRewardOffer,
  coupons = PromotionCoupon,
  appreciations = AppointmentAppreciation,
  loyaltyTransactions = LoyaltyTransaction,
  now = () => new Date(),
} = {}) {
  function validateCompany(companyId) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId || ''))) {
      throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
    }
    return new mongoose.Types.ObjectId(String(companyId));
  }

  function rangeMatch(companyObjectId, range) {
    return { companyId: companyObjectId, createdAt: { $gte: range.start, $lte: range.end } };
  }

  function orderTotalsPipeline(companyObjectId, range) {
    return [
      { $match: rangeMatch(companyObjectId, range) },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          revenueMinor: { $sum: { $ifNull: ['$paidMinor', 0] } },
          paidCount: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, 1, 0] } },
          currencies: { $addToSet: '$currency' },
        },
      },
    ];
  }

  function appointmentTotalsPipeline(companyObjectId, range) {
    return [
      { $match: rangeMatch(companyObjectId, range) },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          revenueMinor: { $sum: { $ifNull: ['$paidMinor', 0] } },
          paidCount: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, 1, 0] } },
        },
      },
    ];
  }

  function orderCustomerPipeline(companyObjectId, range) {
    return [
      { $match: { ...rangeMatch(companyObjectId, range), status: { $ne: 'cancelled' } } },
      {
        $group: {
          _id: { $ifNull: ['$customerId', { $toLower: '$customer.email' }] },
          count: { $sum: 1 },
        },
      },
    ];
  }

  function appointmentCustomerPipeline(companyObjectId, range) {
    return [
      { $match: { ...rangeMatch(companyObjectId, range), status: { $nin: ['rejected', 'cancelled'] } } },
      { $group: { _id: '$senderId', count: { $sum: 1 } } },
    ];
  }

  function seriesPipeline(companyObjectId, range, { revenue = false } = {}) {
    const bucket = range.days > 120
      ? { $dateToString: { format: '%G-W%V', date: '$createdAt', timezone: 'UTC' } }
      : { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } };
    return [
      { $match: rangeMatch(companyObjectId, range) },
      {
        $group: {
          _id: bucket,
          count: { $sum: 1 },
          ...(revenue ? { revenueMinor: { $sum: { $ifNull: ['$paidMinor', 0] } } } : {}),
        },
      },
      { $sort: { _id: 1 } },
    ];
  }

  async function loadMetrics(companyObjectId, range) {
    const [orderTotals, appointmentTotals, orderCustomers, appointmentCustomers, newCustomers] = [
      await salesOrders.aggregate(orderTotalsPipeline(companyObjectId, range)),
      await appointments.aggregate(appointmentTotalsPipeline(companyObjectId, range)),
      await salesOrders.aggregate(orderCustomerPipeline(companyObjectId, range)),
      await appointments.aggregate(appointmentCustomerPipeline(companyObjectId, range)),
      await customers.countDocuments({ companyId: companyObjectId, createdAt: { $gte: range.start, $lte: range.end } }),
    ];
    return { orderTotals, appointmentTotals, orderCustomers, appointmentCustomers, newCustomers };
  }

  return {
    async getDashboard({ companyId, period = 'month' }) {
      const companyObjectId = validateCompany(companyId);
      const currentNow = now();
      const range = resolvePeriod(period, currentNow);
      const previousRange = { start: range.previousStart, end: range.previousEnd, days: range.days };

      const current = await loadMetrics(companyObjectId, range);

      const loyaltyTotals = await loyaltyTransactions.aggregate([
        { $match: rangeMatch(companyObjectId, range) },
        {
          $group: {
            _id: '$type',
            count: { $sum: 1 },
            points: { $sum: '$points' },
          },
        },
      ]);
      const rewardsUsed = await redemptions.countDocuments({
        companyId: companyObjectId,
        status: 'redeemed',
        confirmedAt: { $gte: range.start, $lte: range.end },
      });
      const activeCoupons = await coupons.countDocuments({
        companyId: companyObjectId,
        status: 'active',
        $and: [
          { $or: [{ startsAt: null }, { startsAt: { $exists: false } }, { startsAt: { $lte: currentNow } }] },
          { $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: currentNow } }] },
        ],
      });
      const reviewStats = await appreciations.aggregate([
        { $match: { companyId: companyObjectId, hiddenAt: null, rating: { $ne: null } } },
        { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } },
        { $project: { _id: 0, average: 1, count: 1 } },
      ]);
      const orderSeries = await salesOrders.aggregate(seriesPipeline(companyObjectId, range, { revenue: true }));
      const appointmentSeries = await appointments.aggregate(seriesPipeline(companyObjectId, range, { revenue: true }));
      const topProducts = await salesOrders.aggregate([
        { $match: { ...rangeMatch(companyObjectId, range), status: { $ne: 'cancelled' } } },
        { $unwind: '$lines' },
        {
          $group: {
            _id: '$lines.productName',
            quantity: { $sum: '$lines.quantity' },
            revenueMinor: { $sum: '$lines.lineTotalMinor' },
          },
        },
        { $sort: { quantity: -1, revenueMinor: -1, _id: 1 } },
        { $limit: 5 },
      ]);
      const recentOrderRows = await salesOrders.aggregate([
        { $match: rangeMatch(companyObjectId, range) },
        { $sort: { createdAt: -1 } },
        { $limit: 5 },
        { $project: { orderNumber: 1, status: 1, totalMinor: 1, paidMinor: 1, currency: 1, createdAt: 1, customer: 1 } },
      ]);
      const recentAppointmentRows = await appointments.aggregate([
        { $match: rangeMatch(companyObjectId, range) },
        { $sort: { createdAt: -1 } },
        { $limit: 5 },
        { $project: { status: 1, message: 1, totalMinor: 1, paidMinor: 1, currency: 1, createdAt: 1, date: 1 } },
      ]);

      const previous = await loadMetrics(companyObjectId, previousRange);

      const kpis = buildKpis({
        orderTotals: current.orderTotals,
        appointmentTotals: current.appointmentTotals,
        orderCustomers: current.orderCustomers,
        appointmentCustomers: current.appointmentCustomers,
        newCustomers: current.newCustomers,
        loyaltyTotals,
        rewardsUsed,
        activeCoupons,
        reviewStats,
      });
      const previousKpis = buildKpis({
        orderTotals: previous.orderTotals,
        appointmentTotals: previous.appointmentTotals,
        orderCustomers: previous.orderCustomers,
        appointmentCustomers: previous.appointmentCustomers,
        newCustomers: previous.newCustomers,
      });

      const series = mergeSeries(range, orderSeries, appointmentSeries);
      const recentActivity = [
        ...recentOrderRows.map((row) => ({
          type: 'order',
          title: row.orderNumber || 'Commande',
          subtitle: row.customer?.name || '',
          at: row.createdAt,
          status: row.status,
          amountMinor: Number(row.paidMinor || row.totalMinor || 0),
          currency: row.currency,
        })),
        ...recentAppointmentRows.map((row) => ({
          type: 'appointment',
          title: row.message || 'Rendez-vous',
          subtitle: row.date || '',
          at: row.createdAt,
          status: row.status,
          amountMinor: Number(row.paidMinor || row.totalMinor || 0),
          currency: row.currency,
        })),
      ].sort((left, right) => new Date(right.at) - new Date(left.at)).slice(0, 8);

      return {
        period: {
          key: range.key,
          start: range.start,
          end: range.end,
          previousStart: range.previousStart,
          previousEnd: range.previousEnd,
          days: range.days,
        },
        currency: buildCurrency(current.orderTotals),
        kpis,
        comparison: {
          revenuePercent: percentageChange(kpis.revenueMinor, previousKpis.revenueMinor),
          ordersPercent: percentageChange(kpis.orders, previousKpis.orders),
          appointmentsPercent: percentageChange(kpis.appointments, previousKpis.appointments),
          customersPercent: percentageChange(kpis.newCustomers, previousKpis.newCustomers),
        },
        series,
        topProducts: (Array.isArray(topProducts) ? topProducts : []).map((row) => ({
          name: String(row?._id || 'Article'),
          quantity: Number(row?.quantity) || 0,
          revenueMinor: Number(row?.revenueMinor) || 0,
        })),
        recentActivity,
      };
    },
  };
}

const merchantDashboardService = createMerchantDashboardService();

module.exports = {
  PERIOD_KEYS,
  buildKpis,
  buildCurrency,
  mergeSeries,
  percentageChange,
  resolvePeriod,
  createMerchantDashboardService,
  merchantDashboardService,
};
