'use strict';

const state = {
  runs: 0,
  errors: 0,
  disabled: 0,
  cacheHits: 0,
  cacheMisses: 0,
  totalDurationMs: 0,
  byModule: {},
};

function moduleState(moduleKey) {
  const key = String(moduleKey || 'unknown');
  if (!state.byModule[key]) {
    state.byModule[key] = { runs: 0, errors: 0, disabled: 0, cacheHits: 0, cacheMisses: 0, totalDurationMs: 0 };
  }
  return state.byModule[key];
}

function recordRun({ moduleKey, durationMs = 0, error = false, disabled = false, cacheHit = false } = {}) {
  const bucket = moduleState(moduleKey);
  state.runs += 1;
  bucket.runs += 1;
  state.totalDurationMs += Math.max(0, Number(durationMs) || 0);
  bucket.totalDurationMs += Math.max(0, Number(durationMs) || 0);
  if (error) {
    state.errors += 1;
    bucket.errors += 1;
  }
  if (disabled) {
    state.disabled += 1;
    bucket.disabled += 1;
  }
  if (cacheHit) {
    state.cacheHits += 1;
    bucket.cacheHits += 1;
  } else {
    state.cacheMisses += 1;
    bucket.cacheMisses += 1;
  }
}

function snapshot() {
  return {
    ...state,
    byModule: Object.fromEntries(Object.entries(state.byModule).map(([key, value]) => [key, { ...value }])),
    averageDurationMs: state.runs ? Math.round(state.totalDurationMs / state.runs) : 0,
  };
}

function reset() {
  state.runs = 0;
  state.errors = 0;
  state.disabled = 0;
  state.cacheHits = 0;
  state.cacheMisses = 0;
  state.totalDurationMs = 0;
  state.byModule = {};
}

module.exports = { recordRun, snapshot, reset };
