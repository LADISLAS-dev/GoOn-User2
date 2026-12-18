const workers = new Map();

function invalidWorker(message) {
  const error = new Error(message);
  error.status = 400;
  error.code = 'INVALID_WORKER';
  return error;
}

function registerWorker(worker, { replace = false } = {}) {
  if (!worker || typeof worker.name !== 'string' || !worker.name.trim()) {
    throw invalidWorker('Un worker valide avec un nom est requis.');
  }
  if (typeof worker.start !== 'function' || typeof worker.stop !== 'function' || typeof worker.getHealth !== 'function') {
    throw invalidWorker('Un worker doit exposer start(), stop() et getHealth().');
  }
  const name = worker.name.trim();
  if (workers.has(name) && !replace) throw invalidWorker(`Worker déjà enregistré : ${name}`);
  workers.set(name, worker);
  return worker;
}

function unregisterWorker(name) {
  return workers.delete(String(name || '').trim());
}

function getWorker(name) {
  return workers.get(String(name || '').trim()) || null;
}

function listWorkers() {
  return [...workers.values()];
}

function ensureDefaultWorkers(options = {}) {
  if (!workers.has('meetingEventOutbox')) {
    const { createEventOutboxWorker } = require('./eventOutboxWorker');
    registerWorker(createEventOutboxWorker({
      intervalMs: options.outboxIntervalMs,
      limit: options.outboxLimit,
    }));
  }
  if (!workers.has('meetingJobWorker')) {
    const { createMeetingJobWorker } = require('./meetingJobWorker');
    registerWorker(createMeetingJobWorker({
      intervalMs: options.jobIntervalMs,
      maxJobsPerTick: options.maxJobsPerTick,
      handler: options.jobHandler,
    }));
  }
  if (!workers.has('meetingRetention')) {
    const { createRetentionWorker } = require('./retentionWorker');
    registerWorker(createRetentionWorker({
      intervalMs: options.retentionIntervalMs,
    }));
  }
  return listWorkers();
}

function startWorkers({ autoRegisterDefaults = false, ...options } = {}) {
  if (autoRegisterDefaults) ensureDefaultWorkers(options);
  for (const worker of workers.values()) {
    worker.start();
  }
  return workerHealth();
}

async function stopWorkers() {
  await Promise.all([...workers.values()].map(async (worker) => {
    try {
      await worker.stop();
    } catch (_) {
      // Keep stopping the other workers even if one fails.
    }
  }));
  return workerHealth();
}

function workerHealth() {
  const list = [];
  for (const worker of workers.values()) {
    try {
      const health = worker.getHealth();
      list.push({
        name: health.name || worker.name,
        running: Boolean(health.running),
        status: health.status || (health.running ? 'running' : 'stopped'),
        enabled: health.enabled !== false,
        lastHeartbeatAt: health.lastHeartbeatAt || null,
        lastRunAt: health.lastRunAt || null,
        lastSuccessAt: health.lastSuccessAt || null,
        lastErrorAt: health.lastErrorAt || null,
        lastError: health.lastError || '',
        totalRuns: Number(health.totalRuns || 0),
        totalErrors: Number(health.totalErrors || 0),
        lastDurationMs: Number(health.lastDurationMs || 0),
        averageDurationMs: Number(health.averageDurationMs || 0),
        startedAt: health.startedAt || null,
        stoppedAt: health.stoppedAt || null,
      });
    } catch (error) {
      list.push({
        name: worker.name,
        running: false,
        status: 'error',
        enabled: true,
        lastError: String(error?.message || error).slice(0, 500),
        totalRuns: 0,
        totalErrors: 1,
      });
    }
  }

  const activeWorkers = list.filter((worker) => worker.running && worker.status !== 'error').length;
  const degradedWorkers = list.filter((worker) => worker.status === 'degraded' || worker.status === 'error').length;
  let status = 'stopped';
  if (activeWorkers > 0 && degradedWorkers > 0) status = 'degraded';
  else if (activeWorkers > 0) status = 'healthy';

  return {
    status,
    activeWorkers,
    totalWorkers: list.length,
    degradedWorkers,
    workers: list,
    checkedAt: new Date().toISOString(),
  };
}

function resetWorkers() {
  workers.clear();
}

module.exports = {
  ensureDefaultWorkers,
  getWorker,
  listWorkers,
  registerWorker,
  resetWorkers,
  startWorkers,
  stopWorkers,
  unregisterWorker,
  workerHealth,
};
