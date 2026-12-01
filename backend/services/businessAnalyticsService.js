const mongoose = require('mongoose');
const crypto = require('crypto');
const BusinessAnalyticsEvent = require('../models/BusinessAnalyticsEvent');
const Product = require('../models/Product');
const Company = require('../models/company');
const { registerConsumer } = require('./businessEventEngine');

const SALES_EVENT_TYPES = ['ORDER_CREATED', 'ORDER_COMPLETED', 'ORDER_CANCELLED'];

function buildBusinessAnalyticsEvent(event) {
  const companyId = String(event?.businessId || '').trim();
  const sourceEventId = String(event?.eventId || '').trim();
  const eventType = String(event?.eventType || '').trim().toUpperCase();
  const occurredAt = new Date(event?.occurredAt || event?.createdAt || Date.now());
  if (!companyId || !sourceEventId || !eventType || Number.isNaN(occurredAt.getTime())) return null;
  return {
    companyId,
    sourceEventId,
    eventType,
    ...(eventType === 'PRODUCT_VIEWED' && event?.metadata?.productId ? {
      entityType: 'product',
      entityId: String(event.metadata.productId).slice(0, 80),
      quantity: 0,
    } : {}),
    ...(eventType === 'SERVICE_VIEWED' && event?.metadata?.serviceId ? {
      entityType: 'service',
      entityId: String(event.metadata.serviceId).slice(0, 80),
      quantity: 0,
    } : {}),
    occurredAt,
    channel: String(event?.metadata?.channel || '').slice(0, 40),
  };
}

function buildBusinessAnalyticsRecords(event) {
  const base = buildBusinessAnalyticsEvent(event);
  if (!base) return [];
  const rows = [base];
  if (base.eventType === 'ORDER_COMPLETED') {
    for (const product of (Array.isArray(event?.metadata?.products) ? event.metadata.products : []).slice(0, 100)) {
      const productId = String(product?.productId || '').trim();
      const quantity = Number(product?.quantity);
      if (!productId || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
      const sourceEventId = `product-purchase:${crypto.createHash('sha256').update(`${base.sourceEventId}:${productId}`).digest('hex')}`;
      rows.push({
        ...base,
        sourceEventId,
        eventType: 'PRODUCT_PURCHASED',
        entityType: 'product',
        entityId: productId.slice(0, 80),
        quantity,
      });
    }
  }
  return rows;
}

function createBusinessAnalyticsService({ records = BusinessAnalyticsEvent, products = Product, companies = Company } = {}) {
  return {
    async consume(event) {
      const rows = buildBusinessAnalyticsRecords(event);
      if (!rows.length) return { skipped: 'invalid_analytics_event' };
      let recorded = false;
      for (const row of rows) {
        try {
          await records.create(row);
          recorded = true;
        } catch (error) {
          if (error?.code !== 11000) throw error;
        }
      }
      return recorded ? { recorded: true } : { duplicate: true };
    },

    async getCompanyEventAnalytics(companyId, { days = 90, includeSales = false, now = new Date() } = {}) {
      if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw new Error('Invalid company id');
      const windowDays = Math.max(1, Math.min(365, Math.round(Number(days) || 90)));
      const end = new Date(now);
      const start = new Date(end.getTime() - (windowDays * 24 * 60 * 60 * 1000));
      const match = { companyId: new mongoose.Types.ObjectId(String(companyId)), occurredAt: { $gte: start, $lte: end } };
      if (!includeSales) match.eventType = { $nin: SALES_EVENT_TYPES };

      const [byType, byDay] = await Promise.all([
        records.aggregate([
          { $match: match },
          { $group: { _id: '$eventType', count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
        ]),
        records.aggregate([
          { $match: match },
          { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$occurredAt', timezone: 'UTC' } }, count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ]),
      ]);

      return {
        version: 1,
        period: { days: windowDays, start, end },
        total: byType.reduce((sum, item) => sum + item.count, 0),
        byType: byType.map((item) => ({ eventType: item._id, count: item.count })),
        byDay: byDay.map((item) => ({ day: item._id, count: item.count })),
      };
    },

    async getCompanyProductAnalytics(companyId, { days = 90, includeSales = false, now = new Date() } = {}) {
      if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw new Error('Invalid company id');
      const windowDays = Math.max(1, Math.min(365, Math.round(Number(days) || 90)));
      const end = new Date(now);
      const start = new Date(end.getTime() - (windowDays * 24 * 60 * 60 * 1000));
      const match = {
        companyId: new mongoose.Types.ObjectId(String(companyId)),
        entityType: 'product',
        eventType: includeSales ? { $in: ['PRODUCT_VIEWED', 'PRODUCT_PURCHASED'] } : 'PRODUCT_VIEWED',
        occurredAt: { $gte: start, $lte: end },
      };
      const rows = await records.aggregate([
        { $match: match },
        { $group: {
          _id: '$entityId',
          views: { $sum: { $cond: [{ $eq: ['$eventType', 'PRODUCT_VIEWED'] }, 1, 0] } },
          unitsSold: { $sum: { $cond: [{ $eq: ['$eventType', 'PRODUCT_PURCHASED'] }, '$quantity', 0] } },
        } },
        { $sort: { views: -1, unitsSold: -1, _id: 1 } },
        { $limit: 50 },
      ]);
      const productIds = rows.map((row) => row._id).filter(Boolean);
      const productRows = productIds.length
        ? await products.find({ _id: { $in: productIds }, companyId }).select('_id name').lean()
        : [];
      const nameById = new Map(productRows.map((product) => [String(product._id), product.name || '']));
      return {
        version: 1,
        period: { days: windowDays, start, end },
        data: rows.map((row) => ({
          productId: String(row._id),
          name: nameById.get(String(row._id)) || '',
          views: Number(row.views) || 0,
          ...(includeSales ? { unitsSold: Number(row.unitsSold) || 0 } : {}),
        })),
      };
    },

    async getCompanyServiceAnalytics(companyId, { days = 90, now = new Date() } = {}) {
      if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw new Error('Invalid company id');
      const windowDays = Math.max(1, Math.min(365, Math.round(Number(days) || 90)));
      const end = new Date(now);
      const start = new Date(end.getTime() - (windowDays * 24 * 60 * 60 * 1000));
      const rows = await records.aggregate([
        { $match: {
          companyId: new mongoose.Types.ObjectId(String(companyId)),
          entityType: 'service',
          eventType: 'SERVICE_VIEWED',
          occurredAt: { $gte: start, $lte: end },
        } },
        { $group: { _id: '$entityId', views: { $sum: 1 } } },
        { $sort: { views: -1, _id: 1 } },
        { $limit: 50 },
      ]);
      const company = rows.length
        ? await companies.findById(companyId).select('services._id services.name').lean()
        : null;
      const nameById = new Map((company?.services || []).map((service) => [String(service._id), service.name || '']));
      return {
        version: 1,
        period: { days: windowDays, start, end },
        data: rows.map((row) => ({
          serviceId: String(row._id),
          name: nameById.get(String(row._id)) || '',
          views: Number(row.views) || 0,
        })),
      };
    },
  };
}

const defaultService = createBusinessAnalyticsService();
let consumerRegistered = false;

function registerBusinessAnalyticsConsumer() {
  if (consumerRegistered) return;
  registerConsumer({
    key: 'business-event-analytics',
    eventTypes: ['*'],
    startFrom: 'latest',
    handle: (event) => defaultService.consume(event),
  });
  consumerRegistered = true;
}

module.exports = {
  SALES_EVENT_TYPES,
  buildBusinessAnalyticsEvent,
  buildBusinessAnalyticsRecords,
  createBusinessAnalyticsService,
  registerBusinessAnalyticsConsumer,
};
