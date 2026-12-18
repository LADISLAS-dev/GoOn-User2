const AIWorkflow = require('../../models/AIWorkflow');
const eventBusService = require('../eventBusService');
const actionPlannerService = require('./actionPlannerService');
const {
  ACTION_TYPES,
  asArray,
  createRecord,
  findOneLean,
  invalidInput,
  isValidObjectId,
  normalizeActionType,
  normalizeNow,
  requireObjectId,
  resolveModels,
  safeFindLean,
  safeFindOneLean,
  toPlain,
  truncate,
  updateActionRecord,
} = require('./actionCore');

const WORKFLOW_TRIGGERS = AIWorkflow.WORKFLOW_TRIGGERS || [
  'meeting.completed',
  'meeting.summary.ready',
  'meeting.actions.generated',
  'meeting.crm.updated',
  'ai.followup.generated',
  'customer.created',
  'invoice.pending',
  'appointment.created',
];

const DEFAULT_WORKFLOW_TEMPLATES = Object.freeze([
  {
    triggerEvent: 'meeting.completed',
    name: 'Après réunion — compte rendu, tâches et email de suivi',
    description: 'Propose le compte rendu, les tâches et un brouillon d’email après une réunion terminée.',
    steps: [
      { actionType: 'generate_document', title: 'Créer le compte rendu', requiresApproval: true },
      { actionType: 'create_task', title: 'Créer les tâches de la réunion', requiresApproval: true },
      { actionType: 'send_email', title: 'Préparer l’email de suivi', requiresApproval: true },
    ],
  },
  {
    triggerEvent: 'customer.created',
    name: 'Nouveau client — briefing client',
    description: 'Propose un briefing client structuré dès qu’un client est créé.',
    steps: [
      {
        actionType: 'generate_document',
        title: 'Créer le briefing client',
        payload: { documentType: 'synthesis', title: 'Briefing client', source: 'customer.created' },
        requiresApproval: true,
      },
    ],
  },
  {
    triggerEvent: 'invoice.pending',
    name: 'Facture en attente — rappel',
    description: 'Propose un rappel interne pour suivre une facture en attente.',
    steps: [
      {
        actionType: 'create_reminder',
        title: 'Rappel facture en attente',
        payload: { title: 'Relancer une facture en attente', message: 'Vérifier et relancer la facture en attente.' },
        requiresApproval: true,
      },
    ],
  },
]);

function getWorkflowTemplates() {
  return DEFAULT_WORKFLOW_TEMPLATES.map((template) => ({
    ...template,
    source: 'template',
    enabled: false,
    approvalStatus: 'pending',
  }));
}

function normalizeTriggerEvent(value) {
  const eventType = String(value || '').trim();
  if (!WORKFLOW_TRIGGERS.includes(eventType)) {
    throw invalidInput(`Événement déclencheur invalide. Valeurs acceptées : ${WORKFLOW_TRIGGERS.join(', ')}.`, 400, 'INVALID_WORKFLOW_TRIGGER');
  }
  return eventType;
}

function normalizeWorkflowSteps(steps = []) {
  const list = asArray(steps);
  if (!list.length || list.length > 12) {
    throw invalidInput('Un workflow doit contenir de 1 à 12 étapes.', 400, 'INVALID_WORKFLOW_STEPS');
  }
  return list.map((raw) => {
    const step = raw && typeof raw === 'object' ? raw : {};
    const actionType = normalizeActionType(step.actionType);
    const payload = step.payload && typeof step.payload === 'object' && !Array.isArray(step.payload)
      ? JSON.parse(JSON.stringify(step.payload))
      : {};
    return {
      actionType,
      title: truncate(step.title || step.name || `Action ${actionType}`, 160),
      description: truncate(step.description || '', 500),
      payload,
      requiresApproval: true,
    };
  });
}

function serializeWorkflow(workflow) {
  const plain = toPlain(workflow);
  if (!plain) return null;
  return {
    ...plain,
    _id: plain._id ? String(plain._id) : null,
    isActive: plain.enabled === true && plain.approvalStatus === 'approved',
  };
}

async function listWorkflows({ companyId, userId = null, models = {}, includeTemplates = true } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const rows = await safeFindLean(M.AIWorkflow, { companyId: normalizedCompanyId }, { sort: { createdAt: -1 }, limit: 100 });
  const workflows = rows.map(toPlain).filter((workflow) => {
    if (String(workflow.companyId) !== normalizedCompanyId) return false;
    if (userId && workflow.userId && String(workflow.userId) !== String(userId)) return false;
    return true;
  }).map(serializeWorkflow);
  return {
    workflows,
    templates: includeTemplates ? getWorkflowTemplates() : [],
    triggers: WORKFLOW_TRIGGERS,
    notice: 'Les workflows proposent uniquement des actions : chaque action reste soumise à validation humaine et aucun envoi externe n’est automatique.',
    count: workflows.length,
  };
}

async function createWorkflow({
  companyId,
  userId = null,
  name = '',
  description = '',
  triggerEvent = '',
  steps = [],
  enabled = false,
  approved = false,
  source = 'user',
  settings = {},
  models = {},
  now = new Date(),
  session = null,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedUserId = userId && isValidObjectId(userId) ? String(userId) : null;
  const normalizedName = truncate(name, 120);
  if (!normalizedName) throw invalidInput('Le nom du workflow est obligatoire.', 400, 'WORKFLOW_NAME_REQUIRED');
  const normalizedTrigger = normalizeTriggerEvent(triggerEvent);
  const normalizedSteps = normalizeWorkflowSteps(steps);
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const isApproved = approved === true;
  const record = {
    companyId: normalizedCompanyId,
    userId: normalizedUserId,
    name: normalizedName,
    description: truncate(description, 600),
    triggerEvent: normalizedTrigger,
    steps: normalizedSteps,
    enabled: isApproved && enabled !== false,
    approvalStatus: isApproved ? 'approved' : 'pending',
    source: ['user', 'company', 'template'].includes(source) ? source : 'user',
    settings: settings && typeof settings === 'object' && !Array.isArray(settings) ? JSON.parse(JSON.stringify(settings)) : {},
    approvedBy: isApproved ? normalizedUserId : null,
    approvedAt: isApproved ? at : null,
    rejectedAt: null,
  };
  const created = await createRecord(M.AIWorkflow, record, session);
  return serializeWorkflow(created) || { ...record, _id: null };
}

async function loadWorkflow({ companyId, workflowId, models = {} }) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedWorkflowId = requireObjectId(workflowId, 'Le workflow');
  const M = resolveModels(models);
  const workflow = await safeFindOneLean(M.AIWorkflow, { _id: normalizedWorkflowId, companyId: normalizedCompanyId });
  if (!workflow) {
    const error = new Error('Workflow IA introuvable.');
    error.status = 404;
    error.code = 'AI_WORKFLOW_NOT_FOUND';
    throw error;
  }
  return { workflow: toPlain(workflow), M, companyId: normalizedCompanyId, workflowId: normalizedWorkflowId };
}

async function approveWorkflow({
  companyId,
  userId = null,
  workflowId,
  approved = true,
  models = {},
  now = new Date(),
  session = null,
} = {}) {
  const at = normalizeNow(now);
  const { workflow, M } = await loadWorkflow({ companyId, workflowId, models });
  const history = asArray(workflow.history);
  const updated = await updateActionRecord(M.AIWorkflow, workflow, {
    session,
    set: {
      enabled: approved === true,
      approvalStatus: approved === true ? 'approved' : 'rejected',
      approvedBy: approved === true ? (userId || null) : null,
      approvedAt: approved === true ? at : null,
      rejectedAt: approved === true ? null : at,
      history: [...history, { at, by: userId || null, action: approved === true ? 'approved' : 'rejected', detail: {} }].slice(-50),
      updatedAt: at,
    },
  });
  return serializeWorkflow(updated) || { ...workflow, ...updated };
}

async function updateWorkflow({
  companyId,
  userId = null,
  workflowId,
  updates = {},
  approved = null,
  models = {},
  now = new Date(),
  session = null,
} = {}) {
  const at = normalizeNow(now);
  const { workflow, M } = await loadWorkflow({ companyId, workflowId, models });
  const next = { ...workflow };
  if (updates.name !== undefined) {
    next.name = truncate(updates.name, 120);
    if (!next.name) throw invalidInput('Le nom du workflow est obligatoire.', 400, 'WORKFLOW_NAME_REQUIRED');
  }
  if (updates.description !== undefined) next.description = truncate(updates.description, 600);
  if (updates.triggerEvent !== undefined) next.triggerEvent = normalizeTriggerEvent(updates.triggerEvent);
  if (updates.steps !== undefined) next.steps = normalizeWorkflowSteps(updates.steps);
  if (updates.settings !== undefined) next.settings = updates.settings && typeof updates.settings === 'object' && !Array.isArray(updates.settings) ? updates.settings : {};
  const definitionChanged = updates.triggerEvent !== undefined || updates.steps !== undefined;
  let approvalStatus = workflow.approvalStatus || 'pending';
  let enabled = workflow.enabled === true;
  let approvedBy = workflow.approvedBy || null;
  let approvedAt = workflow.approvedAt || null;
  let rejectedAt = workflow.rejectedAt || null;
  if (approved === true) {
    approvalStatus = 'approved';
    enabled = updates.enabled !== false;
    approvedBy = userId || null;
    approvedAt = at;
    rejectedAt = null;
  } else if (approved === false) {
    approvalStatus = 'rejected';
    enabled = false;
    rejectedAt = at;
  } else if (definitionChanged) {
    approvalStatus = 'pending';
    enabled = false;
    approvedBy = null;
    approvedAt = null;
  } else if (updates.enabled !== undefined) {
    enabled = updates.enabled === true && approvalStatus === 'approved';
  }
  next.approvalStatus = approvalStatus;
  next.enabled = enabled;
  next.approvedBy = approvedBy;
  next.approvedAt = approvedAt;
  next.rejectedAt = rejectedAt;
  const updated = await updateActionRecord(M.AIWorkflow, workflow, {
    session,
    set: {
      name: next.name,
      description: next.description,
      triggerEvent: next.triggerEvent,
      steps: next.steps,
      settings: next.settings,
      approvalStatus,
      enabled,
      approvedBy,
      approvedAt,
      rejectedAt,
      updatedAt: at,
    },
  });
  return serializeWorkflow(updated) || next;
}

async function runWorkflowRecord({
  workflow = null,
  companyId,
  userId,
  eventType,
  aggregateId = '',
  payload = {},
  models = {},
  now = new Date(),
  idempotencyKey = '',
  session = null,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const eventName = normalizeTriggerEvent(eventType);
  const resolvedKey = truncate(
    idempotencyKey || `${normalizedCompanyId}:${workflow?._id ? String(workflow._id) : 'default'}:${eventName}:${aggregateId || 'event'}`,
    180
  );
  const existingRun = await safeFindOneLean(M.AIWorkflowRun, { companyId: normalizedCompanyId, idempotencyKey: resolvedKey });
  if (existingRun) {
    return { run: toPlain(existingRun), reused: true, actions: [], workflow: workflow ? serializeWorkflow(workflow) : null };
  }
  const resolvedUserId = userId && isValidObjectId(userId) ? String(userId) : (workflow?.userId && isValidObjectId(workflow.userId) ? String(workflow.userId) : null);
  if (!resolvedUserId) {
    const skippedData = {
      companyId: normalizedCompanyId,
      userId: null,
      workflowId: workflow?._id || null,
      triggerEvent: eventName,
      aggregateId: truncate(aggregateId, 120),
      status: 'skipped',
      actionsCreated: [],
      input: { payload: safePayload(payload) },
      output: { reason: 'MISSING_ACTION_OWNER' },
      errorMessage: 'Aucun utilisateur propriétaire pour créer les actions proposées.',
      idempotencyKey: resolvedKey,
      executedAt: at,
    };
    const run = await createRecord(M.AIWorkflowRun, skippedData, session);
    return { run: run || skippedData, reused: false, actions: [], workflow: workflow ? serializeWorkflow(workflow) : null };
  }

  const actions = [];
  const errors = [];
  const eventPayload = payload && typeof payload === 'object' ? payload : {};
  const meetingId = eventPayload.meetingId || (eventName.startsWith('meeting.') && isValidObjectId(aggregateId) ? aggregateId : null);

  if (!workflow && eventName === 'meeting.completed' && meetingId && isValidObjectId(meetingId)) {
    try {
      const planned = await actionPlannerService.planMeetingActions({
        companyId: normalizedCompanyId,
        userId: resolvedUserId,
        meetingId: String(meetingId),
        models: M,
        now: at,
        idempotencyKey: resolvedKey,
        session,
      });
      actions.push(...planned.actions);
    } catch (error) {
      errors.push({ step: 0, action: 'generate_document', error: truncate(error?.code || error?.message || 'FAILED', 200) });
    }
  }

  if (!workflow || (actions.length === 0 && eventName !== 'meeting.completed')) {
    const template = workflow ? null : DEFAULT_WORKFLOW_TEMPLATES.find((item) => item.triggerEvent === eventName);
    const steps = workflow ? asArray(workflow.steps) : asArray(template?.steps);
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index] || {};
      if (eventName === 'meeting.completed' && !workflow && index < 3 && actions.length > 0) continue;
      try {
        const stepPayload = buildStepPayload({ step, eventPayload, eventName, aggregateId, meetingId, at });
        const planned = await actionPlannerService.planActions({
          companyId: normalizedCompanyId,
          userId: resolvedUserId,
          source: 'workflow',
          sourceId: workflow?._id ? String(workflow._id) : `template:${eventName}`,
          workflowId: workflow?._id || null,
          meetingId: meetingId || stepPayload.meetingId || undefined,
          suggestions: [{
            actionType: step.actionType,
            title: step.title || `${eventName} — ${step.actionType}`,
            summary: step.description || `Action proposée par le workflow ${workflow?.name || eventName}.`,
            payload: stepPayload,
            confidence: 0.8,
            source: 'workflow',
            sourceId: aggregateId || String(workflow?._id || 'template'),
            workflowId: workflow?._id || null,
            approvalRequired: true,
          }],
          idempotencyKey: `${resolvedKey}:step:${index}`,
          models: M,
          now: at,
          session,
        });
        actions.push(...planned.actions);
      } catch (error) {
        errors.push({ step: index, action: step.actionType || '', error: truncate(error?.code || error?.message || 'FAILED', 200) });
      }
    }
  }

  const status = actions.length ? 'proposed' : (errors.length ? 'failed' : 'skipped');
  const runData = {
    companyId: normalizedCompanyId,
    userId: resolvedUserId,
    workflowId: workflow?._id || null,
    triggerEvent: eventName,
    aggregateId: truncate(aggregateId || meetingId || '', 120),
    status,
    actionsCreated: actions.map((action) => action._id).filter(Boolean),
    input: { payload: safePayload(eventPayload) },
    output: { actionsCreated: actions.length, reusedActions: actions.filter((action) => action.reused).length, errors },
    errorMessage: errors.length ? truncate(errors.map((item) => item.error).join('; '), 500) : '',
    idempotencyKey: resolvedKey,
    executedAt: at,
  };
  let run;
  try {
    run = await createRecord(M.AIWorkflowRun, runData, session);
  } catch (error) {
    if (error?.code === 11000) {
      const duplicate = await safeFindOneLean(M.AIWorkflowRun, { companyId: normalizedCompanyId, idempotencyKey: resolvedKey });
      if (duplicate) return { run: toPlain(duplicate), reused: true, actions, workflow: workflow ? serializeWorkflow(workflow) : null };
    }
    throw error;
  }
  if (workflow?._id && M.AIWorkflow && typeof M.AIWorkflow.findOneAndUpdate === 'function') {
    try {
      await M.AIWorkflow.findOneAndUpdate(
        { _id: workflow._id, companyId: normalizedCompanyId },
        { $set: { lastRunAt: at }, $inc: { runCount: 1 } },
        session ? { new: true, session } : { new: true }
      );
    } catch (_) {
      // Stats update is best-effort and must not fail the workflow run.
    }
  }
  return { run: run || { ...runData, _id: null }, reused: false, actions, workflow: workflow ? serializeWorkflow(workflow) : null, errors };
}

function safePayload(value) {
  try {
    const serialized = JSON.stringify(value || {});
    if (serialized.length > 20000) return { truncated: true };
    return JSON.parse(serialized);
  } catch (_) {
    return {};
  }
}

function buildStepPayload({ step, eventPayload, eventName, aggregateId, meetingId, at } = {}) {
  const base = step?.payload && typeof step.payload === 'object' ? JSON.parse(JSON.stringify(step.payload)) : {};
  const customer = eventPayload.customer || {};
  const customerName = truncate(eventPayload.customerName || customer.name || base.customerName || base.name || '', 120);
  const customerEmail = truncate(eventPayload.customerEmail || customer.email || base.to || base.customerEmail || '', 254);
  const summary = truncate(eventPayload.summary || eventPayload.description || eventPayload.message || base.summary || `Événement ${eventName}`, 1200);
  const merged = { ...base };
  if (meetingId && !merged.meetingId) merged.meetingId = String(meetingId);
  if (eventName === 'customer.created') {
    merged.documentType = merged.documentType || 'synthesis';
    merged.title = merged.title || `Briefing client${customerName ? ` — ${customerName}` : ''}`;
    merged.source = merged.source || `customer.created:${aggregateId || ''}`;
    merged.data = {
      ...(merged.data || {}),
      summary,
      customerName,
      points: base.points || [`Client : ${customerName || 'Nouveau client'}`, eventPayload.email || customer.email ? `Email : ${eventPayload.email || customer.email}` : '', summary].filter(Boolean),
    };
  } else if (eventName === 'invoice.pending') {
    merged.title = merged.title || 'Relance facture en attente';
    merged.message = merged.message || `Facture en attente${eventPayload.invoiceNumber ? ` ${eventPayload.invoiceNumber}` : ''}${customerName ? ` — ${customerName}` : ''} : vérifier et relancer.`;
    merged.scheduledAt = merged.scheduledAt || new Date(at.getTime() + 24 * 3600000).toISOString();
  } else if (eventName === 'appointment.created') {
    merged.title = merged.title || 'Préparer le rendez-vous';
    merged.message = merged.message || `Préparer le rendez-vous${customerName ? ` avec ${customerName}` : ''}.`;
    merged.scheduledAt = merged.scheduledAt || new Date(at.getTime() + 24 * 3600000).toISOString();
  }
  if (step?.actionType === 'send_email') {
    merged.to = merged.to || customerEmail;
    merged.subject = merged.subject || `Suivi — ${eventName}`;
    merged.body = merged.body || `Bonjour${customerName ? ` ${customerName}` : ''},\n\n${summary}\n\nCordialement,`;
  }
  if (step?.actionType === 'create_task') {
    merged.title = merged.title || `Suivre ${eventName}`;
    merged.description = merged.description || summary;
  }
  if (step?.actionType === 'create_reminder' || step?.actionType === 'send_notification') {
    merged.title = merged.title || `Suivi ${eventName}`;
    merged.message = merged.message || summary;
    merged.scheduledAt = merged.scheduledAt || new Date(at.getTime() + 24 * 3600000).toISOString();
  }
  return merged;
}

async function handleEvent({
  companyId,
  eventType,
  aggregateId = '',
  payload = {},
  models = {},
  now = new Date(),
  idempotencyKey = '',
  userId = null,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const eventName = normalizeTriggerEvent(eventType);
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const rows = await safeFindLean(M.AIWorkflow, {
    companyId: normalizedCompanyId,
    triggerEvent: eventName,
    enabled: true,
    approvalStatus: 'approved',
  }, { limit: 50 });
  const active = rows.map(toPlain).filter((workflow) => {
    return String(workflow.companyId) === normalizedCompanyId
      && workflow.triggerEvent === eventName
      && workflow.enabled === true
      && workflow.approvalStatus === 'approved';
  });
  const eventPayload = payload && typeof payload === 'object' ? payload : {};
  const resolvedUserId = userId || eventPayload.userId || eventPayload.actorId || null;
  const results = [];
  if (active.length) {
    for (const workflow of active) {
      const result = await runWorkflowRecord({
        workflow,
        companyId: normalizedCompanyId,
        userId: resolvedUserId || workflow.userId,
        eventType: eventName,
        aggregateId,
        payload: eventPayload,
        models: M,
        now: at,
        idempotencyKey: idempotencyKey ? `${idempotencyKey}:${workflow._id}` : '',
      });
      results.push(result);
    }
  } else if (DEFAULT_WORKFLOW_TEMPLATES.some((template) => template.triggerEvent === eventName)) {
    const result = await runWorkflowRecord({
      workflow: null,
      companyId: normalizedCompanyId,
      userId: resolvedUserId,
      eventType: eventName,
      aggregateId,
      payload: eventPayload,
      models: M,
      now: at,
      idempotencyKey,
    });
    results.push(result);
  }
  return {
    companyId: normalizedCompanyId,
    eventType: eventName,
    triggered: results.length,
    runs: results.map((item) => ({
      reused: item.reused === true,
      run: item.run,
      actions: asArray(item.actions).map((action) => ({
        _id: action._id ? String(action._id) : null,
        actionType: action.actionType,
        status: action.status,
      })),
    })),
    actions: results.flatMap((item) => asArray(item.actions)),
    generatedAt: at.toISOString(),
  };
}

async function triggerWorkflow({
  companyId,
  userId = null,
  workflowId,
  eventType = '',
  aggregateId = '',
  payload = {},
  models = {},
  now = new Date(),
  idempotencyKey = '',
  session = null,
} = {}) {
  const { workflow } = await loadWorkflow({ companyId, workflowId, models });
  if (workflow.enabled !== true || workflow.approvalStatus !== 'approved') {
    const error = new Error('Ce workflow doit être approuvé et activé avant exécution.');
    error.status = 403;
    error.code = 'AI_WORKFLOW_NOT_APPROVED';
    throw error;
  }
  const eventName = eventType ? normalizeTriggerEvent(eventType) : workflow.triggerEvent;
  return runWorkflowRecord({
    workflow,
    companyId,
    userId: userId || workflow.userId,
    eventType: eventName,
    aggregateId,
    payload,
    models,
    now,
    idempotencyKey,
    session,
  });
}

let listenerUnsubscribers = [];

function registerAIWorkflowEventListeners({ logger = console } = {}) {
  if (typeof eventBusService?.subscribeMeetingEvent !== 'function') return [];
  for (const eventType of WORKFLOW_TRIGGERS) {
    try {
      const unsubscribe = eventBusService.subscribeMeetingEvent(eventType, async (event) => {
        try {
          const companyId = event?.companyId || event?.payload?.companyId;
          if (!companyId || !isValidObjectId(companyId)) return;
          await handleEvent({
            companyId,
            eventType: event.type,
            aggregateId: event.meetingId || event.traceId || '',
            payload: { ...(event.payload || {}), actorId: event.actorId || event.payload?.actorId || null },
            userId: event.actorId || event.payload?.actorId || null,
            models: {},
            now: event.occurredAt || new Date(),
            idempotencyKey: event.traceId ? `outbox:${event.traceId}` : '',
          });
        } catch (error) {
          if (logger && typeof logger.warn === 'function') logger.warn('[workflow] event handling failed', { error: String(error?.message || error).slice(0, 200) });
        }
      });
      if (typeof unsubscribe === 'function') listenerUnsubscribers.push(unsubscribe);
    } catch (_) {
      // A missing event type must not block worker startup.
    }
  }
  return listenerUnsubscribers;
}

function unregisterAIWorkflowEventListeners() {
  for (const unsubscribe of listenerUnsubscribers) {
    try { unsubscribe(); } catch (_) { /* ignore */ }
  }
  listenerUnsubscribers = [];
}

module.exports = {
  DEFAULT_WORKFLOW_TEMPLATES,
  WORKFLOW_TRIGGERS,
  approveWorkflow,
  buildStepPayload,
  createWorkflow,
  getWorkflowTemplates,
  handleEvent,
  listWorkflows,
  loadWorkflow,
  normalizeTriggerEvent,
  normalizeWorkflowSteps,
  registerAIWorkflowEventListeners,
  runWorkflowRecord,
  serializeWorkflow,
  triggerWorkflow,
  unregisterAIWorkflowEventListeners,
  updateWorkflow,
};
