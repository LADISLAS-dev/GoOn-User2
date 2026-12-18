const retentionService = require('../services/retentionService');
const storageCleanupService = require('../services/storageCleanupService');
const { createBaseWorker } = require('./workerRuntime');

const DEFAULT_INTERVAL_MS = 60 * 60 * 1000;

function createRetentionWorker({
  intervalMs = Number(process.env.MEETING_RETENTION_INTERVAL_MS) || DEFAULT_INTERVAL_MS,
  deleteExpiredData = null,
  deleteExpiredFiles = null,
  processPendingDeletion = null,
  persistHealth = true,
  healthModel = null,
  logger = console,
  now = () => new Date(),
} = {}) {
  const customDataRunner = typeof deleteExpiredData === 'function';
  const dataRunner = customDataRunner ? deleteExpiredData : retentionService.deleteExpiredData;
  const fileRunner = typeof deleteExpiredFiles === 'function'
    ? deleteExpiredFiles
    : storageCleanupService.deleteExpiredFiles;
  const pendingRunner = typeof processPendingDeletion === 'function'
    ? processPendingDeletion
    : storageCleanupService.processPendingDeletion;
  const hasCleanupRunners = typeof deleteExpiredFiles === 'function' || typeof processPendingDeletion === 'function';

  // Backward-compatible path: an injected deleteExpiredData without cleanup runners returns its own result.
  if (customDataRunner && !hasCleanupRunners) {
    return createBaseWorker({
      name: 'meetingRetention',
      intervalMs,
      persistHealth,
      healthModel,
      logger,
      now,
      tick: async ({ now: tickNow }) => dataRunner({ now: tickNow }),
    });
  }

  return createBaseWorker({
    name: 'meetingRetention',
    intervalMs,
    persistHealth,
    healthModel,
    logger,
    now,
    tick: async ({ now: tickNow }) => {
      const deleted = await dataRunner({ now: tickNow });
      const queued = await fileRunner({ now: tickNow });
      const cleaned = await pendingRunner({ now: tickNow });
      return { data: deleted, cleanup: { queued, cleaned } };
    },
  });
}

module.exports = {
  DEFAULT_INTERVAL_MS,
  createRetentionWorker,
};
