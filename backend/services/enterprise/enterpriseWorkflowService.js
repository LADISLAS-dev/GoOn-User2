'use strict';

const mongoose = require('mongoose');
const Company = require('../../models/company');
const BusinessTask = require('../../models/BusinessTask');
const Notification = require('../../models/Notification');
const EnterpriseWorkflow = require('../../models/EnterpriseWorkflow');
const EnterpriseWorkflowRun = require('../../models/EnterpriseWorkflowRun');
const {
  ACTION_TYPES, CONDITION_FIELDS, OPERATORS, STATUSES, TRIGGER_TYPES,
} = require('../../models/EnterpriseWorkflow');

const MAX_CONDITIONS = 20;
const MAX_ACTIONS = 20;

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeCondition(input = {}) {
  const field = String(input.field || '');
  const operator = String(input.operator || '');
  if (!CONDITION_FIELDS.includes(field)) throw invalid(`Condition inconnue : ${field || 'vide'}.`);
  if (!OPERATORS.includes(operator)) throw invalid(`Opérateur inconnu : ${operator || 'vide'}.`);
  if (input.value === undefined || input.value === null) throw invalid('Valeur de condition manquante.');
  if (operator === 'in' && !Array.isArray(input.value)) throw invalid('La valeur de l’opérateur « in » doit être une liste.');
  return { field, operator, value: input.value };
}

function normalizeAction(input = {}) {
  const type = String(input.type || '');
  if (!ACTION_TYPES.includes(type)) throw invalid(`Action inconnue : ${type || 'vide'}.`);
  const title = String(input.title || '').trim().slice(0, 120);
  const message = String(input.message || '').trim().slice(0, 1000);
  if (['create_task', 'notify_merchant', 'send_notification', 'send_campaign', 'create_coupon', 'send_email', 'send_sms'].includes(type) && !title) {
    throw invalid(`Le titre est requis pour l’action ${type}.`);
  }
  const delayMinutes = Number(input.delayMinutes) || 0;
  if (delayMinutes < 0 || delayMinutes > 10080) throw invalid('Le délai doit être compris entre 0 et 10 080 minutes.');
  return { type, title, message, delayMinutes, config: input.config && typeof input.config === 'object' ? input.config : {} };
}

function normalizeWorkflowInput(input = {}, { partial = false } = {}) {
  const output = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
  if (!partial || has('name')) {
    const name = String(input.name || '').trim();
    if (name.length < 2 || name.length > 120) throw invalid('Le nom du workflow doit contenir de 2 à 120 caractères.');
    output.name = name;
  }
  if (!partial || has('description')) output.description = String(input.description || '').trim().slice(0, 500);
  if (!partial || has('status')) {
    const status = String(input.status || 'draft');
    if (!STATUSES.includes(status)) throw invalid('Statut de workflow invalide.');
    output.status = status;
  }
  if (!partial || has('trigger')) {
    const trigger = input.trigger || { type: 'manual', config: {} };
    if (!TRIGGER_TYPES.includes(trigger.type)) throw invalid('Déclencheur invalide.');
    output.trigger = { type: trigger.type, config: trigger.config && typeof trigger.config === 'object' ? trigger.config : {} };
  }
  if (!partial || has('conditions')) {
    const conditions = asArray(input.conditions).map(normalizeCondition);
    if (conditions.length > MAX_CONDITIONS) throw invalid(`Maximum ${MAX_CONDITIONS} conditions.`);
    output.conditions = conditions;
  }
  if (!partial || has('actions')) {
    const actions = asArray(input.actions).map(normalizeAction);
    if (actions.length > MAX_ACTIONS) throw invalid(`Maximum ${MAX_ACTIONS} actions.`);
    output.actions = actions;
  }
  if (has('approvalRequired')) output.approvalRequired = input.approvalRequired !== false;
  return output;
}

function compare(fieldValue, operator, expected) {
  if (fieldValue === undefined || fieldValue === null) return { matched: false, reason: 'donnée absente' };
  switch (operator) {
    case 'eq': return { matched: String(fieldValue) === String(expected), reason: `${fieldValue} = ${expected}` };
    case 'neq': return { matched: String(fieldValue) !== String(expected), reason: `${fieldValue} ≠ ${expected}` };
    case 'gte': return { matched: Number(fieldValue) >= Number(expected), reason: `${fieldValue} ≥ ${expected}` };
    case 'lte': return { matched: Number(fieldValue) <= Number(expected), reason: `${fieldValue} ≤ ${expected}` };
    case 'gt': return { matched: Number(fieldValue) > Number(expected), reason: `${fieldValue} > ${expected}` };
    case 'lt': return { matched: Number(fieldValue) < Number(expected), reason: `${fieldValue} < ${expected}` };
    case 'in': return { matched: expected.map(String).includes(String(fieldValue)), reason: `${fieldValue} ∈ [${expected.join(', ')}]` };
    case 'contains': return { matched: String(fieldValue).toLowerCase().includes(String(expected).toLowerCase()), reason: `${fieldValue} contient ${expected}` };
    default: return { matched: false, reason: 'opérateur inconnu' };
  }
}

function evaluateConditions(conditions = [], context = {}) {
  const rows = asArray(conditions).map((condition) => {
    const result = compare(context[condition.field], condition.operator, condition.value);
    return { ...condition, ...result };
  });
  return { matched: rows.every((row) => row.matched), rows };
}

function simulateActions(actions = []) {
  return asArray(actions).map((action, index) => ({
    index,
    type: action.type,
    title: action.title,
    wouldExecute: true,
    execution: ['create_task', 'notify_merchant', 'send_notification'].includes(action.type) ? 'immediate_after_confirmation' : 'queued_requires_adapter',
    note: ['create_task', 'notify_merchant', 'send_notification'].includes(action.type)
      ? 'Action interne disponible après confirmation.'
      : 'Aucun adaptateur externe configuré. L’action sera seulement mise en file, jamais envoyée automatiquement.',
  }));
}

function defaultContext() {
  return { segment: 'gold', days_since_purchase: 35, total_orders: 3, lifetime_points: 500, health_score: 55, city: 'Dakar', reward_redemptions: 1, average_basket_minor: 1500 };
}

function createEnterpriseWorkflowService({
  workflows = EnterpriseWorkflow, runs = EnterpriseWorkflowRun, companies = Company,
  tasks = BusinessTask, notifications = Notification, now = () => new Date(),
} = {}) {
  async function loadOwned({ workflowId, companyId }) {
    if (!mongoose.Types.ObjectId.isValid(String(workflowId))) throw invalid('Identifiant de workflow invalide.');
    if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
    const workflow = await workflows.findOne({ _id: workflowId, companyId }).lean();
    if (!workflow) throw invalid('Workflow introuvable.', 404);
    return workflow;
  }

  return {
    async listWorkflows({ companyId, status = '' }) {
      if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
      const filter = { companyId };
      if (STATUSES.includes(status)) filter.status = status;
      return workflows.find(filter).sort({ updatedAt: -1 }).limit(100).lean();
    },

    async createWorkflow({ companyId, actorId, input = {} }) {
      if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
      if (!mongoose.Types.ObjectId.isValid(String(actorId))) throw invalid('Auteur invalide.');
      const fields = normalizeWorkflowInput(input);
      if (fields.status === 'active' && !fields.actions?.length) throw invalid('Un workflow actif doit contenir au moins une action.');
      const record = await workflows.create({ ...fields, companyId, createdBy: actorId, updatedBy: actorId });
      return record.toObject();
    },

    async updateWorkflow({ workflowId, companyId, actorId, input = {} }) {
      const existing = await loadOwned({ workflowId, companyId });
      const fields = normalizeWorkflowInput(input, { partial: true });
      if (fields.status === 'active' && !(fields.actions || existing.actions || []).length) throw invalid('Un workflow actif doit contenir au moins une action.');
      const updated = await workflows.findOneAndUpdate(
        { _id: workflowId, companyId },
        { $set: { ...fields, updatedBy: actorId }, $inc: { version: 1 } },
        { new: true, runValidators: true },
      ).lean();
      return updated;
    },

    async archiveWorkflow({ workflowId, companyId, actorId }) {
      await loadOwned({ workflowId, companyId });
      return workflows.findOneAndUpdate(
        { _id: workflowId, companyId },
        { $set: { status: 'paused', archivedAt: now(), updatedBy: actorId }, $inc: { version: 1 } },
        { new: true },
      ).lean();
    },

    async simulate({ workflowId, companyId, context = {} }) {
      const workflow = await loadOwned({ workflowId, companyId });
      const evaluation = evaluateConditions(workflow.conditions, { ...defaultContext(), ...context });
      const projected = simulateActions(workflow.actions);
      const run = await runs.create({
        workflowId, workflowVersion: workflow.version, companyId,
        idempotencyKey: `sim:${workflowId}:${now().getTime()}:${Math.random().toString(36).slice(2, 8)}`,
        mode: 'simulation', status: 'simulated', matched: evaluation.matched,
        context: { ...defaultContext(), ...context }, conditionResults: evaluation.rows, actionResults: projected,
        finishedAt: now(),
      });
      await workflows.updateOne({ _id: workflowId }, { $set: { lastSimulationAt: now() } });
      return {
        runId: run._id, mode: 'simulation', matched: evaluation.matched, conditions: evaluation.rows,
        actions: projected, executed: false,
        message: 'Simulation uniquement. Aucune action réelle n’a été exécutée.',
      };
    },

    async execute({ workflowId, companyId, actorId, idempotencyKey, context = {}, confirm = false }) {
      if (confirm !== true) throw invalid('Confirmation explicite requise avant toute exécution.', 409);
      if (!String(idempotencyKey || '').trim()) throw invalid('Clé d’idempotence requise.', 400);
      if (String(idempotencyKey).length > 180) throw invalid('Clé d’idempotence trop longue.');
      const workflow = await loadOwned({ workflowId, companyId });
      if (workflow.status !== 'active') throw invalid('Le workflow doit être actif et confirmé.', 409);
      const existingRun = await runs.findOne({ idempotencyKey }).lean();
      if (existingRun) return { replayed: true, run: existingRun };
      const company = await companies.findById(companyId).select('ownerId name').lean();
      const run = await runs.create({
        workflowId, workflowVersion: workflow.version, companyId, idempotencyKey,
        mode: 'execution', status: 'executed', matched: false,
        context: { ...defaultContext(), ...context }, startedAt: now(),
      });
      const evaluation = evaluateConditions(workflow.conditions, { ...defaultContext(), ...context });
      if (!evaluation.matched) {
        run.status = 'skipped';
        run.conditionResults = evaluation.rows;
        run.finishedAt = now();
        await run.save();
        return { replayed: false, run: run.toObject(), executed: false, reason: 'Conditions non remplies.' };
      }

      const results = [];
      for (let index = 0; index < workflow.actions.length; index += 1) {
        const action = workflow.actions[index];
        try {
          if (action.type === 'create_task') {
            const task = await tasks.create({
              companyId, title: action.title || 'Tâche Enterprise',
              description: action.message || `Créée par le workflow ${workflow.name}.`,
              priority: action.config?.priority || 'normal',
              dueAt: action.delayMinutes ? new Date(now().getTime() + action.delayMinutes * 60000) : null,
              createdBy: actorId, updatedBy: actorId,
              workflowTitle: workflow.name, workflowStepIndex: Math.min(index, 11),
            });
            results.push({ index, type: action.type, status: 'executed', taskId: task._id });
          } else if (action.type === 'notify_merchant' || action.type === 'send_notification') {
            const receiverId = action.type === 'notify_merchant' ? company?.ownerId : (context.customerUserId || null);
            if (!receiverId) {
              results.push({ index, type: action.type, status: 'skipped', reason: 'Destinataire absent du contexte.' });
            } else {
              const notification = await notifications.create({
                companyId, receiverId, senderType: 'system', senderName: 'GoOn Enterprise',
                title: action.title, message: action.message || action.title,
                type: 'enterprise_workflow', priority: 'normal',
                idempotencyKey: `${idempotencyKey}:${index}`.slice(0, 256),
              });
              results.push({ index, type: action.type, status: 'executed', notificationId: notification._id });
            }
          } else if (action.type === 'wait') {
            results.push({ index, type: action.type, status: 'scheduled', executeAfter: new Date(now().getTime() + (action.delayMinutes || 0) * 60000) });
          } else {
            results.push({
              index, type: action.type, status: 'queued_adapter_required',
              reason: 'Aucun adaptateur configuré. Action non envoyée. Une confirmation et une configuration sont requises.',
            });
          }
        } catch (error) {
          results.push({ index, type: action.type, status: 'failed', error: String(error?.message || 'Erreur').slice(0, 300) });
        }
      }
      run.matched = true;
      run.conditionResults = evaluation.rows;
      run.actionResults = results;
      run.status = results.some((row) => row.status === 'failed') ? 'partial' : 'executed';
      run.finishedAt = now();
      await run.save();
      await workflows.updateOne({ _id: workflowId }, { $set: { lastRunAt: now() }, $inc: { runCount: 1 } });
      return { replayed: false, run: run.toObject(), executed: true, actions: results };
    },

    async listRuns({ workflowId, companyId, limit = 50 }) {
      await loadOwned({ workflowId, companyId });
      return runs.find({ workflowId, companyId }).sort({ createdAt: -1 }).limit(Math.min(200, Math.max(1, Number(limit) || 50))).lean();
    },
  };
}

const enterpriseWorkflowService = createEnterpriseWorkflowService();

module.exports = {
  compare,
  createEnterpriseWorkflowService,
  defaultContext,
  enterpriseWorkflowService,
  evaluateConditions,
  normalizeAction,
  normalizeCondition,
  normalizeWorkflowInput,
  simulateActions,
};
