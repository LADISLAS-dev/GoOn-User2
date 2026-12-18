const mongoose = require('mongoose');
const MeetingRecording = require('../models/MeetingRecording');
const storageService = require('./storage/storageService');

const RECORDING_STATUSES = ['pending', 'uploading', 'uploaded', 'processing', 'completed', 'failed', 'deleted'];
const STORAGE_PROVIDERS = ['s3', 'r2', 'gcs', 'local'];
const STORAGE_ADAPTERS = {
  s3: { provider: 's3', label: 'AWS S3', signedUploads: true, serverSideEncryption: true },
  r2: { provider: 'r2', label: 'Cloudflare R2', signedUploads: true, serverSideEncryption: true },
  gcs: { provider: 'gcs', label: 'Google Cloud Storage', signedUploads: true, serverSideEncryption: true },
  local: { provider: 'local', label: 'Local storage', signedUploads: false, serverSideEncryption: false },
};
const FILE_TYPES = ['audio', 'video', 'other'];
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const MIME_PATTERN = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i;

const AUDIO_EXTENSIONS = ['m4a', 'aac', 'wav', 'mp3'];
const AUDIO_MIME_BY_EXTENSION = Object.freeze({
  m4a: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'],
  aac: ['audio/aac', 'audio/x-aac', 'audio/aacp'],
  wav: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
  mp3: ['audio/mpeg', 'audio/mp3', 'audio/mpeg3'],
});
const DEFAULT_MAX_AUDIO_SIZE_BYTES = 200 * 1024 * 1024;
const DEFAULT_MAX_AUDIO_DURATION_SEC = 4 * 60 * 60;
const DEFAULT_UPLOAD_URL_TTL_SEC = 15 * 60;
const UPLOADABLE_STATUSES = ['pending', 'uploading', 'failed'];

function invalidRecording(message, status = 400, code = 'INVALID_MEETING_RECORDING') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function requireObject(input, message = 'Les informations d’enregistrement sont invalides.') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalidRecording(message);
}

function normalizeObjectId(value, label) {
  const text = String(value || '').trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw invalidRecording(`${label} est invalide.`);
  return text;
}

function normalizeNonNegative(value, label, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw invalidRecording(`${label} doit être un nombre positif ou nul.`);
  return number;
}

function normalizeStorageProvider(value, fallback = 's3') {
  const provider = String(value || fallback).trim().toLowerCase();
  if (!STORAGE_PROVIDERS.includes(provider)) throw invalidRecording('Fournisseur de stockage invalide.');
  return provider;
}

function normalizeFileType(value, fallback = 'audio') {
  const type = String(value || fallback).trim().toLowerCase();
  if (!FILE_TYPES.includes(type)) throw invalidRecording('Type de fichier invalide.');
  return type;
}

function normalizeMimeType(value, fallback = 'audio/webm') {
  const mime = String(value || fallback).trim().toLowerCase().slice(0, 120);
  if (!MIME_PATTERN.test(mime)) throw invalidRecording('Type MIME invalide.');
  return mime;
}

function normalizeStorageKey(value) {
  if (value === undefined || value === null) return '';
  const key = String(value).trim().slice(0, 500);
  if (key.includes('..')) throw invalidRecording('Clé de stockage invalide.');
  return key;
}

function normalizeEncryptionVersion(value) {
  if (value === undefined || value === null || value === '') return null;
  const version = Number(value);
  if (!Number.isInteger(version) || version < 1 || version > 9999) {
    throw invalidRecording('Version de chiffrement invalide.');
  }
  return version;
}

function normalizeNow(value) {
  const date = value instanceof Date ? value : (value ? new Date(value) : new Date());
  if (!Number.isFinite(date.getTime())) throw invalidRecording('La date d’enregistrement est invalide.');
  return date;
}

function normalizeUploadExpiry(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_UPLOAD_URL_TTL_SEC;
  const seconds = Number(value);
  if (!Number.isInteger(seconds) || seconds < 60 || seconds > 3600) {
    throw invalidRecording('La durée de validité de l’URL d’upload doit être comprise entre 60 et 3600 secondes.');
  }
  return seconds;
}

function getAudioLimit(name, fallback, env) {
  const source = env || process.env;
  const raw = source?.[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const number = Number(raw);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function normalizeAudioFormat({ fileName = '', mimeType = '', fallbackMime = '' } = {}) {
  const cleanedMime = String(mimeType || fallbackMime || '').trim().toLowerCase();
  if (!cleanedMime) {
    throw invalidRecording('Type MIME audio obligatoire.', 400, 'INVALID_AUDIO_FORMAT');
  }
  const mimeEntry = Object.entries(AUDIO_MIME_BY_EXTENSION).find(([, mimes]) => mimes.includes(cleanedMime));
  if (!mimeEntry) {
    throw invalidRecording(
      'Format audio non supporté. Formats acceptés : m4a, aac, wav, mp3.',
      400,
      'INVALID_AUDIO_FORMAT'
    );
  }
  const mimeExtension = mimeEntry[0];
  const name = String(fileName || '').trim().toLowerCase();
  let extension = mimeExtension;
  if (name) {
    const match = name.match(/\.([a-z0-9]+)$/);
    extension = match ? match[1] : '';
    if (!extension || !AUDIO_EXTENSIONS.includes(extension)) {
      throw invalidRecording(
        'Extension audio non supportée. Formats acceptés : m4a, aac, wav, mp3.',
        400,
        'INVALID_AUDIO_FORMAT'
      );
    }
    if (extension !== mimeExtension) {
      throw invalidRecording(
        'L’extension du fichier audio ne correspond pas au type MIME.',
        400,
        'INVALID_AUDIO_FORMAT'
      );
    }
  }
  return { extension, mimeType: cleanedMime };
}

function validateAudioLimits({ size, duration, env } = {}) {
  const maxSize = getAudioLimit('MEETING_MAX_AUDIO_SIZE_BYTES', DEFAULT_MAX_AUDIO_SIZE_BYTES, env);
  const maxDuration = getAudioLimit('MEETING_MAX_AUDIO_DURATION_SEC', DEFAULT_MAX_AUDIO_DURATION_SEC, env);
  const normalizedSize = normalizeNonNegative(size, 'La taille');
  const normalizedDuration = normalizeNonNegative(duration, 'La durée');
  if (normalizedSize > maxSize) {
    throw invalidRecording(
      `Fichier audio trop volumineux (maximum ${Math.floor(maxSize / (1024 * 1024))} Mo).`,
      413,
      'AUDIO_FILE_TOO_LARGE'
    );
  }
  if (normalizedDuration > maxDuration) {
    throw invalidRecording(
      'Durée audio trop longue pour l’enregistrement.',
      400,
      'AUDIO_DURATION_TOO_LONG'
    );
  }
  return { size: normalizedSize, duration: normalizedDuration, maxSize, maxDuration };
}

// Placeholder descriptors kept for compatibility; real storage goes through storageService.
function getStorageAdapter(provider) {
  const normalized = normalizeStorageProvider(provider);
  return { ...STORAGE_ADAPTERS[normalized] };
}

async function createRecording(input = {}) {
  requireObject(input);
  const {
    companyId,
    meetingId,
    storageProvider = 's3',
    storageKey = '',
    fileType = 'audio',
    mimeType = 'audio/webm',
    size = 0,
    duration = 0,
    encryptionVersion = null,
    metadata = {},
    retentionDays = 0,
    now = new Date(),
    session = null,
  } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedMeetingId = normalizeObjectId(meetingId, 'Identifiant de réunion');
  const at = normalizeNow(now);

  let normalizedRetentionDays = 0;
  if (retentionDays !== undefined && retentionDays !== null && retentionDays !== '') {
    normalizedRetentionDays = Number(retentionDays);
    if (!Number.isInteger(normalizedRetentionDays) || normalizedRetentionDays < 0 || normalizedRetentionDays > 3650) {
      throw invalidRecording('La durée de rétention doit être un entier entre 0 et 3650.');
    }
  }

  let safeMetadata = {};
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    try {
      const serialized = JSON.stringify(metadata);
      if (serialized.length <= 20000) safeMetadata = JSON.parse(serialized);
    } catch (_) {
      safeMetadata = {};
    }
  }

  const doc = {
    companyId: normalizedCompanyId,
    meetingId: normalizedMeetingId,
    storageProvider: normalizeStorageProvider(storageProvider),
    storageKey: normalizeStorageKey(storageKey),
    fileType: normalizeFileType(fileType),
    mimeType: normalizeMimeType(mimeType),
    size: normalizeNonNegative(size, 'La taille'),
    duration: normalizeNonNegative(duration, 'La durée'),
    encryptionVersion: normalizeEncryptionVersion(encryptionVersion),
    metadata: safeMetadata,
    retentionExpiresAt: normalizedRetentionDays > 0
      ? new Date(at.getTime() + normalizedRetentionDays * 24 * 60 * 60 * 1000)
      : null,
    status: 'pending',
    error: '',
    startedUploadAt: null,
    uploadedAt: null,
    deletedAt: null,
  };

  if (session) {
    const [created] = await MeetingRecording.create([doc], { session });
    return created;
  }
  return MeetingRecording.create(doc);
}

async function startRecording(input = {}) {
  requireObject(input);
  const env = input.env || process.env;
  const now = normalizeNow(input.now);
  return createRecording({
    ...input,
    storageProvider: input.storageProvider || env.STORAGE_PROVIDER || 'local',
    mimeType: input.mimeType || 'audio/mp4',
    fileType: 'audio',
    metadata: {
      ...(input.metadata && typeof input.metadata === 'object' ? input.metadata : {}),
      startedAt: now.toISOString(),
    },
    now,
  });
}

async function createUploadUrl(input = {}) {
  requireObject(input);
  const {
    companyId,
    meetingId,
    recordingId,
    fileName = '',
    mimeType = '',
    size,
    duration,
    now = new Date(),
    expiresInSec = DEFAULT_UPLOAD_URL_TTL_SEC,
    provider = null,
    env = process.env,
    storage = storageService,
    providerOptions = {},
  } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedMeetingId = normalizeObjectId(meetingId, 'Identifiant de réunion');
  const normalizedRecordingId = normalizeObjectId(recordingId, 'Identifiant d’enregistrement');
  const at = normalizeNow(now);
  const ttl = normalizeUploadExpiry(expiresInSec);

  const recording = await MeetingRecording.findOne({
    _id: normalizedRecordingId,
    companyId: normalizedCompanyId,
    meetingId: normalizedMeetingId,
  }).lean();
  if (!recording) throw invalidRecording('Enregistrement introuvable pour cette réunion.', 404, 'MEETING_RECORDING_NOT_FOUND');
  if (!UPLOADABLE_STATUSES.includes(recording.status)) {
    throw invalidRecording('Cet enregistrement n’est pas en attente d’upload.', 409, 'RECORDING_NOT_UPLOADABLE');
  }

  const metadata = recording.metadata && typeof recording.metadata === 'object' ? recording.metadata : {};
  const format = normalizeAudioFormat({
    fileName: fileName || metadata.originalFileName || '',
    mimeType: mimeType || recording.mimeType,
  });
  validateAudioLimits({
    size: size !== undefined && size !== null && size !== '' ? size : recording.size,
    duration: duration !== undefined && duration !== null && duration !== '' ? duration : recording.duration,
    env,
  });

  const providerName = normalizeStorageProvider(provider || recording.storageProvider || env?.STORAGE_PROVIDER || 'local');
  const storageKey = `recordings/${normalizedCompanyId}/${normalizedMeetingId}/${normalizedRecordingId}.${format.extension}`;
  const signed = await storage.getSignedUrl({
    key: storageKey,
    expiresInSec: ttl,
    operation: 'put',
    provider: providerName,
    providerOptions: { ...(providerOptions || {}), env },
  });

  const update = {
    $set: {
      status: 'uploading',
      storageProvider: providerName,
      storageKey,
      mimeType: format.mimeType,
      startedUploadAt: at,
      error: '',
      metadata: {
        ...metadata,
        originalFileName: fileName ? String(fileName).trim().slice(0, 200) : (metadata.originalFileName || ''),
        fileExtension: format.extension,
      },
    },
  };
  if (size !== undefined && size !== null && size !== '') update.$set.size = normalizeNonNegative(size, 'La taille');

  const updated = await MeetingRecording.findOneAndUpdate(
    {
      _id: normalizedRecordingId,
      companyId: normalizedCompanyId,
      meetingId: normalizedMeetingId,
      status: { $in: UPLOADABLE_STATUSES },
    },
    update,
    { new: true }
  );
  if (!updated) throw invalidRecording('Enregistrement introuvable ou non uploadable.', 404, 'MEETING_RECORDING_NOT_FOUND');

  return {
    uploadUrl: signed.url,
    recordingId: normalizedRecordingId,
    expiresAt: signed.expiresAt,
    method: signed.method || 'PUT',
    storageProvider: providerName,
    storageKey,
    mimeType: format.mimeType,
    expiresInSec: signed.expiresInSec || ttl,
  };
}

async function completeRecordingUpload(input = {}) {
  requireObject(input);
  const {
    companyId,
    meetingId,
    recordingId,
    size,
    duration,
    mimeType = '',
    fileName = '',
    now = new Date(),
    env = process.env,
    storage = storageService,
    providerOptions = {},
    session = null,
  } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedMeetingId = normalizeObjectId(meetingId, 'Identifiant de réunion');
  const normalizedRecordingId = normalizeObjectId(recordingId, 'Identifiant d’enregistrement');
  const at = normalizeNow(now);

  const recording = await MeetingRecording.findOne({
    _id: normalizedRecordingId,
    companyId: normalizedCompanyId,
    meetingId: normalizedMeetingId,
  }).lean();
  if (!recording) throw invalidRecording('Enregistrement introuvable pour cette réunion.', 404, 'MEETING_RECORDING_NOT_FOUND');
  if (!UPLOADABLE_STATUSES.includes(recording.status)) {
    throw invalidRecording('Cet enregistrement est déjà finalisé ou supprimé.', 409, 'RECORDING_UPLOAD_NOT_COMPLETABLE');
  }
  if (!recording.storageKey) {
    throw invalidRecording('Aucune clé de stockage associée à cet enregistrement.', 409, 'RECORDING_UPLOAD_MISSING');
  }

  const metadata = recording.metadata && typeof recording.metadata === 'object' ? recording.metadata : {};
  const format = normalizeAudioFormat({
    fileName: fileName || metadata.originalFileName || '',
    mimeType: mimeType || recording.mimeType,
  });

  const storageOptions = {
    key: recording.storageKey,
    provider: recording.storageProvider || null,
    providerOptions: { ...(providerOptions || {}), env },
  };
  const exists = await storage.fileExists(storageOptions);
  if (!exists) {
    throw invalidRecording('Le fichier audio n’a pas été trouvé dans le stockage.', 409, 'RECORDING_UPLOAD_MISSING');
  }

  let actualSize = size !== undefined && size !== null && size !== '' ? Number(size) : Number(recording.size || 0);
  if ((!Number.isFinite(actualSize) || actualSize <= 0) && typeof storage.getFileMetadata === 'function') {
    try {
      const fileMeta = await storage.getFileMetadata(storageOptions);
      if (fileMeta && Number(fileMeta.size) > 0) actualSize = Number(fileMeta.size);
    } catch (_) {
      // Metadata lookup is best-effort; the size below is still validated.
    }
  }
  const actualDuration = duration !== undefined && duration !== null && duration !== ''
    ? Number(duration)
    : Number(recording.duration || 0);
  validateAudioLimits({ size: actualSize, duration: actualDuration, env });
  if (!Number.isFinite(actualSize) || actualSize <= 0) {
    throw invalidRecording('Taille du fichier audio invalide.', 400, 'INVALID_AUDIO_FILE_SIZE');
  }

  const options = { new: true };
  if (session) options.session = session;
  const updated = await MeetingRecording.findOneAndUpdate(
    {
      _id: normalizedRecordingId,
      companyId: normalizedCompanyId,
      meetingId: normalizedMeetingId,
      status: { $in: UPLOADABLE_STATUSES },
    },
    {
      $set: {
        status: 'uploaded',
        uploadedAt: at,
        size: normalizeNonNegative(actualSize, 'La taille'),
        duration: normalizeNonNegative(actualDuration, 'La durée'),
        mimeType: format.mimeType,
        error: '',
      },
    },
    options
  );
  if (!updated) throw invalidRecording('Cet enregistrement est déjà finalisé ou supprimé.', 409, 'RECORDING_UPLOAD_NOT_COMPLETABLE');
  return updated;
}

async function listRecordings(input = {}) {
  requireObject(input);
  const { companyId, meetingId, limit = 50 } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedMeetingId = normalizeObjectId(meetingId, 'Identifiant de réunion');
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  return MeetingRecording.find({
    companyId: normalizedCompanyId,
    meetingId: normalizedMeetingId,
    status: { $ne: 'deleted' },
  })
    .select('meetingId status fileType mimeType size duration storageProvider createdAt updatedAt uploadedAt metadata')
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean();
}

async function startUpload(input = {}) {
  requireObject(input);
  const {
    companyId,
    recordingId,
    storageKey = null,
    mimeType = null,
    size = null,
    now = new Date(),
  } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedRecordingId = normalizeObjectId(recordingId, 'Identifiant d’enregistrement');
  const at = normalizeNow(now);
  const update = { $set: { status: 'uploading', startedUploadAt: at, error: '' } };
  if (storageKey !== null && storageKey !== undefined) update.$set.storageKey = normalizeStorageKey(storageKey);
  if (mimeType !== null && mimeType !== undefined) update.$set.mimeType = normalizeMimeType(mimeType);
  if (size !== null && size !== undefined) update.$set.size = normalizeNonNegative(size, 'La taille');

  const updated = await MeetingRecording.findOneAndUpdate(
    { _id: normalizedRecordingId, companyId: normalizedCompanyId, status: { $in: ['pending', 'failed'] } },
    update,
    { new: true }
  );
  if (!updated) throw invalidRecording('Enregistrement introuvable ou non uploadable.', 404, 'MEETING_RECORDING_NOT_FOUND');
  return updated;
}

async function completeUpload(input = {}) {
  requireObject(input);
  const {
    companyId,
    recordingId,
    size = null,
    duration = null,
    storageKey = null,
    mimeType = null,
    now = new Date(),
  } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedRecordingId = normalizeObjectId(recordingId, 'Identifiant d’enregistrement');
  const at = normalizeNow(now);
  const update = { $set: { status: 'uploaded', uploadedAt: at, error: '' } };
  if (size !== null && size !== undefined) update.$set.size = normalizeNonNegative(size, 'La taille');
  if (duration !== null && duration !== undefined) update.$set.duration = normalizeNonNegative(duration, 'La durée');
  if (storageKey !== null && storageKey !== undefined) update.$set.storageKey = normalizeStorageKey(storageKey);
  if (mimeType !== null && mimeType !== undefined) update.$set.mimeType = normalizeMimeType(mimeType);

  const updated = await MeetingRecording.findOneAndUpdate(
    { _id: normalizedRecordingId, companyId: normalizedCompanyId, status: { $in: ['uploading', 'pending'] } },
    update,
    { new: true }
  );
  if (!updated) throw invalidRecording('Enregistrement introuvable ou déjà finalisé.', 404, 'MEETING_RECORDING_NOT_FOUND');
  return updated;
}

async function deleteRecording(input = {}) {
  requireObject(input);
  const { companyId, recordingId, now = new Date(), session = null } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedRecordingId = normalizeObjectId(recordingId, 'Identifiant d’enregistrement');
  const at = normalizeNow(now);

  const options = { new: true };
  if (session) options.session = session;
  const updated = await MeetingRecording.findOneAndUpdate(
    { _id: normalizedRecordingId, companyId: normalizedCompanyId, status: { $ne: 'deleted' } },
    {
      $set: {
        status: 'deleted',
        deletedAt: at,
        storageCleanupStatus: 'pending',
        storageCleanupQueuedAt: at,
        storageCleanupNextAttemptAt: at,
      },
    },
    options
  );
  if (!updated) throw invalidRecording('Enregistrement introuvable ou déjà supprimé.', 404, 'MEETING_RECORDING_NOT_FOUND');
  return updated;
}

async function getRecording(input = {}) {
  requireObject(input);
  const { companyId, recordingId } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  if (!mongoose.Types.ObjectId.isValid(String(recordingId || ''))) {
    throw invalidRecording('Identifiant d’enregistrement invalide.');
  }
  return MeetingRecording.findOne({ _id: String(recordingId), companyId: normalizedCompanyId }).lean();
}

module.exports = {
  AUDIO_EXTENSIONS,
  AUDIO_MIME_BY_EXTENSION,
  DEFAULT_MAX_AUDIO_DURATION_SEC,
  DEFAULT_MAX_AUDIO_SIZE_BYTES,
  DEFAULT_UPLOAD_URL_TTL_SEC,
  FILE_TYPES,
  RECORDING_STATUSES,
  STORAGE_ADAPTERS,
  STORAGE_PROVIDERS,
  completeRecordingUpload,
  completeUpload,
  createRecording,
  createUploadUrl,
  deleteRecording,
  getRecording,
  getStorageAdapter,
  listRecordings,
  normalizeAudioFormat,
  normalizeStorageProvider,
  startRecording,
  startUpload,
  validateAudioLimits,
};
