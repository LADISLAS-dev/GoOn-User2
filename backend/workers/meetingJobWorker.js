const meetingJobService = require('../services/meetingJobService');
const transcriptionService = require('../services/transcription/transcriptionService');
const intelligencePipelineService = require('../services/meetingIntelligence/intelligencePipelineService');
const { createBaseWorker } = require('./workerRuntime');

const DEFAULT_INTERVAL_MS = 15000;
const DEFAULT_MAX_JOBS_PER_TICK = 5;

async function defaultMeetingJobHandler(job, options = {}) {
  if (
    job?.type === 'TRANSCRIPTION'
    && job.companyId
    && job.meetingId
    && job.payload?.recordingId
  ) {
    return transcriptionService.processTranscriptionJob(job, options);
  }
  if (
    intelligencePipelineService.INTELLIGENCE_JOB_TYPES.has(job?.type)
    && job.companyId
    && job.meetingId
  ) {
    return intelligencePipelineService.processIntelligenceJob(job, options);
  }
  const error = new Error('L’exécution IA des jobs est désactivée en Phase 2.0.');
  error.status = 503;
  error.code = 'AI_EXECUTION_DISABLED';
  throw error;
}

function createMeetingJobWorker({
  intervalMs = Number(process.env.MEETING_JOB_INTERVAL_MS) || DEFAULT_INTERVAL_MS,
  maxJobsPerTick = DEFAULT_MAX_JOBS_PER_TICK,
  handler = defaultMeetingJobHandler,
  processNextQueuedMeetingJob = null,
  persistHealth = true,
  healthModel = null,
  logger = console,
  now = () => new Date(),
} = {}) {
  const nextJob = typeof processNextQueuedMeetingJob === 'function'
    ? processNextQueuedMeetingJob
    : meetingJobService.processNextQueuedMeetingJob;
  const safeMaxJobs = Math.min(Math.max(Number(maxJobsPerTick) || DEFAULT_MAX_JOBS_PER_TICK, 1), 50);

  return createBaseWorker({
    name: 'meetingJobWorker',
    intervalMs,
    persistHealth,
    healthModel,
    logger,
    now,
    tick: async ({ now: tickNow }) => {
      if (typeof handler !== 'function') throw new Error('Un gestionnaire de job est requis.');
      const results = [];
      for (let index = 0; index < safeMaxJobs; index += 1) {
        const outcome = await nextJob(handler, { now: tickNow });
        if (!outcome) break;
        results.push(outcome.status || 'processed');
      }
      return { processed: results.length, results };
    },
  });
}

module.exports = {
  DEFAULT_INTERVAL_MS,
  DEFAULT_MAX_JOBS_PER_TICK,
  createMeetingJobWorker,
  defaultMeetingJobHandler,
};
