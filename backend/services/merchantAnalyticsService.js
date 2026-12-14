const mongoose = require('mongoose');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const Customer = require('../models/Customer');
const Product = require('../models/Product');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const LoyaltyTransaction = require('../models/LoyaltyTransaction');
const { percentageChange } = require('./merchantDashboardService');

const ALLOWED_DAYS = [7, 30, 90, 365];
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_LABELS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

function dayStart(value) {
  const date = new Date(value);
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

function buildDaySequence(start, days) {
  const base = dayStart(start);
  return Array.from({ length: days }, (_, index) => new Date(base.getTime() + index * DAY_MS).toISOString().slice(0, 10));
}

function mergeDaySeries(start, days, orderRows = [], appointmentRows = [], customerRows = []) {
  const orders = new Map((orderRows || []).map((row) => [String(row?._id), row]));
  const appointments = new Map((appointmentRows || []).map((row) => [String(row?._id), row]));
  const newCustomers = new Map((customerRows || []).map((row) => [String(row?._id), row]));
  return buildDaySequence(start, days).map((day) => ({
    day,
    orders: Number(orders.get(day)?.count || 0),
    appointments: Number(appointments.get(day)?.count || 0),
    revenueMinor: Number(orders.get(day)?.revenueMinor || 0),
    newCustomers: Number(newCustomers.get(day)?.count || 0),
  }));
}

function mergeWeekdays(series = []) {
  const totals = new Map(WEEKDAY_LABELS.map((label) => [label, 0]));
  for (const row of series) {
    const date = new Date(`${row.day}T12:00:00Z`);
    if (Number.isNaN(date.getTime())) continue;
    const label = WEEKDAY_LABELS[(date.getUTCDay() + 6) % 7];
    totals.set(label, (totals.get(label) || 0) + Number(row.orders || 0) + Number(row.appointments || 0));
  }
  return WEEKDAY_LABELS.map((label) => ({ label, count: totals.get(label) || 0 }));
}

function mergeHours(orderRows = [], appointmentRows = []) {
  const counts = new Map();
  for (const row of [...(orderRows || []), ...(appointmentRows || [])]) {
    const hour = Number(row?._id);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
    counts.set(hour, (counts.get(hour) || 0) + (Number(row?.count) || 0));
  }
  return Array.from({ length: 24 }, (_, hour) => ({ hour, count: counts.get(hour) || 0 }));
}

function mergeCategories(orderRows = [], appointmentRows = []) {
  const categories = new Map();
  for (const row of orderRows || []) {
    const label = String(row?._id || 'Autres');
    const current = categories.get(label) || { label, count: 0, revenueMinor: 0 };
    current.count += Number(row?.count) || 0;
    current.revenueMinor += Number(row?.revenueMinor) || 0;
    categories.set(label, current);
  }
  for (const row of appointmentRows || []) {
    const label = String(row?._id || 'Autres');
    const current = categories.get(label) || { label, count: 0, revenueMinor: 0 };
    current.count += Number(row?.count) || 0;
    categories.set(label, current);
  }
  return [...categories.values()].sort((left, right) => right.count - left.count || left.label.localeCompare(right.label)).slice(0, 12);
}

function createMerchantAnalyticsService({
  salesOrders = SalesOrder,
  appointments = Appointment,
  customers = Customer,
  products = Product,
  appreciations = AppointmentAppreciation,
  loyaltyAccounts = LoyaltyAccount,
  loyaltyTransactions = LoyaltyTransaction,
  now = () => new Date(),
} = {}) {
  function validateCompany(companyId) {
    if (!mongoose.Types.ObjectId.isValid(String(companyId || ''))) {
      throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
    }
    return new mongoose.Types.ObjectId(String(companyId));
  }

  function resolveWindow(days) {
    const value = Number(days);
    if (!ALLOWED_DAYS.includes(value)) {
      throw Object.assign(new Error('Fenêtre analytics invalide. Utilisez 7, 30, 90 ou 365 jours.'), { status: 400 });
    }
    const end = new Date(now());
    const start = dayStart(new Date(end.getTime() - (value - 1) * DAY_MS));
    return {
      days: value,
      start,
      end,
      previousStart: new Date(start.getTime() - value * DAY_MS),
      previousEnd: new Date(start.getTime() - 1),
    };
  }

  return {
    async getAnalytics({ companyId, days = 30 }) {
      const companyObjectId = validateCompany(companyId);
      const window = resolveWindow(days);
      const match = { companyId: companyObjectId, createdAt: { $gte: window.start, $lte: window.end } };
      const previousMatch = { companyId: companyObjectId, createdAt: { $gte: window.previousStart, $lte: window.previousEnd } };
      const dayBucket = { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } };

      const orderDayRows = await salesOrders.aggregate([
        { $match: match },
        { $group: { _id: dayBucket, count: { $sum: 1 }, revenueMinor: { $sum: { $ifNull: ['$paidMinor', 0] } } } },
        { $sort: { _id: 1 } },
      ]);
      const appointmentDayRows = await appointments.aggregate([
        { $match: match },
        { $group: { _id: dayBucket, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]);
      const customerDayRows = await customers.aggregate([
        { $match: match },
        { $group: { _id: dayBucket, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]);

      const orderCategoryRows = await salesOrders.aggregate([
        { $match: { ...match, status: { $ne: 'cancelled' } } },
        { $unwind: '$lines' },
        {
          $lookup: {
            from: products.collection?.name || 'products',
            localField: 'lines.productId',
            foreignField: '_id',
            as: 'product',
          },
        },
        {
          $group: {
            _id: { $ifNull: [{ $first: '$product.category' }, 'Autres'] },
            count: { $sum: '$lines.quantity' },
            revenueMinor: { $sum: '$lines.lineTotalMinor' },
          },
        },
      ]);
      const appointmentCategoryRows = await appointments.aggregate([
        { $match: { ...match, status: { $nin: ['rejected', 'cancelled'] } } },
        { $unwind: '$serviceSelections' },
        { $group: { _id: { $ifNull: ['$serviceSelections.category', 'Autres'] }, count: { $sum: 1 } } },
      ]);

      const orderHourRows = await salesOrders.aggregate([
        { $match: match },
        { $group: { _id: { $hour: '$createdAt' }, count: { $sum: 1 } } },
      ]);
      const appointmentHourRows = await appointments.aggregate([
        { $match: match },
        { $group: { _id: { $hour: '$createdAt' }, count: { $sum: 1 } } },
      ]);

      const loyaltyRows = await loyaltyTransactions.aggregate([
        { $match: match },
        {
          $facet: {
            byType: [{ $group: { _id: '$type', count: { $sum: 1 }, points: { $sum: '$points' } } }],
            activeUsers: [{ $group: { _id: '$userId' } }, { $count: 'count' }],
          },
        },
      ]);
      const newMembers = await loyaltyAccounts.countDocuments({
        companyId: companyObjectId,
        createdAt: { $gte: window.start, $lte: window.end },
      });

      const reviewRows = await appreciations.aggregate([
        { $match: { companyId: companyObjectId, hiddenAt: null, rating: { $ne: null }, createdAt: { $gte: window.start, $lte: window.end } } },
        { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]);

      const previousOrderTotals = await salesOrders.aggregate([
        { $match: { ...previousMatch, status: { $ne: 'cancelled' } } },
        { $group: { _id: null, count: { $sum: 1 }, revenueMinor: { $sum: { $ifNull: ['$paidMinor', 0] } } } },
      ]);
      const previousAppointmentTotals = await appointments.aggregate([
        { $match: previousMatch },
        { $group: { _id: null, count: { $sum: 1 } } },
      ]);
      const previousCustomers = await customers.countDocuments({ companyId: companyObjectId, createdAt: { $gte: window.previousStart, $lte: window.previousEnd } });

      const series = mergeDaySeries(window.start, window.days, orderDayRows, appointmentDayRows, customerDayRows);
      const orders = series.reduce((sum, row) => sum + row.orders, 0);
      const appointmentsCount = series.reduce((sum, row) => sum + row.appointments, 0);
      const revenueMinor = series.reduce((sum, row) => sum + row.revenueMinor, 0);
      const newCustomers = series.reduce((sum, row) => sum + row.newCustomers, 0);
      const hours = mergeHours(orderHourRows, appointmentHourRows);
      const weekdays = mergeWeekdays(series);
      const loyaltyFacet = Array.isArray(loyaltyRows) ? loyaltyRows[0] || {} : {};
      const loyaltyByType = new Map((loyaltyFacet.byType || []).map((row) => [String(row._id), row]));
      const previousRevenue = Number(previousOrderTotals?.[0]?.revenueMinor || 0);
      const previousOrders = Number(previousOrderTotals?.[0]?.count || 0);
      const previousAppointments = Number(previousAppointmentTotals?.[0]?.count || 0);
      const bestDay = [...series].sort((left, right) => (right.orders + right.appointments) - (left.orders + left.appointments))[0] || null;
      const bestHour = [...hours].sort((left, right) => right.count - left.count)[0] || null;

      return {
        window: {
          days: window.days,
          start: window.start,
          end: window.end,
          previousStart: window.previousStart,
          previousEnd: window.previousEnd,
        },
        series,
        categories: mergeCategories(orderCategoryRows, appointmentCategoryRows),
        hours,
        weekdays,
        loyalty: {
          pointsEarned: Number(loyaltyByType.get('earn')?.points || 0),
          pointsRedeemed: Number(loyaltyByType.get('redeem')?.points || 0),
          newMembers: Number(newMembers) || 0,
          activeMembers: Number(loyaltyFacet.activeUsers?.[0]?.count || 0),
        },
        reviews: {
          average: Number(reviewRows?.[0]?.average || 0) || null,
          count: Number(reviewRows?.[0]?.count || 0),
        },
        comparison: {
          revenue: { current: revenueMinor, previous: previousRevenue, percent: percentageChange(revenueMinor, previousRevenue) },
          orders: { current: orders, previous: previousOrders, percent: percentageChange(orders, previousOrders) },
          appointments: { current: appointmentsCount, previous: previousAppointments, percent: percentageChange(appointmentsCount, previousAppointments) },
          customers: { current: newCustomers, previous: previousCustomers, percent: percentageChange(newCustomers, previousCustomers) },
        },
        bestDay: bestDay ? { day: bestDay.day, count: bestDay.orders + bestDay.appointments } : null,
        bestHour: bestHour && bestHour.count > 0 ? { hour: bestHour.hour, count: bestHour.count } : null,
      };
    },
  };
}

const merchantAnalyticsService = createMerchantAnalyticsService();

module.exports = {
  ALLOWED_DAYS,
  buildDaySequence,
  mergeCategories,
  mergeDaySeries,
  mergeHours,
  mergeWeekdays,
  createMerchantAnalyticsService,
  merchantAnalyticsService,
};
