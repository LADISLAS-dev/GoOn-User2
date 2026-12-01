const express = require('express');
const mongoose = require('mongoose');
const BusinessWorkflow = require('../models/BusinessWorkflow');
const BusinessWorkflowRun = require('../models/BusinessWorkflowRun');
const BusinessTask = require('../models/BusinessTask');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { getCompanyModuleKeys } = require('../services/businessModuleService');
const { logAuditEvent } = require('../services/auditLogService');
const { normalizeBusinessWorkflow } = require('../services/businessWorkflowService');

const router = express.Router();
router.use(authMiddleware);

function sendValidationError(res, error) {
  return res.status(error.status || 400).json({ error: error.message });
}

function workflowsModuleEnabled(company) {
  return getCompanyModuleKeys(company).includes('workflows');
}

router.get('/company/:companyId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'workflows:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!workflowsModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Workflows n’est pas activé.' });

    const [workflows, runs] = await Promise.all([
      BusinessWorkflow.find({ companyId: access.company._id, status: 'active' }).sort({ updatedAt: -1 }).lean(),
      BusinessWorkflowRun.find({ companyId: access.company._id }).sort({ updatedAt: -1 }).limit(50).lean(),
    ]);
    const runTaskIds = runs.flatMap((run) => run.taskIds || []);
    const tasks = runTaskIds.length
      ? await BusinessTask.find({ _id: { $in: runTaskIds }, companyId: access.company._id })
        .select('title status workflowStepIndex')
        .lean()
      : [];
    const tasksByRun = new Map();
    for (const task of tasks) {
      const run = runs.find((item) => item.taskIds.some((id) => String(id) === String(task._id)));
      if (!run) continue;
      const entries = tasksByRun.get(String(run._id)) || [];
      entries.push(task);
      tasksByRun.set(String(run._id), entries);
    }
    return res.json({
      success: true,
      data: {
        workflows,
        runs: runs.map((run) => ({ ...run, tasks: tasksByRun.get(String(run._id)) || [] })),
      },
      capabilities: { canManage: access.isOwner || access.role?.permissions?.includes('workflows:manage') },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les workflows.' });
  }
});

router.post('/company/:companyId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'workflows:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!workflowsModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Workflows n’est pas activé.' });
    let input;
    try { input = normalizeBusinessWorkflow(req.body); } catch (error) { return sendValidationError(res, error); }
    const workflow = await BusinessWorkflow.create({
      ...input,
      companyId: access.company._id,
      createdBy: access.user._id,
      updatedBy: access.user._id,
    });
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'workflow.create',
      entityType: 'business_workflow',
      entityId: workflow._id,
      changedFields: Object.keys(input),
    });
    return res.status(201).json({ success: true, data: workflow });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de créer le workflow.' });
  }
});

router.post('/:workflowId/start', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.workflowId)) {
      return res.status(400).json({ error: 'Identifiant de workflow invalide.' });
    }
    const workflow = await BusinessWorkflow.findOne({ _id: req.params.workflowId, status: 'active' });
    if (!workflow) return res.status(404).json({ error: 'Workflow introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: workflow.companyId,
      permission: 'workflows:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!workflowsModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Workflows n’est pas activé.' });

    const run = await BusinessWorkflowRun.create({
      companyId: access.company._id,
      workflowId: workflow._id,
      title: workflow.title,
      startedBy: access.user._id,
    });
    let tasks = [];
    try {
      const startedAt = Date.now();
      tasks = await BusinessTask.insertMany(workflow.steps.map((step, index) => ({
        companyId: access.company._id,
        title: step.title,
        description: step.description,
        status: 'todo',
        priority: step.priority,
        dueAt: step.dueOffsetDays ? new Date(startedAt + step.dueOffsetDays * 86400000) : null,
        workflowRunId: run._id,
        workflowTitle: workflow.title,
        workflowStepIndex: index,
        createdBy: access.user._id,
        updatedBy: access.user._id,
      })));
      run.taskIds = tasks.map((task) => task._id);
      await run.save();
    } catch (error) {
      await Promise.all([
        BusinessTask.deleteMany({ workflowRunId: run._id }),
        BusinessWorkflowRun.deleteOne({ _id: run._id }),
      ]);
      throw error;
    }

    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'workflow.start',
      entityType: 'business_workflow_run',
      entityId: run._id,
      changedFields: ['taskIds'],
    });
    return res.status(201).json({ success: true, data: { ...run.toObject(), tasks } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de lancer le workflow.' });
  }
});

router.delete('/:workflowId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.workflowId)) {
      return res.status(400).json({ error: 'Identifiant de workflow invalide.' });
    }
    const workflow = await BusinessWorkflow.findById(req.params.workflowId);
    if (!workflow || workflow.status === 'archived') return res.status(404).json({ error: 'Workflow introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: workflow.companyId,
      permission: 'workflows:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!workflowsModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Workflows n’est pas activé.' });
    workflow.status = 'archived';
    workflow.updatedBy = access.user._id;
    await workflow.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'workflow.archive',
      entityType: 'business_workflow',
      entityId: workflow._id,
      changedFields: ['status'],
    });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’archiver le workflow.' });
  }
});

module.exports = router;