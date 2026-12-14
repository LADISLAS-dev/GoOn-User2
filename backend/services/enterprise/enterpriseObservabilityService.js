'use strict';

const mongoose = require('mongoose');
const AIJob = require('../../models/AIJob');
const AuditLog = require('../../models/AuditLog');
const EnterpriseWorkflowRun = require('../../models/EnterpriseWorkflowRun');
const EnterpriseSnapshot = require('../../models/EnterpriseSnapshot');
const metrics = require('../../utils/metrics');

function createEnterpriseObservabilityService({
  aiJobs = AIJob, auditLogs = AuditLog, workflowRuns = EnterpriseWorkflowRun,
  snapshots = EnterpriseSnapshot, runtime = metrics, now = () => new Date(),
} = {}) {
  return {
    async getMonitoring({ companyId = null } = {}) {
      const since = new Date(now().getTime() - 24 * 60 * 60 * 1000);
      const workflowFilter = companyId ? { companyId, createdAt: { $gte: since } } : { createdAt: { $gte: since } };
      const [aiFacet, workflowFacet, snapshotFacet, auditRows] = await Promise.all([
        aiJobs.aggregate([
          { $match: { createdAt: { $gte: since } } },
          { $facet: {
            byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
            failures: [{ $match: { status: 'failed' } }, { $sort: { createdAt: -1 } }, { $limit: 10 }, { $project: { moduleKey: 1, error: 1, attempts: 1, createdAt: 1 } }],
          } },
        ]),
        workflowRuns.aggregate([
          { $match: workflowFilter },
          { $facet: {
            byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
            failures: [{ $match: { status: { $in: ['failed', 'partial'] } } }, { $sort: { createdAt: -1 } }, { $limit: 10 }, { $project: { workflowId: 1, status: 1, error: 1, createdAt: 1 } }],
          } },
        ]),
        snapshots.aggregate([
          { $facet: {
            total: [{ $count: 'count' }],
            fresh: [{ $match: { expiresAt: { $gt: now() } } }, { $count: 'count' }],
          } },
        ]),
        auditLogs.find(companyId ? { companyId } : {}).select('action entityType entityId actorType reason createdAt scope').sort({ createdAt: -1 }).limit(30).lean(),
      ]);
      const ai = aiFacet?.[0] || {};
      const workflow = workflowFacet?.[0] || {};
      const snapshot = snapshotFacet?.[0] || {};
      const aiStatus = Object.fromEntries((ai.byStatus || []).map((row) => [row._id, Number(row.count) || 0]));
      const workflowStatus = Object.fromEntries((workflow.byStatus || []).map((row) => [row._id, Number(row.count) || 0]));
      const dbState = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
      const workers = typeof runtime.getWorkerStatuses === 'function' ? runtime.getWorkerStatuses() : {};
      const processSnapshot = typeof runtime.getSnapshot === 'function' ? runtime.getSnapshot() : {};
      const alerts = [];
      if (dbState !== 'connected') alerts.push({ key: 'db_down', severity: 'critical', text: 'Base de données non connectée.' });
      if (Number(aiStatus.failed || 0) > 0) alerts.push({ key: 'ai_failures', severity: 'warning', text: `${aiStatus.failed} job(s) IA en échec sur 24 h.` });
      if (Number(workflowStatus.failed || 0) > 0) alerts.push({ key: 'workflow_failures', severity: 'warning', text: `${workflowStatus.failed} exécution(s) de workflow en échec sur 24 h.` });
      for (const [name, up] of Object.entries(workers)) {
        if (!up) alerts.push({ key: `worker_${name}`, severity: 'warning', text: `Worker ${name} arrêté.` });
      }
      return {
        generatedAt: now(),
        database: { state: dbState, readyState: mongoose.connection.readyState },
        workers: { total: Object.keys(workers).length, down: Object.values(workers).filter((up) => !up).length, statuses: workers },
        queue: {
          ai: { byStatus: aiStatus, failures: ai.failures || [] },
          workflows: { byStatus: workflowStatus, failures: workflow.failures || [] },
        },
        cache: { snapshots: Number(snapshot.total?.[0]?.count || 0), fresh: Number(snapshot.fresh?.[0]?.count || 0) },
        performance: {
          uptimeSeconds: Math.round(process.uptime()),
          memoryRssBytes: process.memoryUsage().rss,
          routes: processSnapshot.routes || {},
        },
        audit: { recent: auditRows },
        alerts,
        health: alerts.some((row) => row.severity === 'critical') ? 'critical' : alerts.length ? 'degraded' : 'ok',
        notes: ['Les workers sont déclarés par le processus courant.', 'Les files IA et workflows sont lues en base, sans calcul lourd.'],
      };
    },
  };
}

const enterpriseObservabilityService = createEnterpriseObservabilityService();

module.exports = { createEnterpriseObservabilityService, enterpriseObservabilityService };
