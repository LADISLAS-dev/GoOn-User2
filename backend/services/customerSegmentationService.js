const mongoose = require('mongoose');
const Customer = require('../models/Customer');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');

const MAX_ROWS = 5000;
const MAX_APPOINTMENTS = 3000;

const SEGMENT_META = {
  champions: {
    label: 'Champions',
    description: 'Clients récents, fréquents et à forte dépense.',
  },
  loyal: {
    label: 'Fidèles',
    description: 'Clients réguliers qui reviennent souvent.',
  },
  regulier: {
    label: 'Réguliers',
    description: 'Clients actifs avec une fréquence modérée.',
  },
  a_risque: {
    label: 'À risque',
    description: 'Clients fréquents qui ne sont pas revenus récemment.',
  },
  dormant: {
    label: 'Dormants',
    description: 'Clients sans achat récent, à réactiver.',
  },
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
}

function daysBetween(from, to) {
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 999;
  return Math.max(0, Math.floor((end - start) / (24 * 60 * 60 * 1000)));
}

function recencyScore(days) {
  if (days <= 7) return 5;
  if (days <= 30) return 4;
  if (days <= 60) return 3;
  if (days <= 90) return 2;
  return 1;
}

function frequencyScore(count) {
  if (count >= 10) return 5;
  if (count >= 5) return 4;
  if (count >= 3) return 3;
  if (count >= 2) return 2;
  return 1;
}

function monetaryScore(spendMinor, averageSpendMinor) {
  if (spendMinor <= 0) return 1;
  if (averageSpendMinor <= 0) return 2;
  if (spendMinor >= averageSpendMinor * 3) return 5;
  if (spendMinor >= averageSpendMinor * 2) return 4;
  if (spendMinor >= averageSpendMinor) return 3;
  return 2;
}

function classifySegment({ recency, frequency, monetary = 3 }) {
  if (recency >= 4 && frequency >= 3 && monetary >= 3) return 'champions';
  if (recency >= 3 && frequency >= 3) return 'loyal';
  if (recency >= 2 && frequency >= 2) return 'regulier';
  if (recency <= 2 && frequency >= 3) return 'a_risque';
  return 'dormant';
}

function buildCustomerProfiles({ customers = [], orders = [], now = new Date() } = {}) {
  const paidByCustomer = new Map();
  for (const order of orders) {
    if (order?.status === 'cancelled') continue;
    if (!order?.customerId) continue;
    const key = String(order.customerId);
    if (!paidByCustomer.has(key)) paidByCustomer.set(key, []);
    paidByCustomer.get(key).push(order);
  }
  const rows = customers.map((customer) => {
    const key = String(customer._id);
    const customerOrders = paidByCustomer.get(key) || [];
    const spendMinor = customerOrders.reduce((total, order) => total + (Number(order.paidMinor) || 0), 0);
    const lastOrderAt = customerOrders.reduce((latest, order) => {
      const value = new Date(order.createdAt).getTime();
      return Number.isNaN(value) ? latest : Math.max(latest, value);
    }, 0);
    const fallback = customer.updatedAt || customer.createdAt;
    const lastVisitAt = lastOrderAt ? new Date(lastOrderAt) : (fallback ? new Date(fallback) : null);
    return {
      id: key,
      name: customer.name || '',
      createdAt: customer.createdAt,
      frequency: customerOrders.length,
      spendMinor,
      lastVisitAt,
      daysSinceVisit: lastVisitAt ? daysBetween(lastVisitAt, now) : 999,
    };
  });
  const spendValues = rows.filter((row) => row.spendMinor > 0).map((row) => row.spendMinor);
  const averageSpendMinor = spendValues.length
    ? spendValues.reduce((total, value) => total + value, 0) / spendValues.length
    : 0;
  return rows.map((row) => {
    const recency = recencyScore(row.daysSinceVisit);
    const frequency = frequencyScore(row.frequency);
    const monetary = monetaryScore(row.spendMinor, averageSpendMinor);
    return {
      ...row,
      recency,
      frequency: frequency,
      monetary,
      segment: classifySegment({ recency, frequency, monetary }),
    };
  });
}

function summarizeSegments(profiles = []) {
  const total = profiles.length;
  const segments = Object.keys(SEGMENT_META).map((key) => {
    const rows = profiles.filter((profile) => profile.segment === key);
    const revenueMinor = rows.reduce((sum, row) => sum + row.spendMinor, 0);
    return {
      key,
      label: SEGMENT_META[key].label,
      description: SEGMENT_META[key].description,
      count: rows.length,
      share: total ? Math.round((rows.length / total) * 1000) / 10 : 0,
      revenueMinor,
      averageSpendMinor: rows.length ? Math.round(revenueMinor / rows.length) : 0,
    };
  });
  return { total, segments };
}

function createCustomerSegmentationService({
  customers = Customer,
  salesOrders = SalesOrder,
  appointments = Appointment,
  now = () => new Date(),
} = {}) {
  return {
    async getSegments({ companyId } = {}) {
      if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
        throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
      }
      const objectId = new mongoose.Types.ObjectId(String(companyId));
      const generatedAt = now();
      const since = new Date(generatedAt.getTime() - 365 * 24 * 60 * 60 * 1000);
      const [customerRows, orderRows, appointmentRows] = await Promise.all([
        customers.find({ companyId: objectId }).select('_id name createdAt updatedAt').limit(MAX_ROWS).lean(),
        salesOrders.find({ companyId: objectId, createdAt: { $gte: since }, status: { $ne: 'cancelled' } })
          .select('customerId paidMinor status createdAt').limit(MAX_ROWS).lean(),
        appointments.find({ companyId: objectId, createdAt: { $gte: since }, status: { $in: ['accepted', 'completed'] } })
          .select('senderId paidMinor status createdAt').limit(MAX_APPOINTMENTS).lean(),
      ]);
      const profiles = buildCustomerProfiles({ customers: customerRows, orders: orderRows, now: generatedAt });
      const summary = summarizeSegments(profiles);
      return {
        simulated: true,
        version: 1,
        source: 'customer_segmentation_rfm_v1',
        generatedAt,
        period: { days: 365, start: since, end: generatedAt },
        total: summary.total,
        segments: summary.segments,
        appointmentsAnalyzed: appointmentRows.length,
      };
    },
  };
}

module.exports = {
  SEGMENT_META,
  buildCustomerProfiles,
  classifySegment,
  createCustomerSegmentationService,
  customerSegmentationService: createCustomerSegmentationService(),
  summarizeSegments,
};
