const crypto = require('crypto');
const mongoose = require('mongoose');
const MeetingMemory = require('../models/MeetingMemory');
const encryptionService = require('./encryptionService');
const { loadEncryptionConfig } = require('../config/encryption');

const MEMORY_KINDS = new Set(['summary', 'decision', 'task', 'preference', 'important_info', 'relation', 'other']);
const MEMORY_STATUSES = new Set(['active', 'resolved', 'stale', 'archived']);
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function invalidMemory(message, status = 400, code = 'INVALID_MEETING_MEMORY') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizeOptionalId(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw invalidMemory(`${label} est invalide.`);
  return text;
}

function normalizeUnitNumber(value, label, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1) {
    throw invalidMemory(`${label} doit être un nombre entre 0 et 1.`);
  }
  return number;
}

function normalizeMeetingMemoryInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidMemory('Les informations de mémoire sont invalides.');
  }
  const companyId = String(input.companyId || '').trim();
  if (!OBJECT_ID_PATTERN.test(companyId)) throw invalidMemory('Identifiant d’entreprise invalide.');

  const content = String(input.content || '').trim().slice(0, 4000);
  if (!content) throw invalidMemory('Le contenu de la mémoire est obligatoire.');

  const kind = String(input.kind || 'summary').trim().toLowerCase();
  if (!MEMORY_KINDS.has(kind)) throw invalidMemory('Le type de mémoire est invalide.');
  const status = String(input.status || 'active').trim().toLowerCase();
  if (!MEMORY_STATUSES.has(status)) throw invalidMemory('Le statut de mémoire est invalide.');

  const tags = [...new Set(
    (Array.isArray(input.tags) ? input.tags : [])
      .map((tag) => String(tag || '').trim().slice(0, 32))
      .filter(Boolean)
  )].slice(0, 20);

  const sourceSegmentIds = (Array.isArray(input.sourceSegmentIds) ? input.sourceSegmentIds : [])
    .map((id) => normalizeOptionalId(id, 'Un segment source'))
    .filter(Boolean)
    .slice(0, 50);

  let validFrom = null;
  if (input.validFrom) {
    validFrom = new Date(input.validFrom);
    if (!Number.isFinite(validFrom.getTime())) throw invalidMemory('La date de validité est invalide.');
  }

  const contentHash = crypto.createHash('sha256').update(content, 'utf8').digest('hex');

  return {
    companyId,
    customerId: normalizeOptionalId(input.customerId, 'Le client'),
    meetingId: normalizeOptionalId(input.meetingId, 'La réunion'),
    kind,
    title: String(input.title || '').trim().slice(0, 160),
    content,
    status,
    confidence: normalizeUnitNumber(input.confidence, 'La confiance', null),
    importance: normalizeUnitNumber(input.importance, 'L’importance', 0.5),
    tags,
    sourceSegmentIds,
    contentHash,
    embeddingModel: String(input.embeddingModel || '').trim().slice(0, 60),
    validFrom,
  };
}

// Text prepared for future embeddings / RAG indexing.
function buildMemoryEmbeddingText(entry = {}) {
  return [
    entry.title || '',
    entry.content || '',
    ...(Array.isArray(entry.tags) ? entry.tags : []),
  ].filter(Boolean).join('\n').slice(0, 4000);
}

async function createMeetingMemoryEntry(input = {}) {
  const data = normalizeMeetingMemoryInput(input);
  return MeetingMemory.create(data);
}

// Stores memory content encrypted at rest (AES-256-GCM). Content hash still references the plaintext.
async function createEncryptedMeetingMemoryEntry(input = {}, options = {}) {
  const data = normalizeMeetingMemoryInput(input);
  const encryptionConfig = loadEncryptionConfig(options.env || process.env);
  return MeetingMemory.create({
    ...data,
    content: encryptionService.encrypt(data.content, options),
    encrypted: true,
    encryptionVersion: encryptionConfig.version,
  });
}

function decryptMeetingMemoryEntry(entry, options = {}) {
  if (!entry || entry.encrypted !== true) return entry;
  const copy = typeof entry.toObject === 'function' ? entry.toObject() : { ...entry };
  copy.content = encryptionService.decrypt(copy.content, options);
  copy.encrypted = false;
  return copy;
}

async function listMeetingMemory({ companyId, customerId = null, status = 'active', limit = 50 } = {}) {
  const normalizedCompanyId = String(companyId || '').trim();
  if (!OBJECT_ID_PATTERN.test(normalizedCompanyId)) throw invalidMemory('Identifiant d’entreprise invalide.');
  const filter = { companyId: normalizedCompanyId };
  if (customerId) filter.customerId = normalizeOptionalId(customerId, 'Le client');
  if (status) {
    const normalizedStatus = String(status).trim().toLowerCase();
    if (!MEMORY_STATUSES.has(normalizedStatus)) throw invalidMemory('Le statut de mémoire est invalide.');
    filter.status = normalizedStatus;
  }
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return MeetingMemory.find(filter).sort({ createdAt: -1 }).limit(safeLimit).lean();
}

async function archiveMeetingMemoryEntry({ companyId, memoryId } = {}) {
  const normalizedCompanyId = String(companyId || '').trim();
  const normalizedMemoryId = String(memoryId || '').trim();
  if (!OBJECT_ID_PATTERN.test(normalizedCompanyId)) throw invalidMemory('Identifiant d’entreprise invalide.');
  if (!mongoose.Types.ObjectId.isValid(normalizedMemoryId)) throw invalidMemory('Identifiant de mémoire invalide.');
  return MeetingMemory.findOneAndUpdate(
    { _id: normalizedMemoryId, companyId: normalizedCompanyId },
    { $set: { status: 'archived' } },
    { new: true }
  );
}

module.exports = {
  MEMORY_KINDS,
  MEMORY_STATUSES,
  archiveMeetingMemoryEntry,
  buildMemoryEmbeddingText,
  createEncryptedMeetingMemoryEntry,
  createMeetingMemoryEntry,
  decryptMeetingMemoryEntry,
  listMeetingMemory,
  normalizeMeetingMemoryInput,
};
