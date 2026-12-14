'use strict';

const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const User = require('../models/User');
const { resolveCompanyAccess } = require('../services/rbacService');
const { enterpriseMetricsService } = require('../services/enterprise/enterpriseMetricsService');
const { buildPlatformHealth, buildCampaignHealth, buildRewardHealth, buildAiHealth } = require('../services/enterprise/enterpriseHealthService');
const { buildCopilotResponse } = require('../services/enterprise/enterpriseCopilotService');
const { enterpriseCustomer360Service } = require('../services/enterprise/enterpriseCustomer360Service');
const { enterpriseMerchant360Service } = require('../services/enterprise/enterpriseMerchant360Service');
const { enterpriseGoalsService } = require('../services/enterprise/enterpriseGoalsService');
const { enterpriseWorkflowService } = require('../services/enterprise/enterpriseWorkflowService');
const { exportDataset, merchantRows, overviewRows } = require('../services/enterprise/enterpriseExportService');
const { enterpriseObservabilityService } = require('../services/enterprise/enterpriseObservabilityService');

const router = express.Router();
const buckets = new Map();

function sendError(res, error, fallback) {
  const status = Number(error?.status) || 500;
  return res.status(status).json({ error: status < 500 ? error.message : fallback });
}

function validId(value) {
  return mongoose.Types.ObjectId.isValid(String(value || ''));
}

function copilotLimit(limit = 20, windowMs = 60000) {
  return (req, res, next) => {
    const key = String(req.user?.uid || req.ip || 'anonymous');
    const now = Date.now();
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 5000) {
        for (const [bucketKey, value] of buckets) if (value.resetAt <= now) buckets.delete(bucketKey);
      }
      return next();
    }
    if (current.count >= limit) {
      res.set('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)));
      return res.status(429).json({ error: 'Trop de demandes au copilote. Réessayez dans une minute.', code: 'COPILOT_RATE_LIMIT' });
    }
    current.count += 1;
    return next();
  };
}

async function currentUser(req) {
  return User.findOne({ firebaseUid: req.user?.uid }).select('_id name email language').lean();
}

async function resolveMerchantAccess(req, res, companyId, permission = 'analytics:read') {
  if (!validId(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const permissions = Array.isArray(permission) ? permission : [permission];
  let lastError = null;
  for (const key of permissions) {
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId, permission: key });
    if (!access.error) {
      const user = await currentUser(req);
      if (!user) {
        res.status(401).json({ error: 'Compte utilisateur introuvable.' });
        return null;
      }
      return { access, user };
    }
    lastError = access.error;
    if (access.error.status !== 403) break;
  }
  res.status(lastError?.status || 403).json({ error: lastError?.message || 'Accès refusé.' });
  return null;
}

async function platformOverview({ days = 30, force = false } = {}) {
  const overview = await enterpriseMetricsService.getExecutiveOverview({ days, force });
  return { ...overview, health: buildPlatformHealth(overview.healthInput) };
}

function sendExport(res, { format, rows, data, title }) {
  const file = exportDataset({ format, rows, data, title });
  const extension = file.format === 'xls' ? 'xls' : file.format;
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="goon-enterprise-${Date.now()}.${extension}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  return res.send(file.body);
}

/* ---------------- Admin ---------------- */

router.get('/admin/overview', superAdminMiddleware, async (req, res) => {
  try {
    const data = await platformOverview({ days: req.query.days || 30, force: req.query.force === '1' || req.query.force === 'true' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de calculer la vue Enterprise.');
  }
});

router.get('/admin/health', superAdminMiddleware, async (req, res) => {
  try {
    const overview = await platformOverview({ days: req.query.days || 30 });
    const campaignHealth = (overview.top?.campaigns || []).slice(0, 8).map((row) => ({
      name: row.name, ...buildCampaignHealth({ targeted: Number(row.sent || 0) + Number(row.failed || 0), sent: row.sent, failed: row.failed }),
    }));
    const rewardHealth = (overview.top?.rewards || []).slice(0, 8).map((row) => ({
      title: row.title, ...buildRewardHealth({ redeemed: row.redeemed, capacity: row.capacity, active: true }),
    }));
    const ai = buildAiHealth({ acceptanceRate: 0, errors: 0, completedJobs: overview.kpis?.aiRecommendations || 0 });
    return res.json({ success: true, data: { platform: overview.health, campaigns: campaignHealth, rewards: rewardHealth, ai } });
  } catch (error) {
    return sendError(res, error, 'Impossible de calculer les scores de santé.');
  }
});

router.get('/admin/export', superAdminMiddleware, async (req, res) => {
  try {
    const overview = await platformOverview({ days: req.query.days || 30 });
    const format = String(req.query.format || 'json').toLowerCase();
    return sendExport(res, { format, rows: overviewRows(overview), data: overview, title: `GoOn Enterprise - Executive ${overview.period?.days || 30} jours` });
  } catch (error) {
    return sendError(res, error, 'Export Enterprise indisponible.');
  }
});

router.post('/admin/copilot', superAdminMiddleware, copilotLimit(), async (req, res) => {
  try {
    const question = String(req.body?.question || '').trim();
    if (question.length < 2 || question.length > 500) return res.status(400).json({ error: 'Question invalide (2 à 500 caractères).' });
    const overview = await platformOverview({ days: req.body?.days || 30 });
    const data = buildCopilotResponse({ role: 'admin', question, overview, health: overview.health });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Le copilote est indisponible.');
  }
});

router.get('/admin/customers/:userId/360', superAdminMiddleware, async (req, res) => {
  try {
    if (!validId(req.params.userId)) return res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
    const data = await enterpriseCustomer360Service.getCustomer360({ userId: req.params.userId, force: req.query.force === '1' });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Fiche client indisponible.');
  }
});

router.get('/admin/customers/:userId/export', superAdminMiddleware, async (req, res) => {
  try {
    if (!validId(req.params.userId)) return res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
    const data = await enterpriseCustomer360Service.getCustomer360({ userId: req.params.userId });
    const rows = Object.entries(data.summary || {}).map(([label, value]) => ({ section: 'Résumé', label, value: typeof value === 'object' ? JSON.stringify(value) : value }));
    return sendExport(res, { format: req.query.format || 'json', rows, data, title: `Fiche client ${data.user?.name || ''}` });
  } catch (error) {
    return sendError(res, error, 'Export de la fiche client indisponible.');
  }
});

router.get('/admin/goals', superAdminMiddleware, async (req, res) => {
  try {
    const data = await enterpriseGoalsService.listGoals({ scope: 'admin', subjectKey: 'platform', status: req.query.status });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Objectifs indisponibles.');
  }
});

router.post('/admin/goals', superAdminMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req);
    const data = await enterpriseGoalsService.createGoal({ scope: 'admin', subjectKey: 'platform', actorId: user?._id || null, input: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Création de l’objectif impossible.');
  }
});

router.patch('/admin/goals/:goalId', superAdminMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req);
    const data = await enterpriseGoalsService.updateGoal({ goalId: req.params.goalId, scope: 'admin', subjectKey: 'platform', actorId: user?._id || null, input: req.body || {} });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Mise à jour de l’objectif impossible.');
  }
});

router.post('/admin/goals/sync', superAdminMiddleware, async (req, res) => {
  try {
    const overview = await platformOverview({ days: req.body?.days || 30 });
    const data = await enterpriseGoalsService.syncGoals({ scope: 'admin', subjectKey: 'platform', metrics: overview });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Synchronisation des objectifs impossible.');
  }
});

router.get('/admin/monitoring', superAdminMiddleware, async (req, res) => {
  try {
    const data = await enterpriseObservabilityService.getMonitoring();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Monitoring indisponible.');
  }
});

/* ---------------- Merchant ---------------- */

router.get('/merchant/:companyId/overview', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const companyId = resolved.access.company._id;
    const [overview, goals] = await Promise.all([
      enterpriseMerchant360Service.getMerchant360({ companyId, force: req.query.force === '1' }),
      enterpriseGoalsService.listGoals({ scope: 'merchant', subjectKey: String(companyId) }),
    ]);
    return res.json({ success: true, data: { ...overview, goals } });
  } catch (error) {
    return sendError(res, error, 'Vue Business Intelligence indisponible.');
  }
});

router.get('/merchant/:companyId/goals', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const data = await enterpriseGoalsService.listGoals({ scope: 'merchant', subjectKey: String(resolved.access.company._id), status: req.query.status });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Objectifs indisponibles.');
  }
});

router.post('/merchant/:companyId/goals', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await enterpriseGoalsService.createGoal({ scope: 'merchant', subjectKey: String(resolved.access.company._id), actorId: resolved.user._id, input: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Création de l’objectif impossible.');
  }
});

router.patch('/merchant/:companyId/goals/:goalId', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await enterpriseGoalsService.updateGoal({ goalId: req.params.goalId, scope: 'merchant', subjectKey: String(resolved.access.company._id), actorId: resolved.user._id, input: req.body || {} });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Mise à jour de l’objectif impossible.');
  }
});

router.post('/merchant/:companyId/goals/sync', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const companyId = resolved.access.company._id;
    const overview = await enterpriseMerchant360Service.getMerchant360({ companyId });
    const data = await enterpriseGoalsService.syncGoals({ scope: 'merchant', subjectKey: String(companyId), metrics: overview });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Synchronisation des objectifs impossible.');
  }
});

router.get('/merchant/:companyId/export', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const overview = await enterpriseMerchant360Service.getMerchant360({ companyId: resolved.access.company._id });
    return sendExport(res, { format: req.query.format || 'json', rows: merchantRows(overview), data: overview, title: `GoOn BI - ${overview.company?.name || 'Commerce'}` });
  } catch (error) {
    return sendError(res, error, 'Export Business Intelligence indisponible.');
  }
});

router.post('/merchant/:companyId/copilot', authMiddleware, copilotLimit(), async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const question = String(req.body?.question || '').trim();
    if (question.length < 2 || question.length > 500) return res.status(400).json({ error: 'Question invalide (2 à 500 caractères).' });
    const merchant = await enterpriseMerchant360Service.getMerchant360({ companyId: resolved.access.company._id });
    const data = buildCopilotResponse({ role: 'merchant', question, merchant });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Le copilote est indisponible.');
  }
});

router.get('/merchant/:companyId/workflows', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const data = await enterpriseWorkflowService.listWorkflows({ companyId: resolved.access.company._id, status: req.query.status });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Workflows indisponibles.');
  }
});

router.post('/merchant/:companyId/workflows', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await enterpriseWorkflowService.createWorkflow({ companyId: resolved.access.company._id, actorId: resolved.user._id, input: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Création du workflow impossible.');
  }
});

router.patch('/merchant/:companyId/workflows/:workflowId', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await enterpriseWorkflowService.updateWorkflow({ workflowId: req.params.workflowId, companyId: resolved.access.company._id, actorId: resolved.user._id, input: req.body || {} });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Mise à jour du workflow impossible.');
  }
});

router.delete('/merchant/:companyId/workflows/:workflowId', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await enterpriseWorkflowService.archiveWorkflow({ workflowId: req.params.workflowId, companyId: resolved.access.company._id, actorId: resolved.user._id });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Archivage du workflow impossible.');
  }
});

router.post('/merchant/:companyId/workflows/:workflowId/simulate', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const data = await enterpriseWorkflowService.simulate({ workflowId: req.params.workflowId, companyId: resolved.access.company._id, context: req.body?.context || {} });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Simulation impossible.');
  }
});

router.post('/merchant/:companyId/workflows/:workflowId/run', authMiddleware, copilotLimit(10), async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await enterpriseWorkflowService.execute({
      workflowId: req.params.workflowId,
      companyId: resolved.access.company._id,
      actorId: resolved.user._id,
      idempotencyKey: req.body?.idempotencyKey || req.get('Idempotency-Key'),
      context: req.body?.context || {},
      confirm: req.body?.confirm === true,
    });
    return res.status(data.replayed ? 200 : 201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Exécution du workflow impossible.');
  }
});

router.get('/merchant/:companyId/workflows/:workflowId/runs', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const data = await enterpriseWorkflowService.listRuns({ workflowId: req.params.workflowId, companyId: resolved.access.company._id, limit: req.query.limit });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Historique indisponible.');
  }
});

/* ---------------- Customer ---------------- */

router.get('/me/360', authMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    const data = await enterpriseCustomer360Service.getCustomer360({ userId: user._id, force: req.query.force === '1' });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Votre espace évolution est indisponible.');
  }
});

router.post('/me/copilot', authMiddleware, copilotLimit(), async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    const question = String(req.body?.question || '').trim();
    if (question.length < 2 || question.length > 500) return res.status(400).json({ error: 'Question invalide (2 à 500 caractères).' });
    const customer = await enterpriseCustomer360Service.getCustomer360({ userId: user._id });
    const data = buildCopilotResponse({ role: 'customer', question, customer });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Le copilote est indisponible.');
  }
});

router.get('/me/goals', authMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    const data = await enterpriseGoalsService.listGoals({ scope: 'customer', subjectKey: String(user._id), status: req.query.status });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Objectifs indisponibles.');
  }
});

router.post('/me/goals', authMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    const data = await enterpriseGoalsService.createGoal({ scope: 'customer', subjectKey: String(user._id), actorId: user._id, input: { ...(req.body || {}), metric: req.body?.metric || 'orders' } });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Création de l’objectif impossible.');
  }
});

router.post('/me/goals/sync', authMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    const customer = await enterpriseCustomer360Service.getCustomer360({ userId: user._id });
    const data = await enterpriseGoalsService.syncGoals({ scope: 'customer', subjectKey: String(user._id), metrics: customer.summary });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Synchronisation des objectifs impossible.');
  }
});

router.get('/me/export', authMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    const data = await enterpriseCustomer360Service.getCustomer360({ userId: user._id });
    const rows = Object.entries(data.summary || {}).map(([label, value]) => ({ section: 'Mon évolution', label, value: typeof value === 'object' ? JSON.stringify(value) : value }));
    return sendExport(res, { format: req.query.format || 'json', rows, data, title: 'Mon évolution GoOn' });
  } catch (error) {
    return sendError(res, error, 'Export indisponible.');
  }
});

module.exports = router;
