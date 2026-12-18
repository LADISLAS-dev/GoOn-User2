const { createBaseWorker } = require('./workerRuntime');
const actionExecutionService = require('../services/aiAction/actionExecutionService');
const eventOutboxService = require('../services/eventOutboxService');
const { logAuditEvent } = require('../services/auditLogService');

const DEFAULT_INTERVAL_MS = 30 * 1000;

function buildResultEvent(result, now) {
  const eventType = result.status === 'completed' ? 'ai.action.completed' : 'ai.action.failed';
  return {
    eventType,
    aggregateType: 'ai_agent_action',
    aggregateId: String(result.actionId || result.companyId || 'ai-action'),
    payload: {
      companyId: result.companyId || null,
      actorId: result.userId || null,
      data: {
        action: 'ai.action.worker',
        actionId: result.actionId || null,
        status: result.status,
        retryable: result.retryable === true,
        rollbackAvailable: result.rollbackAvailable === true,
        processedAt: now.toISOString(),
      },
    },
  };
}

function createAIActionWorker({
  intervalMs = Number(process.env.AI_ACTION_WORKER_INTERVAL_MS) || DEFAULT_INTERVAL_MS,
  runSweep = actionExecutionService.runApprovedActionSweep,
  createOutboxEvent = eventOutboxService.createEvent,
  auditLogger = logAuditEvent,
  transports = {},
  limit = Number(process.env.AI_ACTION_WORKER_LIMIT) || 20,
  timeoutMs = Number(process.env.AI_ACTION_TIMEOUT_MS) || actionExecutionService.DEFAULT_TIMEOUT_MS,
  enabled = String(process.env.AI_ACTION_WORKER_ENABLED || 'true').toLowerCase() !== 'false',
  persistHealth = true,
  healthModel = null,
  logger = console,
  now = () => new Date(),
} = {}) {
  return createBaseWorker({
    name: 'aiAction',
    intervalMs,
    enabled,
    persistHealth,
    healthModel,
    logger,
    now,
    tick: async ({ now: tickNow }) => {
      const at = tickNow instanceof Date ? tickNow : new Date(tickNow || Date.now());
      const sweep = await runSweep({
        now: at,
        limit,
        timeoutMs,
        transports,
        auditLogger,
      });
      let eventsCreated = 0;
      let eventErrors = 0;
      const results = Array.isArray(sweep?.results) ? sweep.results : [];
      if (typeof createOutboxEvent === 'function') {
        for (const result of results) {
          if (!result || result.reused === true) continue;
          try {
            await createOutboxEvent(buildResultEvent(result, at));
            eventsCreated += 1;
          } catch (error) {
            eventErrors += 1;
            if (logger && typeof logger.warn === 'function') {
              logger.warn('[worker:aiAction] outbox event failed', { error: String(error?.message || error).slice(0, 200) });
            }
          }
        }
      }
      return {
        processed: Number(sweep?.processed || 0),
        completed: Number(sweep?.completed || 0),
        failed: Number(sweep?.failed || 0),
        retried: Number(sweep?.retried || 0),
        timedOut: Number(sweep?.timedOut || 0),
        eventsCreated,
        eventErrors,
        checkedAt: at.toISOString(),
      };
    },
  });
}

module.exports = {
  DEFAULT_INTERVAL_MS,
  buildResultEvent,
  createAIActionWorker,
};
