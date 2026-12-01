const express = require('express');
const mongoose = require('mongoose');
const BusinessTask = require('../models/BusinessTask');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { getCompanyModuleKeys } = require('../services/businessModuleService');
const { logAuditEvent } = require('../services/auditLogService');
const { normalizeBusinessTask } = require('../services/businessTaskService');

const router = express.Router();
router.use(authMiddleware);

function sendValidationError(res, error) {
  return res.status(error.status || 400).json({ error: error.message });
}

function taskModuleEnabled(company) {
  return getCompanyModuleKeys(company).includes('tasks');
}

async function validateAssignee(companyId, assigneeId) {
  if (!assigneeId) return true;
  return Boolean(await Employee.exists({ _id: assigneeId, companyId, status: 'active' }));
}

router.get('/company/:companyId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'tasks:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!taskModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Tâches n’est pas activé.' });

    const filter = { companyId: access.company._id };
    if (['todo', 'in_progress', 'blocked', 'done', 'cancelled'].includes(String(req.query.status || '').trim())) {
      filter.status = req.query.status;
    }
    if (['low', 'normal', 'high', 'urgent'].includes(String(req.query.priority || '').trim())) {
      filter.priority = req.query.priority;
    }
    const tasks = await BusinessTask.find(filter)
      .populate({ path: 'assigneeId', populate: { path: 'userId', select: 'name avatar' } })
      .sort({ dueAt: 1, updatedAt: -1 })
      .limit(200)
      .lean();
    return res.json({
      success: true,
      data: tasks,
      capabilities: { canManage: access.isOwner || access.role?.permissions?.includes('tasks:manage') },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les tâches.' });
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
      permission: 'tasks:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!taskModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Tâches n’est pas activé.' });

    let input;
    try { input = normalizeBusinessTask(req.body); } catch (error) { return sendValidationError(res, error); }
    if (!await validateAssignee(access.company._id, input.assigneeId)) {
      return res.status(400).json({ error: 'Le responsable doit appartenir à l’équipe active de cette entreprise.' });
    }
    const task = await BusinessTask.create({
      ...input,
      companyId: access.company._id,
      createdBy: access.user._id,
      updatedBy: access.user._id,
    });
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'task.create',
      entityType: 'business_task',
      entityId: task._id,
      changedFields: Object.keys(input),
    });
    return res.status(201).json({ success: true, data: task });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de créer la tâche.' });
  }
});

router.patch('/:taskId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.taskId)) {
      return res.status(400).json({ error: 'Identifiant de tâche invalide.' });
    }
    const task = await BusinessTask.findById(req.params.taskId);
    if (!task) return res.status(404).json({ error: 'Tâche introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: task.companyId,
      permission: 'tasks:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!taskModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Tâches n’est pas activé.' });

    let input;
    try { input = normalizeBusinessTask({ ...task.toObject(), ...req.body }); } catch (error) { return sendValidationError(res, error); }
    if (!await validateAssignee(access.company._id, input.assigneeId)) {
      return res.status(400).json({ error: 'Le responsable doit appartenir à l’équipe active de cette entreprise.' });
    }
    Object.assign(task, input, { updatedBy: access.user._id });
    await task.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'task.update',
      entityType: 'business_task',
      entityId: task._id,
      changedFields: Object.keys(input),
    });
    return res.json({ success: true, data: task });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de modifier la tâche.' });
  }
});

router.delete('/:taskId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.taskId)) {
      return res.status(400).json({ error: 'Identifiant de tâche invalide.' });
    }
    const task = await BusinessTask.findById(req.params.taskId);
    if (!task) return res.status(404).json({ error: 'Tâche introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: task.companyId,
      permission: 'tasks:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!taskModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Tâches n’est pas activé.' });

    task.status = 'cancelled';
    task.updatedBy = access.user._id;
    await task.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'task.cancel',
      entityType: 'business_task',
      entityId: task._id,
      changedFields: ['status'],
    });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’annuler la tâche.' });
  }
});

module.exports = router;