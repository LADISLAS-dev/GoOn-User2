const { createBaseWorker } = require('./workerRuntime');
const workflowScheduler = require('../services/aiBusiness/workflowScheduler');
const eventOutboxService = require('../services/eventOutboxService');
const { logAuditEvent } = require('../services/auditLogService');

const DEFAULT_INTERVAL_MS = 60 * 1000;

function buildScheduleEvent(result, now) {
  const triggered = result.status === 'triggered';
  return {
    eventType: triggered ? 'ai.workflow.triggered' : 'ai.workflow.condition_evaluated',
    aggregateType: 'ai_workflow_run',
    aggregateId: String(result.run?._id || result.workflowId || result.companyId || 'ai-workflow-scheduler'),
    payload: {
      companyId: result.companyId || null,
      actorId: null,
      data: {
        action: 'ai.workflow.scheduler',
        workflowId: result.workflowId || null,
        status: result.status,
        triggerEvent: result.triggerEvent || 'time.scheduled',
        reason: result.reason || '',
        actionsCreated: Array.isArray(result.actions) ? result.actions.length : 0,
        nextRunAt: result.nextRunAt || null,
        processedAt: now.toISOString(),
      },
    },
  };
}

function createAIWorkflowSchedulerWorker({
  intervalMs = Number(process.env.AI_WORKFLOW_SCHEDULER_INTERVAL_MS) || DEFAULT_INTERVAL_MS,
  runSweep = workflowScheduler.runScheduledSweep,
  createOutboxEvent = eventOutboxService.createEvent,
  auditLogger = logAuditEvent,
  models = {},
  limit = Number(process.env.AI_WORKFLOW_SCHEDULER_LIMIT) || 50,
  enabled = String(process.env.AI_WORKFLOW_SCHEDULER_ENABLED || 'true').toLowerCase() !== 'false',
  persistHealth = true,
  healthModel = null,
  logger = console,
  now = () => new Date(),
} = {}) {
  return createBaseWorker({
    name: 'aiWorkflowScheduler',
    intervalMs,
    enabled,
    persistHealth,
    healthModel,
    logger,
    now,
    tick: async ({ now: tickNow }) => {
      const at = tickNow instanceof Date ? tickNow : new Date(tickNow || Date.now());
      const sweep = await runSweep({
        models,
        now: at,
        limit,
        auditLogger,
      });
      let eventsCreated = 0;
      let eventErrors = 0;
      const results = Array.isArray(sweep?.results) ? sweep.results : [];
      if (typeof createOutboxEvent === 'function') {
        for (const result of results) {
          if (!result || result.status !== 'triggered' || result.reused === true) continue;
          try {
            await createOutboxEvent(buildScheduleEvent(result, at));
            eventsCreated += 1;
          } catch (error) {
            eventErrors += 1;
            if (logger && typeof logger.warn === 'function') {
              logger.warn('[worker:aiWorkflowScheduler] outbox event failed', { error: String(error?.message || error).slice(0, 200) });
            }
          }
        }
      }
      return {
        processed: Number(sweep?.processed || 0),
        triggered: Number(sweep?.triggered || 0),
        reused: Number(sweep?.reused || 0),
        skipped: Number(sweep?.skipped || 0),
        failed: Number(sweep?.failed || 0),
        eventsCreated,
        eventErrors,
        checkedAt: at.toISOString(),
      };
    },
  });
}

module.exports = {
  DEFAULT_INTERVAL_MS,
  buildScheduleEvent,
  createAIWorkflowSchedulerWorker,
};
