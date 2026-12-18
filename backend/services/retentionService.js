const MeetingSession = require('../models/MeetingSession');
const MeetingTranscript = require('../models/MeetingTranscript');
const MeetingMemory = require('../models/MeetingMemory');
const MeetingFile = require('../models/MeetingFile');
const MeetingRecording = require('../models/MeetingRecording');
const MeetingSettings = require('../models/MeetingSettings');
const privacyPolicyService = require('./privacy/privacyPolicyService');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const DEFAULT_RETENTION_DAYS = 30;
const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 1000;

const RETENTION_COLLECTIONS = [
  { key: 'sessions', model: MeetingSession, label: 'MeetingSession' },
  { key: 'transcripts', model: MeetingTranscript, label: 'MeetingTranscript' },
  { key: 'memories', model: MeetingMemory, label: 'MeetingMemory' },
  { key: 'files', model: MeetingFile, label: 'MeetingFile' },
  { key: 'recordings', model: MeetingRecording, label: 'MeetingRecording' },
];

function invalidRetention(message, status = 400, code = 'INVALID_RETENTION_INPUT') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizeOptionalCompanyId(value) {
  if (value === undefined || value === null || value === '') return null;
  const companyId = String(value).trim();
  if (!OBJECT_ID_PATTERN.test(companyId)) throw invalidRetention('Identifiant d’entreprise invalide.');
  return companyId;
}

function normalizeNow(value) {
  const date = value instanceof Date ? value : (value ? new Date(value) : new Date());
  if (!Number.isFinite(date.getTime())) throw invalidRetention('La date de rétention est invalide.');
  return date;
}

function normalizeLimit(value) {
  const limit = Number(value);
  if (!Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_LIMIT);
}

function buildRetentionFilter({ companyId = null, now = new Date() }) {
  const filter = { retentionExpiresAt: { $ne: null, $lte: now } };
  if (companyId) filter.companyId = companyId;
  return filter;
}

async function findExpiredData({ companyId = null, now = new Date(), limit = DEFAULT_LIMIT } = {}) {
  const normalizedCompanyId = normalizeOptionalCompanyId(companyId);
  const at = normalizeNow(now);
  const safeLimit = normalizeLimit(limit);
  const filter = buildRetentionFilter({ companyId: normalizedCompanyId, now: at });

  const items = {};
  const counts = {};
  let total = 0;
  for (const collection of RETENTION_COLLECTIONS) {
    const docs = await collection.model
      .find(filter)
      .select('_id companyId retentionExpiresAt storageKey storageProvider')
      .limit(safeLimit)
      .lean();
    const list = Array.isArray(docs) ? docs : [];
    items[collection.key] = list;
    counts[collection.key] = list.length;
    total += list.length;
  }

  return {
    now: at.toISOString(),
    expiredBefore: at.toISOString(),
    companyId: normalizedCompanyId,
    limit: safeLimit,
    filter,
    items,
    counts,
    total,
  };
}

async function deleteExpiredData({ companyId = null, now = new Date(), limit = DEFAULT_LIMIT, dryRun = false } = {}) {
  const normalizedCompanyId = normalizeOptionalCompanyId(companyId);
  const at = normalizeNow(now);
  const found = await findExpiredData({ companyId: normalizedCompanyId, now: at, limit });
  const deleted = { sessions: 0, transcripts: 0, memories: 0, files: 0, recordings: 0 };

  if (dryRun) {
    return {
      dryRun: true,
      processedAt: at.toISOString(),
      companyId: normalizedCompanyId,
      scanned: found.counts,
      deleted,
      totalDeleted: 0,
      storageCleanupPending: [],
    };
  }

  for (const collection of RETENTION_COLLECTIONS) {
    if (collection.key === 'recordings') continue;
    const ids = (found.items[collection.key] || []).map((doc) => doc._id).filter(Boolean);
    if (!ids.length) continue;
    const filter = { _id: { $in: ids } };
    if (normalizedCompanyId) filter.companyId = normalizedCompanyId;
    const result = await collection.model.deleteMany(filter);
    deleted[collection.key] = Number(result?.deletedCount) || 0;
  }

  const recordingIds = (found.items.recordings || []).map((doc) => doc._id).filter(Boolean);
  if (recordingIds.length) {
    const filter = { _id: { $in: recordingIds } };
    if (normalizedCompanyId) filter.companyId = normalizedCompanyId;
    const result = await MeetingRecording.updateMany(
      filter,
      { $set: { status: 'deleted', deletedAt: at } }
    );
    deleted.recordings = Number(result?.modifiedCount) || 0;
  }

  // Physical audio deletion (S3/R2/GCS) will plug in here in Phase 2.
  const storageCleanupPending = (found.items.recordings || [])
    .filter((doc) => doc.storageKey)
    .map((doc) => ({
      recordingId: String(doc._id),
      storageProvider: doc.storageProvider || '',
      storageKey: doc.storageKey,
    }));

  const totalDeleted = Object.values(deleted).reduce((sum, count) => sum + count, 0);
  return {
    dryRun: false,
    processedAt: at.toISOString(),
    companyId: normalizedCompanyId,
    scanned: found.counts,
    deleted,
    totalDeleted,
    storageCleanupPending,
  };
}

async function anonymizeData({ companyId = null, now = new Date(), limit = DEFAULT_LIMIT } = {}) {
  const normalizedCompanyId = normalizeOptionalCompanyId(companyId);
  const at = normalizeNow(now);
  const found = await findExpiredData({ companyId: normalizedCompanyId, now: at, limit });
  const counts = { sessions: 0, transcripts: 0, memories: 0, recordings: 0 };

  const idsFor = (key) => (found.items[key] || []).map((doc) => doc._id).filter(Boolean);
  const scopeFilter = (ids) => {
    const filter = { _id: { $in: ids } };
    if (normalizedCompanyId) filter.companyId = normalizedCompanyId;
    return filter;
  };

  const sessionIds = idsFor('sessions');
  if (sessionIds.length) {
    const result = await MeetingSession.updateMany(
      scopeFilter(sessionIds),
      { $set: { title: 'Réunion anonymisée', objectives: '', status: 'expired' } }
    );
    counts.sessions = Number(result?.modifiedCount) || 0;
  }

  const transcriptIds = idsFor('transcripts');
  if (transcriptIds.length) {
    const result = await MeetingTranscript.updateMany(
      scopeFilter(transcriptIds),
      { $set: { segments: [], metadata: { anonymized: true }, errorMessage: '' } }
    );
    counts.transcripts = Number(result?.modifiedCount) || 0;
  }

  const memoryIds = idsFor('memories');
  if (memoryIds.length) {
    const result = await MeetingMemory.updateMany(
      scopeFilter(memoryIds),
      { $set: { content: 'Contenu anonymisé', title: '', tags: [], encrypted: false, status: 'archived' } }
    );
    counts.memories = Number(result?.modifiedCount) || 0;
  }

  const recordingIds = idsFor('recordings');
  if (recordingIds.length) {
    const result = await MeetingRecording.updateMany(
      scopeFilter(recordingIds),
      { $set: { status: 'deleted', deletedAt: at } }
    );
    counts.recordings = Number(result?.modifiedCount) || 0;
  }

  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return {
    anonymizedAt: at.toISOString(),
    companyId: normalizedCompanyId,
    scanned: found.counts,
    counts,
    total,
  };
}

async function getRetentionPolicy({ companyId } = {}) {
  const normalizedCompanyId = normalizeOptionalCompanyId(companyId);
  if (!normalizedCompanyId) throw invalidRetention('Identifiant d’entreprise obligatoire.');
  const [settings, privacyPolicy] = await Promise.all([
    MeetingSettings.findOne({ companyId: normalizedCompanyId }).lean(),
    privacyPolicyService.resolveRuntimePolicy({ companyId: normalizedCompanyId }),
  ]);
  if (privacyPolicy?.source === 'company') {
    return {
      companyId: normalizedCompanyId,
      source: 'privacy_profile',
      profileKey: privacyPolicy.profileKey,
      retentionDays: privacyPolicy.retentionDays,
      recordingRetentionDays: privacyPolicy.recordingRetentionDays,
      memoryRetentionDays: privacyPolicy.memoryRetentionDays,
    };
  }
  return {
    companyId: normalizedCompanyId,
    source: settings ? 'settings' : 'defaults',
    retentionDays: Number.isInteger(settings?.retentionDays) ? settings.retentionDays : DEFAULT_RETENTION_DAYS,
    recordingRetentionDays: Number.isInteger(settings?.recordingRetentionDays)
      ? settings.recordingRetentionDays
      : DEFAULT_RETENTION_DAYS,
  };
}

async function generateRetentionReport({ companyId = null, now = new Date(), limit = DEFAULT_LIMIT } = {}) {
  const normalizedCompanyId = normalizeOptionalCompanyId(companyId);
  const at = normalizeNow(now);
  const found = await findExpiredData({ companyId: normalizedCompanyId, now: at, limit });
  const policy = normalizedCompanyId
    ? await getRetentionPolicy({ companyId: normalizedCompanyId })
    : {
      source: 'defaults',
      retentionDays: DEFAULT_RETENTION_DAYS,
      recordingRetentionDays: DEFAULT_RETENTION_DAYS,
    };

  return {
    generatedAt: at.toISOString(),
    companyId: normalizedCompanyId,
    collections: RETENTION_COLLECTIONS.map((collection) => collection.label),
    expired: found.counts,
    totalExpired: found.total,
    policy,
  };
}

module.exports = {
  DEFAULT_RETENTION_DAYS,
  RETENTION_COLLECTIONS,
  anonymizeData,
  buildRetentionFilter,
  deleteExpiredData,
  findExpiredData,
  generateRetentionReport,
  getRetentionPolicy,
};
