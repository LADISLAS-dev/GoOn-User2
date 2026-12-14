'use strict';

const IntegrationApplication = require('../models/IntegrationApplication');
const IntegrationApiKey = require('../models/IntegrationApiKey');
const IntegrationRequestLog = require('../models/IntegrationRequestLog');
const WebhookDelivery = require('../models/WebhookDelivery');
const ConnectorInstallation = require('../models/ConnectorInstallation');
const ConnectorSyncRun = require('../models/ConnectorSyncRun');
const IntegrationMessage = require('../models/IntegrationMessage');
const { getMessageStats } = require('./integrationMessagingService');

async function getIntegrationOverview({ days = 7 } = {}) {
  const safeDays = Math.max(1, Math.min(90, Number(days) || 7));
  const since = new Date(Date.now() - safeDays * 86400000);
  const [applications, activeKeys, requests, deliveryRows, deliveries, connectors, syncs, messages] = await Promise.all([
    IntegrationApplication.countDocuments({}),
    IntegrationApiKey.countDocuments({ status: 'active' }),
    IntegrationRequestLog.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: null, total: { $sum: 1 }, errors: { $sum: { $cond: [{ $gte: ['$status', 400] }, 1, 0] } }, avgMs: { $avg: '$durationMs' } } },
    ]),
    WebhookDelivery.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$status', total: { $sum: 1 }, avgMs: { $avg: '$durationMs' } } },
    ]),
    WebhookDelivery.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: null, attempts: { $sum: '$attempts' }, avgMs: { $avg: '$durationMs' } } },
    ]),
    ConnectorInstallation.aggregate([{ $group: { _id: { category: '$category', status: '$status' }, total: { $sum: 1 } } }]),
    ConnectorSyncRun.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$status', total: { $sum: 1 }, conflicts: { $sum: '$conflicts' } } },
    ]),
    getMessageStats({ days: safeDays }),
  ]);
  const requestStats = requests[0] || { total: 0, errors: 0, avgMs: 0 };
  const deliveryByStatus = Object.fromEntries(deliveryRows.map((row) => [row._id, row.total]));
  const deliveryAttempts = deliveries[0]?.attempts || 0;
  const avgDeliveryMs = deliveries[0]?.avgMs || 0;
  const connectorStats = connectors.reduce((acc, row) => {
    const category = row._id.category || 'other';
    acc[category] = acc[category] || { installed: 0, disabled: 0, error: 0, total: 0 };
    acc[category][row._id.status] = row.total;
    acc[category].total += row.total;
    return acc;
  }, {});
  return {
    periodDays: safeDays,
    applications,
    activeKeys,
    api: {
      requests: requestStats.total,
      errors: requestStats.errors,
      errorRate: requestStats.total ? Number(((requestStats.errors / requestStats.total) * 100).toFixed(2)) : 0,
      averageLatencyMs: Number((requestStats.avgMs || 0).toFixed(1)),
    },
    webhooks: {
      total: Object.values(deliveryByStatus).reduce((sum, value) => sum + value, 0),
      delivered: deliveryByStatus.delivered || 0,
      retry: deliveryByStatus.retry || 0,
      dead: deliveryByStatus.dead || 0,
      pending: deliveryByStatus.pending || 0,
      attempts: deliveryAttempts,
      averageDurationMs: Number((avgDeliveryMs || 0).toFixed(1)),
    },
    connectors: connectorStats,
    syncs: syncs.map((row) => ({ status: row._id, total: row.total, conflicts: row.conflicts })),
    messages,
  };
}

async function getIntegrationErrors({ limit = 50 } = {}) {
  const [webhooks, requests] = await Promise.all([
    WebhookDelivery.find({ status: { $in: ['dead', 'retry'] } })
      .sort({ updatedAt: -1 }).limit(Math.max(1, Math.min(200, Number(limit) || 50)))
      .select('eventType status attempts responseStatus lastError endpointId applicationId createdAt updatedAt').lean(),
    IntegrationRequestLog.find({ status: { $gte: 400 } })
      .sort({ createdAt: -1 }).limit(Math.max(1, Math.min(200, Number(limit) || 50)))
      .select('method path status errorCode applicationId requestId createdAt').lean(),
  ]);
  return { webhooks, api: requests };
}

module.exports = { getIntegrationErrors, getIntegrationOverview };
