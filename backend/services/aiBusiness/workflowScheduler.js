const aiWorkflowEngine = require('../aiAction/aiWorkflowEngine');
const workflowConditionEngine = require('./workflowConditionEngine');
const workflowExecutionPolicy = require('./workflowExecutionPolicy');
const {
  asArray, clone, invalidInput, normalizeNow, requireObjectId, resolveModels, safeFindLean, safeFindOneLean,
  toPlain, truncate, updateRecord,
} = require('./phase5Core');

const SCHEDULE_TRIGGERS = Object.freeze(['time.scheduled', 'condition.met', 'anomaly.detected']);
const DEFAULT_TIMEZONE_OFFSET = 0;

function normalizeTimezoneOffset(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_TIMEZONE_OFFSET;
  return Math.max(-720, Math.min(840, Math.round(number)));
}

function parseTime(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!match) return { hour: 9, minute: 0 };
  const hour = Math.max(0, Math.min(23, Number(match[1])));
  const minute = Math.max(0, Math.min(59, Number(match[2])));
  return { hour, minute };
}

function computeNextRun(schedule = {}, now = new Date()) {
  if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) {
    throw invalidInput('Planification invalide.', 'INVALID_WORKFLOW_SCHEDULE');
  }
  const at = normalizeNow(now);
  const type = String(schedule.type || '').trim().toLowerCase();
  if (type === 'interval' || schedule.everyMinutes !== undefined || schedule.intervalMinutes !== undefined) {
    const minutes = Math.max(5, Math.min(60 * 24 * 31, Number(schedule.everyMinutes ?? schedule.intervalMinutes) || 60));
    return {
      type: 'interval',
      everyMinutes: minutes,
      nextRunAt: new Date(at.getTime() + minutes * 60000),
      timezoneOffsetMinutes: normalizeTimezoneOffset(schedule.timezoneOffsetMinutes),
    };
  }
  if (type === 'daily' || type === 'weekly') {
    const { hour, minute } = parseTime(schedule.time || '09:00');
    const offset = normalizeTimezoneOffset(schedule.timezoneOffsetMinutes);
    const local = new Date(at.getTime() + offset * 60000);
    const candidate = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour, minute, 0, 0) - offset * 60000);
    if (candidate.getTime() <= at.getTime()) candidate.setUTCDate(candidate.getUTCDate() + 1);
    if (type === 'weekly') {
      const days = asArray(schedule.days).map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
      if (days.length) {
        let guard = 0;
        while (!days.includes(new Date(candidate.getTime() + offset * 60000).getUTCDay()) && guard < 8) {
          candidate.setUTCDate(candidate.getUTCDate() + 1);
          guard += 1;
        }
      }
    }
    return {
      type,
      time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      days: asArray(schedule.days).map(Number),
      timezoneOffsetMinutes: offset,
      nextRunAt: candidate,
    };
  }
  const nextRunAt = schedule.nextRunAt ? new Date(schedule.nextRunAt) : null;
  if (nextRunAt && Number.isFinite(nextRunAt.getTime())) {
    return { type: 'once', nextRunAt, timezoneOffsetMinutes: normalizeTimezoneOffset(schedule.timezoneOffsetMinutes) };
  }
  throw invalidInput('Planification invalide. Utilisez un intervalle, une planification quotidienne/hebdomadaire ou nextRunAt.', 'INVALID_WORKFLOW_SCHEDULE');
}

function isWorkflowDue(workflow, now = new Date()) {
  const at = normalizeNow(now);
  const settings = workflow?.settings && typeof workflow.settings === 'object' ? workflow.settings : {};
  const schedule = settings.schedule;
  if (!schedule || typeof schedule !== 'object') return false;
  const lastRunAt = workflow.lastScheduledAt || settings.lastScheduledAt || null;
  if (schedule.type === 'interval' || schedule.everyMinutes !== undefined) {
    const minutes = Math.max(5, Number(schedule.everyMinutes ?? schedule.intervalMinutes) || 60);
    const lastRun = lastRunAt ? new Date(lastRunAt) : (workflow.lastRunAt ? new Date(workflow.lastRunAt) : null);
    if (!lastRun || !Number.isFinite(lastRun.getTime())) return true;
    return at.getTime() - lastRun.getTime() >= minutes * 60000;
  }
  if (settings.nextRunAt) {
    const next = new Date(settings.nextRunAt);
    return Number.isFinite(next.getTime()) && next.getTime() <= at.getTime();
  }
  return false;
}

function scheduleBucket(workflowId, schedule, now) {
  const at = normalizeNow(now);
  if (schedule?.type === 'interval' || schedule?.everyMinutes !== undefined) {
    const minutes = Math.max(5, Number(schedule.everyMinutes ?? schedule.intervalMinutes) || 60);
    return `${workflowId}:${Math.floor(at.getTime() / (minutes * 60000))}`;
  }
  return `${workflowId}:${at.toISOString().slice(0, 13)}`;
}

async function setWorkflowSchedule({
  companyId, workflowId, schedule, conditions = null, models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedWorkflowId = requireObjectId(workflowId, 'Le workflow');
  const M = resolveModels(models);
  const workflow = await safeFindOneLean(M.AIWorkflow, { _id: normalizedWorkflowId, companyId: normalizedCompanyId });
  if (!workflow || String(workflow.companyId) !== normalizedCompanyId) {
    const error = new Error('Workflow IA introuvable.');
    error.status = 404;
    error.code = 'AI_WORKFLOW_NOT_FOUND';
    throw error;
  }
  const normalizedSchedule = computeNextRun(schedule, now);
  const settings = {
    ...(workflow.settings && typeof workflow.settings === 'object' ? clone(workflow.settings) : {}),
    schedule: {
      type: normalizedSchedule.type,
      everyMinutes: normalizedSchedule.everyMinutes,
      time: normalizedSchedule.time,
      days: normalizedSchedule.days,
      timezoneOffsetMinutes: normalizedSchedule.timezoneOffsetMinutes,
    },
    nextRunAt: normalizedSchedule.nextRunAt,
  };
  if (conditions !== null && conditions !== undefined) settings.conditions = clone(conditions);
  const updated = await updateRecord(M.AIWorkflow, workflow, {
    set: { settings, triggerEvent: 'time.scheduled', updatedAt: normalizeNow(now) },
  });
  return {
    workflow: toPlain(updated) || { ...toPlain(workflow), settings, triggerEvent: 'time.scheduled' },
    schedule: settings.schedule,
    nextRunAt: normalizedSchedule.nextRunAt,
  };
}

async function findDueWorkflows({ companyId = null, models = {}, now = new Date(), limit = 50 } = {}) {
  const M = resolveModels(models);
  const filter = { triggerEvent: 'time.scheduled', enabled: true, approvalStatus: 'approved' };
  if (companyId) filter.companyId = requireObjectId(companyId, 'L’entreprise');
  const rows = await safeFindLean(M.AIWorkflow, filter, { limit });
  return rows.map(toPlain).filter((workflow) => {
    if (workflow.triggerEvent !== 'time.scheduled' || workflow.enabled !== true || workflow.approvalStatus !== 'approved') return false;
    if (companyId && String(workflow.companyId) !== String(companyId)) return false;
    return isWorkflowDue(workflow, now);
  });
}

async function findTriggerableWorkflows({ eventType, companyId = null, models = {}, limit = 50 } = {}) {
  if (!SCHEDULE_TRIGGERS.includes(String(eventType))) return [];
  const M = resolveModels(models);
  const filter = { triggerEvent: String(eventType), enabled: true, approvalStatus: 'approved' };
  if (companyId) filter.companyId = requireObjectId(companyId, 'L’entreprise');
  const rows = await safeFindLean(M.AIWorkflow, filter, { limit });
  return rows.map(toPlain).filter((workflow) => workflow.triggerEvent === String(eventType)
    && workflow.enabled === true && workflow.approvalStatus === 'approved'
    && (!companyId || String(workflow.companyId) === String(companyId)));
}

async function runScheduledWorkflow({
  workflow, models = {}, now = new Date(), engine = aiWorkflowEngine, auditLogger = null,
} = {}) {
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const plainWorkflow = toPlain(workflow);
  if (!plainWorkflow || !plainWorkflow.companyId) throw invalidInput('Workflow invalide.', 'INVALID_WORKFLOW');
  const settings = plainWorkflow.settings && typeof plainWorkflow.settings === 'object' ? plainWorkflow.settings : {};
  const schedule = settings.schedule || {};
  const advanceSkippedSchedule = async () => {
    if (!schedule || typeof schedule !== 'object' || !Object.keys(schedule).length) return;
    let nextRunAt = null;
    try {
      nextRunAt = computeNextRun(schedule, new Date(at.getTime() + 1000)).nextRunAt;
    } catch (_) {
      nextRunAt = null;
    }
    const nextSettings = { ...settings, lastScheduledAt: at.toISOString(), nextRunAt };
    try {
      await updateRecord(M.AIWorkflow, plainWorkflow, { set: { settings: nextSettings, lastScheduledAt: at, updatedAt: at } });
    } catch (_) {
      // Schedule persistence is best effort after a skipped run.
    }
  };
  const policy = workflowExecutionPolicy.evaluateWorkflowExecutionPolicy({
    workflow: plainWorkflow,
    actor: { permissions: { allowExternalActions: false } },
    context: { consent: settings.consent || {} },
  });
  if (!policy.allowed) {
    await advanceSkippedSchedule();
    return {
      workflowId: String(plainWorkflow._id),
      companyId: String(plainWorkflow.companyId),
      status: 'skipped',
      reason: policy.deniedReasons[0],
      policy,
      actions: [],
    };
  }
  const context = {
    ...(settings.context && typeof settings.context === 'object' ? settings.context : {}),
    now: at.toISOString(),
    workflowId: String(plainWorkflow._id),
  };
  if (settings.conditions !== undefined) {
    const conditionResult = workflowConditionEngine.evaluateConditions(settings.conditions, context);
    if (!conditionResult.matched) {
      await advanceSkippedSchedule();
      return {
        workflowId: String(plainWorkflow._id),
        companyId: String(plainWorkflow.companyId),
        status: 'skipped',
        reason: 'CONDITIONS_NOT_MET',
        conditions: conditionResult,
        policy,
        actions: [],
      };
    }
  }
  const bucket = scheduleBucket(String(plainWorkflow._id), schedule, at);
  const idempotencyKey = truncate(`scheduled:${bucket}`, 180);
  const triggerEvent = SCHEDULE_TRIGGERS.includes(plainWorkflow.triggerEvent) ? plainWorkflow.triggerEvent : 'time.scheduled';
  let result;
  try {
    result = await engine.runWorkflowRecord({
      workflow: plainWorkflow,
      companyId: String(plainWorkflow.companyId),
      userId: plainWorkflow.userId || null,
      eventType: triggerEvent,
      aggregateId: `schedule:${plainWorkflow._id}`,
      payload: { source: 'workflow_scheduler', scheduledAt: at.toISOString(), context },
      models: M,
      now: at,
      idempotencyKey,
    });
  } catch (error) {
    return {
      workflowId: String(plainWorkflow._id),
      companyId: String(plainWorkflow.companyId),
      status: 'failed',
      reason: truncate(error?.code || error?.message || 'SCHEDULER_RUN_FAILED', 200),
      policy,
      actions: [],
    };
  }
  let nextRunAt = null;
  if (schedule && Object.keys(schedule).length) {
    try {
      nextRunAt = computeNextRun(schedule, new Date(at.getTime() + 1000)).nextRunAt;
    } catch (_) {
      nextRunAt = null;
    }
  }
  const updatedSettings = {
    ...settings,
    lastScheduledAt: at.toISOString(),
    nextRunAt,
  };
  try {
    await updateRecord(M.AIWorkflow, plainWorkflow, { set: { settings: updatedSettings, lastScheduledAt: at, updatedAt: at } });
  } catch (_) {
    // Schedule persistence is best effort after a successful run.
  }
  if (typeof auditLogger === 'function') {
    try {
      await auditLogger({
        companyId: plainWorkflow.companyId,
        actorId: plainWorkflow.userId || null,
        action: 'ai_workflow.trigger',
        entityType: 'ai_workflow',
        entityId: String(plainWorkflow._id),
        changedFields: ['status', 'triggerEvent'],
      });
    } catch (_) {
      // Audit logging must not fail the scheduled run.
    }
  }
  return {
    workflowId: String(plainWorkflow._id),
    companyId: String(plainWorkflow.companyId),
    status: result?.reused ? 'reused' : 'triggered',
    triggerEvent,
    nextRunAt: nextRunAt ? nextRunAt.toISOString() : null,
    run: result?.run || null,
    actions: asArray(result?.actions).map((action) => ({ _id: action._id ? String(action._id) : null, actionType: action.actionType, status: action.status })),
    reused: result?.reused === true,
    policy,
  };
}

async function evaluateConditionTriggeredWorkflows({
  eventType = 'condition.met', companyId = null, context = {}, aggregateId = '', models = {}, now = new Date(), engine = aiWorkflowEngine,
} = {}) {
  if (!['condition.met', 'anomaly.detected'].includes(String(eventType))) {
    // Evaluate the anomaly only for sandbox checks without failing.
    throw invalidInput('Type de déclencheur invalide pour les conditions métier.', 'INVALID_WORKFLOW_TRIGGER');
  }
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const workflows = await findTriggerableWorkflows({ eventType, companyId, models: M });
  const results = [];
  for (const workflow of workflows) {
    const ownConditions = workflow.settings?.conditions;
    const conditionResult = ownConditions !== undefined
      ? workflowConditionEngine.evaluateConditions(ownConditions, { ...context, now: at.toISOString() })
      : { matched: true, results: [], evaluated: 0 };
    if (!conditionResult.matched) {
      results.push({ workflowId: String(workflow._id), companyId: String(workflow.companyId), status: 'skipped', reason: 'CONDITIONS_NOT_MET', actions: [] });
      continue;
    }
    const policy = workflowExecutionPolicy.evaluateWorkflowExecutionPolicy({
      workflow,
      actor: { permissions: { allowExternalActions: false } },
      context: { consent: workflow.settings?.consent || {} },
    });
    if (!policy.allowed) {
      results.push({ workflowId: String(workflow._id), companyId: String(workflow.companyId), status: 'skipped', reason: policy.deniedReasons[0], policy, actions: [] });
      continue;
    }
    try {
      const runResult = await engine.runWorkflowRecord({
        workflow,
        companyId: String(workflow.companyId),
        userId: workflow.userId || null,
        eventType,
        aggregateId: aggregateId || `${eventType}:${String(workflow._id)}`,
        payload: { source: 'workflow_conditions', eventType, context, evaluatedAt: at.toISOString() },
        models: M,
        now: at,
        idempotencyKey: truncate(`${eventType}:${workflow._id}:${String(aggregateId || at.toISOString().slice(0, 13))}`, 180),
      });
      results.push({
        workflowId: String(workflow._id),
        companyId: String(workflow.companyId),
        status: runResult?.reused ? 'reused' : 'triggered',
        triggerEvent: eventType,
        run: runResult?.run || null,
        actions: asArray(runResult?.actions).map((action) => ({ _id: action._id ? String(action._id) : null, actionType: action.actionType, status: action.status })),
        reused: runResult?.reused === true,
        policy,
      });
    } catch (error) {
      results.push({
        workflowId: String(workflow._id),
        companyId: String(workflow.companyId),
        status: 'failed',
        reason: truncate(error?.code || error?.message || 'WORKFLOW_RUN_FAILED', 200),
        actions: [],
      });
    }
  }
  return { eventType, processed: results.length, triggered: results.filter((item) => item.status === 'triggered').length, results, generatedAt: at.toISOString() };
}

async function runScheduledSweep({
  models = {}, now = new Date(), limit = 50, engine = aiWorkflowEngine, auditLogger = null,
} = {}) {
  const at = normalizeNow(now);
  const workflows = await findDueWorkflows({ models, now: at, limit });
  const results = [];
  for (const workflow of workflows) {
    const result = await runScheduledWorkflow({ workflow, models, now: at, engine, auditLogger });
    results.push(result);
  }
  return {
    processed: results.length,
    triggered: results.filter((item) => item.status === 'triggered').length,
    reused: results.filter((item) => item.status === 'reused').length,
    skipped: results.filter((item) => item.status === 'skipped').length,
    failed: results.filter((item) => item.status === 'failed').length,
    results,
    checkedAt: at.toISOString(),
  };
}

module.exports = {
  SCHEDULE_TRIGGERS,
  computeNextRun,
  evaluateConditionTriggeredWorkflows,
  findDueWorkflows,
  findTriggerableWorkflows,
  isWorkflowDue,
  runScheduledSweep,
  runScheduledWorkflow,
  scheduleBucket,
  setWorkflowSchedule,
};
