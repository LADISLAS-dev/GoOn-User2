const eventOutboxService = require('../services/eventOutboxService');
const { createBaseWorker } = require('./workerRuntime');

const DEFAULT_INTERVAL_MS = 15000;

function createEventOutboxWorker({
  intervalMs = Number(process.env.MEETING_OUTBOX_INTERVAL_MS) || DEFAULT_INTERVAL_MS,
  limit = 20,
  dispatcher = null,
  processPendingEvents = null,
  persistHealth = true,
  healthModel = null,
  logger = console,
  now = () => new Date(),
} = {}) {
  const runner = typeof processPendingEvents === 'function'
    ? processPendingEvents
    : eventOutboxService.processPendingEvents;

  return createBaseWorker({
    name: 'meetingEventOutbox',
    intervalMs,
    persistHealth,
    healthModel,
    logger,
    now,
    tick: async ({ now: tickNow }) => {
      const options = { limit, now: tickNow };
      if (typeof dispatcher === 'function') options.dispatcher = dispatcher;
      return runner(options);
    },
  });
}

module.exports = {
  DEFAULT_INTERVAL_MS,
  createEventOutboxWorker,
};
