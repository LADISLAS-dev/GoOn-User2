const mongoose = require('mongoose');
const MeetingWorkerHealth = require('../models/MeetingWorkerHealth');

const WORKER_STATUSES = ['running', 'idle', 'degraded', 'stopped', 'error'];

function toDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  const date = value ? new Date(value) : new Date();
  return Number.isFinite(date.getTime()) ? date : new Date();
}

// Shared runtime for meeting background workers: interval loop, heartbeat, error tracking and clean stop.
function createBaseWorker({
  name,
  intervalMs = 15000,
  tick,
  enabled = true,
  logger = console,
  persistHealth = true,
  healthModel = null,
  now = () => new Date(),
} = {}) {
  const workerName = String(name || '').trim();
  if (!workerName) throw new Error('Un worker requiert un nom.');
  if (typeof tick !== 'function') throw new Error('Un worker requiert une fonction tick.');
  const safeIntervalMs = Math.max(10, Number(intervalMs) || 15000);

  const state = {
    running: false,
    startedAt: null,
    stoppedAt: null,
    lastHeartbeatAt: null,
    lastRunAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastError: '',
    totalRuns: 0,
    totalErrors: 0,
    lastDurationMs: 0,
    totalDurationMs: 0,
  };
  let timer = null;
  let inFlight = null;

  function getHealth() {
    const averageDurationMs = state.totalRuns > 0
      ? Math.round((state.totalDurationMs / state.totalRuns) * 10) / 10
      : 0;
    let status = 'stopped';
    if (state.running) status = state.lastError ? 'degraded' : 'running';
    return {
      name: workerName,
      enabled: Boolean(enabled),
      running: state.running,
      status,
      intervalMs: safeIntervalMs,
      lastHeartbeatAt: state.lastHeartbeatAt,
      lastRunAt: state.lastRunAt,
      lastSuccessAt: state.lastSuccessAt,
      lastErrorAt: state.lastErrorAt,
      lastError: state.lastError,
      totalRuns: state.totalRuns,
      totalErrors: state.totalErrors,
      lastDurationMs: state.lastDurationMs,
      averageDurationMs,
      startedAt: state.startedAt,
      stoppedAt: state.stoppedAt,
    };
  }

  function persistHealthSnapshot() {
    if (!persistHealth) return;
    const model = healthModel || MeetingWorkerHealth;
    if (!model || typeof model.updateOne !== 'function') return;
    if (!healthModel && mongoose.connection?.readyState !== 1) return;
    const health = getHealth();
    const update = {
      $set: {
        workerName,
        running: health.running,
        status: health.status,
        lastHeartbeatAt: health.lastHeartbeatAt,
        lastRunAt: health.lastRunAt,
        lastSuccessAt: health.lastSuccessAt,
        lastErrorAt: health.lastErrorAt,
        lastError: health.lastError,
        totalRuns: health.totalRuns,
        totalErrors: health.totalErrors,
        lastDurationMs: health.lastDurationMs,
        averageDurationMs: health.averageDurationMs,
        startedAt: health.startedAt,
        stoppedAt: health.stoppedAt,
      },
    };
    Promise.resolve()
      .then(() => model.updateOne({ workerName }, update, { upsert: true }))
      .catch(() => {});
  }

  async function runOnce() {
    if (inFlight) return inFlight;
    const startedAt = toDate(now());
    state.lastHeartbeatAt = startedAt;
    state.lastRunAt = startedAt;
    state.totalRuns += 1;
    const startedMs = Date.now();

    inFlight = Promise.resolve()
      .then(() => tick({ worker: api, now: startedAt }))
      .then((result) => {
        const durationMs = Math.max(0, Date.now() - startedMs);
        state.lastDurationMs = durationMs;
        state.totalDurationMs += durationMs;
        state.lastSuccessAt = toDate(now());
        state.lastError = '';
        if (!enabled) state.stoppedAt = toDate(now());
        return result;
      })
      .catch((error) => {
        const durationMs = Math.max(0, Date.now() - startedMs);
        state.lastDurationMs = durationMs;
        state.totalDurationMs += durationMs;
        state.totalErrors += 1;
        state.lastErrorAt = toDate(now());
        state.lastError = String(error?.message || error || 'Worker tick failed').slice(0, 500);
        if (logger && typeof logger.warn === 'function') {
          logger.warn(`[worker:${workerName}] tick failed`, { error: state.lastError });
        }
        return { error: state.lastError };
      })
      .finally(() => {
        inFlight = null;
        persistHealthSnapshot();
      });

    return inFlight;
  }

  function start() {
    if (!enabled) {
      state.stoppedAt = toDate(now());
      persistHealthSnapshot();
      return getHealth();
    }
    if (state.running) return getHealth();
    state.running = true;
    state.startedAt = toDate(now());
    state.stoppedAt = null;
    timer = setInterval(() => { runOnce(); }, safeIntervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    persistHealthSnapshot();
    runOnce();
    return getHealth();
  }

  async function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    state.running = false;
    state.stoppedAt = toDate(now());
    if (inFlight) {
      try {
        await inFlight;
      } catch (_) {
        // runOnce already catches tick errors.
      }
    }
    persistHealthSnapshot();
    return getHealth();
  }

  const api = {
    name: workerName,
    start,
    stop,
    runOnce,
    getHealth,
    intervalMs: safeIntervalMs,
  };
  return api;
}

module.exports = {
  WORKER_STATUSES,
  createBaseWorker,
};
