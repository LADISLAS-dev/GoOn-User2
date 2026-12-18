const MeetingJob = require('../models/MeetingJob');

const JOB_TYPES = [
  'TRANSCRIPTION',
  'SPEAKER_ANALYSIS',
  'SUMMARY_GENERATION',
  'TASK_EXTRACTION',
  'ACTION_EXTRACTION',
  'DECISION_EXTRACTION',
  'RISK_ANALYSIS',
  'OPPORTUNITY_ANALYSIS',
  'CRM_UPDATE',
  'MEETING_COACH',
  'AI_ANALYSIS',
  'MEMORY_UPDATE',
  'NOTIFICATION',
];
const JOB_TYPE_SET = new Set(JOB_TYPES);
const JOB_STATUSES = ['queued', 'processing', 'completed', 'failed', 'retrying'];
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 30_000;
const MAX_RETRY_DELAY_MS = 30 * 60 * 1000;

function invalidJob(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.code = 'INVALID_MEETING_JOB';
  return error;
}

function normalizeJobType(type) {
  const normalized = String(type || '').trim().toUpperCase();
  if (!JOB_TYPE_SET.has(normalized)) {
    throw invalidJob(`Type de job de réunion invalide : ${type}`);
  }
  return normalized;
}

function normalizeJobPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  try {
    return JSON.parse(JSON.stringify(payload).slice(0, 20000));
  } catch (_) {
    return {};
  }
}

function computeRetryDelayMs(attempt, { baseMs = DEFAULT_RETRY_DELAY_MS, maxMs = MAX_RETRY_DELAY_MS } = {}) {
  const number = Math.max(1, Number(attempt) || 1);
  return Math.min(maxMs, baseMs * (2 ** (number - 1)));
}

async function enqueueMeetingJob({
  type,
  meetingId = null,
  companyId = null,
  payload = {},
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  jobKey = '',
  runAt = null,
  now = new Date(),
  session = null,
} = {}) {
  const normalizedType = normalizeJobType(type);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
    throw invalidJob('Le nombre maximal de tentatives doit être un entier entre 1 et 10.');
  }
  const scheduledAt = runAt ? new Date(runAt) : now;
  if (!Number.isFinite(scheduledAt.getTime())) {
    throw invalidJob('La date d’exécution du job est invalide.');
  }

  const doc = {
    type: normalizedType,
    status: 'queued',
    companyId,
    meetingId,
    payload: normalizeJobPayload(payload),
    maxAttempts,
    jobKey: String(jobKey || '').slice(0, 160),
    runAt: scheduledAt,
    attempts: 0,
    logs: [{ at: now, message: 'Job enqueued' }],
  };
  if (session) {
    const [created] = await MeetingJob.create([doc], { session });
    return created;
  }
  return MeetingJob.create(doc);
}

function appendJobLog(job, message, at) {
  if (!Array.isArray(job.logs)) job.logs = [];
  if (job.logs.length >= 50) job.logs.shift();
  job.logs.push({ at, message: String(message || '').slice(0, 300) });
}

async function processMeetingJob(job, handler, { now = new Date(), finishedAt = null } = {}) {
  if (!job || typeof job !== 'object') throw invalidJob('Job de réunion invalide.');
  if (typeof handler !== 'function') throw invalidJob('Un gestionnaire de job est requis.');

  const startedAt = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  job.attempts = Number(job.attempts || 0) + 1;
  job.maxAttempts = Number(job.maxAttempts) || DEFAULT_MAX_ATTEMPTS;
  job.status = 'processing';
  job.startedAt = startedAt;
  job.error = '';
  job.errorCode = '';
  if (typeof job.save === 'function') await job.save();

  try {
    const result = await handler(job);
    const end = finishedAt instanceof Date && Number.isFinite(finishedAt.getTime()) ? finishedAt : new Date();
    job.status = 'completed';
    job.finishedAt = end;
    job.durationMs = Math.max(0, end.getTime() - startedAt.getTime());
    job.result = result && typeof result === 'object' ? result : {};
    appendJobLog(job, 'Job completed', end);
    if (typeof job.save === 'function') await job.save();
    return { status: job.status, job, result: job.result };
  } catch (error) {
    const end = finishedAt instanceof Date && Number.isFinite(finishedAt.getTime()) ? finishedAt : new Date();
    job.finishedAt = end;
    job.durationMs = Math.max(0, end.getTime() - startedAt.getTime());
    job.error = String(error?.message || error).slice(0, 500);
    job.errorCode = String(error?.code || 'JOB_FAILED').slice(0, 80);
    if (job.attempts >= job.maxAttempts) {
      job.status = 'failed';
    } else {
      const delayMs = computeRetryDelayMs(job.attempts);
      job.status = 'retrying';
      job.runAt = new Date(startedAt.getTime() + delayMs);
      appendJobLog(job, `Retry scheduled in ${delayMs}ms: ${job.error}`, end);
    }
    if (job.status === 'failed') appendJobLog(job, `Job failed: ${job.error}`, end);
    if (typeof job.save === 'function') await job.save();
    return { status: job.status, job, error };
  }
}

async function processNextQueuedMeetingJob(handler, { now = new Date() } = {}) {
  const job = await MeetingJob.findOneAndUpdate(
    { status: { $in: ['queued', 'retrying'] }, runAt: { $lte: now } },
    { $set: { status: 'processing', startedAt: now } },
    { sort: { runAt: 1 }, new: true }
  );
  if (!job) return null;
  return processMeetingJob(job, handler, { now });
}

module.exports = {
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_RETRY_DELAY_MS,
  JOB_STATUSES,
  JOB_TYPES,
  MAX_RETRY_DELAY_MS,
  computeRetryDelayMs,
  enqueueMeetingJob,
  normalizeJobPayload,
  normalizeJobType,
  processMeetingJob,
  processNextQueuedMeetingJob,
};
