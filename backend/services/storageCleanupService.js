const MeetingRecording = require('../models/MeetingRecording');
const storageService = require('./storage/storageService');

const CLEANUP_STATUSES = ['pending', 'processing', 'completed', 'failed'];
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 30_000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
const STALE_PROCESSING_MS = 5 * 60 * 1000;

function invalidCleanup(message, status = 400, code = 'INVALID_STORAGE_CLEANUP') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function requireObject(input, message = 'Les paramètres de nettoyage stockage sont invalides.') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalidCleanup(message);
}

function normalizeObjectId(value, label) {
  const text = String(value || '').trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw invalidCleanup(`${label} est invalide.`);
  return text;
}

function normalizeOptionalCompanyId(value) {
  if (value === undefined || value === null || value === '') return null;
  return normalizeObjectId(value, 'Identifiant d’entreprise');
}

function normalizeNow(value) {
  const date = value instanceof Date ? value : (value ? new Date(value) : new Date());
  if (!Number.isFinite(date.getTime())) throw invalidCleanup('La date de nettoyage est invalide.');
  return date;
}

function computeCleanupRetryDelayMs(attempt, { baseMs = DEFAULT_RETRY_DELAY_MS, maxMs = MAX_RETRY_DELAY_MS } = {}) {
  const number = Math.max(1, Number(attempt) || 1);
  return Math.min(maxMs, baseMs * (2 ** (number - 1)));
}

async function queueFileDeletion(input = {}) {
  requireObject(input);
  const { recordingId, companyId = null, now = new Date() } = input;
  const normalizedRecordingId = normalizeObjectId(recordingId, 'Identifiant d’enregistrement');
  const normalizedCompanyId = normalizeOptionalCompanyId(companyId);
  const at = normalizeNow(now);

  const filter = {
    _id: normalizedRecordingId,
    storageCleanupStatus: { $in: [null, 'failed'] },
  };
  if (normalizedCompanyId) filter.companyId = normalizedCompanyId;

  const updated = await MeetingRecording.findOneAndUpdate(
    filter,
    {
      $set: {
        status: 'deleted',
        deletedAt: at,
        storageCleanupStatus: 'pending',
        storageCleanupQueuedAt: at,
        storageCleanupNextAttemptAt: at,
        storageCleanupLastError: '',
      },
    },
    { new: true }
  );
  if (!updated) {
    throw invalidCleanup('Enregistrement introuvable ou déjà en file de suppression.', 404, 'MEETING_RECORDING_NOT_FOUND');
  }
  return updated;
}

async function deleteExpiredFiles(input = {}) {
  requireObject(input);
  const { now = new Date(), limit = 200, dryRun = false } = input;
  const at = normalizeNow(now);
  const safeLimit = Math.min(Math.max(Number(limit) || 200, 1), 1000);

  const expired = await MeetingRecording.find({
    retentionExpiresAt: { $ne: null, $lte: at },
    storageCleanupStatus: { $in: [null, 'failed'] },
  })
    .select('_id companyId storageKey storageProvider storageCleanupStatus')
    .limit(safeLimit)
    .lean();

  const candidates = (Array.isArray(expired) ? expired : []).map((doc) => ({
    recordingId: String(doc._id),
    companyId: doc.companyId ? String(doc.companyId) : null,
    storageKey: doc.storageKey || '',
    storageProvider: doc.storageProvider || '',
  }));

  if (dryRun) {
    return {
      dryRun: true,
      processedAt: at.toISOString(),
      scanned: candidates.length,
      queued: 0,
      skipped: 0,
      candidates,
    };
  }

  const queuedIds = [];
  const errors = [];
  let skipped = 0;
  for (const candidate of candidates) {
    try {
      await queueFileDeletion({
        recordingId: candidate.recordingId,
        companyId: candidate.companyId,
        now: at,
      });
      queuedIds.push(candidate.recordingId);
    } catch (error) {
      skipped += 1;
      errors.push({
        recordingId: candidate.recordingId,
        code: String(error?.code || 'CLEANUP_QUEUE_FAILED').slice(0, 80),
      });
    }
  }

  return {
    dryRun: false,
    processedAt: at.toISOString(),
    scanned: candidates.length,
    queued: queuedIds.length,
    skipped,
    queuedIds,
    errors,
  };
}

async function processPendingDeletion(input = {}) {
  requireObject(input);
  const {
    now = new Date(),
    limit = 20,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    storage = storageService,
    providerOptions = {},
  } = input;
  const at = normalizeNow(now);
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const safeMaxAttempts = Math.min(Math.max(Number(maxAttempts) || DEFAULT_MAX_ATTEMPTS, 1), 20);
  const storageClient = storage && typeof storage.deleteFile === 'function' ? storage : storageService;
  const staleBefore = new Date(at.getTime() - STALE_PROCESSING_MS);
  const cleanupFilter = {
    status: 'deleted',
    storageCleanupStatus: { $in: ['pending', 'failed', 'processing'] },
    $or: [
      { storageCleanupStatus: { $in: ['pending', 'failed'] }, storageCleanupNextAttemptAt: { $lte: at } },
      { storageCleanupStatus: 'processing', storageCleanupStartedAt: { $lte: staleBefore } },
    ],
  };

  const candidates = await MeetingRecording.find(cleanupFilter)
    .sort({ storageCleanupQueuedAt: 1 })
    .limit(safeLimit)
    .lean();

  const summary = { processed: 0, completed: 0, failed: 0, retrying: 0, skipped: 0, results: [] };

  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const claimed = await MeetingRecording.findOneAndUpdate(
      {
        _id: candidate._id,
        ...cleanupFilter,
      },
      {
        $set: { storageCleanupStatus: 'processing', storageCleanupStartedAt: at },
        $inc: { storageCleanupAttempts: 1 },
      },
      { new: true }
    );
    if (!claimed) {
      summary.skipped += 1;
      continue;
    }

    summary.processed += 1;
    try {
      if (claimed.storageKey) {
        await storageClient.deleteFile({
          key: claimed.storageKey,
          provider: claimed.storageProvider || null,
          providerOptions,
        });
      }
      await MeetingRecording.updateOne(
        { _id: claimed._id },
        {
          $set: {
            storageCleanupStatus: 'completed',
            storageCleanedAt: at,
            storageCleanupLastError: '',
            storageCleanupNextAttemptAt: null,
          },
        }
      );
      summary.completed += 1;
      summary.results.push({ recordingId: String(claimed._id), status: 'completed' });
    } catch (error) {
      const attempts = Number(claimed.storageCleanupAttempts) || 1;
      const message = String(error?.message || error || 'storage cleanup failed').slice(0, 500);
      if (attempts >= safeMaxAttempts) {
        await MeetingRecording.updateOne(
          { _id: claimed._id },
          {
            $set: {
              storageCleanupStatus: 'failed',
              storageCleanupLastError: message,
              storageCleanupNextAttemptAt: null,
            },
          }
        );
        summary.failed += 1;
        summary.results.push({ recordingId: String(claimed._id), status: 'failed', error: message });
      } else {
        const delayMs = computeCleanupRetryDelayMs(attempts);
        await MeetingRecording.updateOne(
          { _id: claimed._id },
          {
            $set: {
              storageCleanupStatus: 'failed',
              storageCleanupLastError: message,
              storageCleanupNextAttemptAt: new Date(at.getTime() + delayMs),
            },
          }
        );
        summary.retrying += 1;
        summary.results.push({ recordingId: String(claimed._id), status: 'retrying', error: message });
      }
    }
  }

  return summary;
}

module.exports = {
  CLEANUP_STATUSES,
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_RETRY_DELAY_MS,
  MAX_RETRY_DELAY_MS,
  STALE_PROCESSING_MS,
  computeCleanupRetryDelayMs,
  deleteExpiredFiles,
  processPendingDeletion,
  queueFileDeletion,
};
