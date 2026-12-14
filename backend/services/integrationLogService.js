'use strict';

const IntegrationLog = require('../models/IntegrationLog');

async function logIntegration(action, {
  level = 'info',
  companyId = null,
  applicationId = null,
  connectorKey = '',
  actorId = null,
  message = '',
  metadata = {},
} = {}) {
  try {
    return await IntegrationLog.create({
      level,
      action,
      companyId,
      applicationId,
      connectorKey,
      actorId,
      message: String(message || '').slice(0, 500),
      metadata: metadata && typeof metadata === 'object' ? metadata : {},
    });
  } catch (_) {
    return null;
  }
}

async function listIntegrationLogs({ companyId, applicationId, level, action, limit = 100 } = {}) {
  const filter = {};
  if (companyId) filter.companyId = companyId;
  if (applicationId) filter.applicationId = applicationId;
  if (['info', 'warn', 'error'].includes(level)) filter.level = level;
  if (action) filter.action = action;
  return IntegrationLog.find(filter).sort({ createdAt: -1 }).limit(Math.max(1, Math.min(500, Number(limit) || 100))).lean();
}

module.exports = { listIntegrationLogs, logIntegration };
