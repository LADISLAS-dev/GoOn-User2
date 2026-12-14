'use strict';

const AIJob = require('../../models/AIJob');

function summarize(value) {
  if (value === null || value === undefined) return {};
  if (typeof value !== 'object') return { value: String(value).slice(0, 200) };
  try {
    return JSON.parse(JSON.stringify(value).slice(0, 2000));
  } catch {
    return {};
  }
}

async function runJob({ jobKey, moduleKey, payload = {}, handler }) {
  if (typeof handler !== 'function') throw new Error('AI job handler is required.');
  const job = await AIJob.create({
    jobKey: String(jobKey || `${moduleKey}:${Date.now()}`).slice(0, 160),
    moduleKey: String(moduleKey || 'unknown').slice(0, 60),
    status: 'running',
    attempts: 1,
    startedAt: new Date(),
    payload: summarize(payload),
  });
  const started = Date.now();
  try {
    const result = await handler();
    await AIJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: 'completed',
          finishedAt: new Date(),
          durationMs: Date.now() - started,
          resultSummary: summarize(result),
        },
      },
    );
    return result;
  } catch (error) {
    await AIJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: 'failed',
          finishedAt: new Date(),
          durationMs: Date.now() - started,
          error: String(error?.message || error).slice(0, 500),
        },
      },
    );
    throw error;
  }
}

function enqueueJob(options) {
  setImmediate(() => {
    runJob(options).catch(() => {});
  });
}

module.exports = { runJob, enqueueJob };
