const MeetingMemory = require('../models/MeetingMemory');
const meetingMemoryService = require('./meetingMemoryService');
const privacyEncryptionService = require('./privacy/privacyEncryptionService');
const { loadEncryptionConfig } = require('../config/encryption');
const {
  MEMORY_LEVELS,
  asArray,
  buildMemoryAccessFilter,
  canAccessMemory,
  findLean,
  findOneLean,
  invalidInput,
  isValidObjectId,
  normalizeNow,
  normalizeTeamIds,
  rankMemoriesByQuery,
  requireObjectId,
  resolveModels,
  resolveQueryEmbedding,
  serializeMemory,
  toPlain,
} = require('./aiExperience/experienceCore');

function normalizeMemoryLevel(value) {
  const level = String(value || 'company').trim().toLowerCase();
  if (!MEMORY_LEVELS.includes(level)) throw invalidInput('Niveau de mémoire invalide.');
  return level;
}

function normalizeMemoryInput(input = {}, { companyId, userId, policy = null } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidInput('Les informations de mémoire sont invalides.');
  }
  const base = meetingMemoryService.normalizeMeetingMemoryInput({
    ...input,
    companyId: companyId || input.companyId,
  });
  const level = normalizeMemoryLevel(input.memoryLevel || input.level || 'company');
  let ownerId = input.ownerId ? String(input.ownerId).trim() : null;
  let teamId = input.teamId ? String(input.teamId).trim().slice(0, 80) : '';
  if (level === 'personal') {
    ownerId = ownerId || (userId ? String(userId) : null);
    if (!ownerId || !isValidObjectId(ownerId)) throw invalidInput('Un propriétaire est requis pour une mémoire personnelle.');
    teamId = '';
  } else if (level === 'team') {
    if (!teamId) {
      const defaultTeam = input.defaultTeamId || input.actorTeamId || '';
      teamId = String(defaultTeam || '').trim().slice(0, 80);
    }
    if (!teamId) throw invalidInput('Une équipe est requise pour une mémoire d’équipe.');
    ownerId = ownerId || (userId ? String(userId) : null);
  } else if (level === 'client') {
    if (!base.customerId) throw invalidInput('Un client est requis pour une mémoire client.');
    ownerId = ownerId || (userId ? String(userId) : null);
  } else {
    ownerId = ownerId || (userId ? String(userId) : null);
  }
  const sensitive = input.sensitive === true || Boolean(input.confidential);
  return {
    ...base,
    memoryLevel: level,
    ownerId: ownerId && isValidObjectId(ownerId) ? ownerId : null,
    teamId,
    sensitive,
    source: ['meeting', 'manual', 'automation', 'import'].includes(input.source) ? input.source : 'manual',
    policy,
  };
}

function isEncryptionRequiredByPolicy(policy) {
  return Boolean(policy && (policy.encryptionRequired === true || policy.encryption?.required === true));
}

function protectContent(content, { sensitive = false, policy = null, env = process.env } = {}) {
  const policyRequires = isEncryptionRequiredByPolicy(policy);
  if (!sensitive && !policyRequires) {
    return { content, encrypted: false, encryptionVersion: null };
  }
  try {
    if (policyRequires) {
      const encrypted = privacyEncryptionService.encryptTextForPolicy(content, policy, { env });
      const config = loadEncryptionConfig(env);
      return { content: encrypted.value, encrypted: encrypted.encrypted !== false, encryptionVersion: config.version || null };
    }
    const value = privacyEncryptionService.encryptValue(content, { env });
    const config = loadEncryptionConfig(env);
    return { content: value, encrypted: true, encryptionVersion: config.version || null };
  } catch (error) {
    if (error?.code === 'PRIVACY_ENCRYPTION_CONFIGURATION_MISSING' || error?.code === 'PRIVACY_ENCRYPTION_REQUIRED') throw error;
    const wrapped = new Error('Le chiffrement est requis pour cette mémoire sensible mais la clé de chiffrement n’est pas configurée.');
    wrapped.status = 503;
    wrapped.code = 'MEMORY_ENCRYPTION_CONFIGURATION_MISSING';
    throw wrapped;
  }
}

async function createWithSession(Model, data, session) {
  if (session) {
    const [created] = await Model.create([data], { session });
    return created;
  }
  return Model.create(data);
}

async function createMemory({
  companyId,
  userId = null,
  input = {},
  models = {},
  policy = null,
  env = process.env,
  session = null,
  access = null,
} = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalized = normalizeMemoryInput(input, { companyId: normalizedCompanyId, userId, policy });
  const duplicate = await findOneLean(M.MeetingMemory, {
    companyId: normalizedCompanyId,
    contentHash: normalized.contentHash,
    status: { $ne: 'archived' },
  });
  if (duplicate) {
    return { memory: serializeMemory(duplicate, { env }), deduplicated: true };
  }
  const protectedContent = protectContent(normalized.content, {
    sensitive: normalized.sensitive,
    policy,
    env,
  });
  const data = {
    companyId: normalizedCompanyId,
    customerId: normalized.customerId || null,
    meetingId: normalized.meetingId || null,
    kind: normalized.kind,
    title: normalized.title,
    memoryLevel: normalized.memoryLevel,
    ownerId: normalized.ownerId || null,
    teamId: normalized.teamId || '',
    sensitive: normalized.sensitive,
    source: normalized.source,
    content: protectedContent.content,
    encrypted: protectedContent.encrypted,
    encryptionVersion: protectedContent.encryptionVersion,
    status: normalized.status,
    confidence: normalized.confidence,
    importance: normalized.importance,
    tags: normalized.tags,
    sourceSegmentIds: normalized.sourceSegmentIds,
    contentHash: normalized.contentHash,
    embeddingModel: normalized.embeddingModel,
    validFrom: normalized.validFrom || normalizeNow(),
    retentionExpiresAt: input.retentionExpiresAt ? new Date(input.retentionExpiresAt) : null,
  };
  const created = await createWithSession(M.MeetingMemory, data, session);
  return { memory: serializeMemory(created, { env }), deduplicated: false };
}

async function listMemories({
  companyId,
  userId = null,
  teamId = '',
  teamIds = [],
  isManager = false,
  levels = [],
  customerId = null,
  kind = '',
  status = 'active',
  limit = 100,
  models = {},
  includeEmbeddings = false,
  decrypt = true,
} = {}) {
  const M = resolveModels(models);
  const filter = buildMemoryAccessFilter({
    companyId,
    userId,
    teamId,
    teamIds,
    isManager,
    levels,
    customerId,
  });
  if (status && status !== 'all') filter.status = String(status).trim().toLowerCase();
  if (kind) filter.kind = String(kind).trim().toLowerCase();
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 300);
  const raw = await findLean(M.MeetingMemory, filter, {
    sort: { createdAt: -1 },
    limit: safeLimit,
    select: includeEmbeddings ? '+embedding' : null,
  });
  return asArray(raw).map((entry) => serializeMemory(entry, { decrypt }));
}

async function getMemory({ companyId, memoryId, models = {} }) {
  const M = resolveModels(models);
  requireObjectId(companyId, 'L’entreprise');
  requireObjectId(memoryId, 'La mémoire');
  return findOneLean(M.MeetingMemory, { _id: String(memoryId), companyId: String(companyId) }, { select: '+embedding' });
}

async function updateMemory({
  companyId,
  memoryId,
  userId = null,
  actor = null,
  patch = {},
  models = {},
  policy = null,
  env = process.env,
  session = null,
  teamId = '',
  teamIds = [],
  isManager = false,
} = {}) {
  const M = resolveModels(models);
  requireObjectId(companyId, 'L’entreprise');
  requireObjectId(memoryId, 'La mémoire');
  const existing = await findOneLean(M.MeetingMemory, { _id: String(memoryId), companyId: String(companyId) }, { select: '+embedding' });
  if (!existing) {
    const error = new Error('Mémoire introuvable.');
    error.status = 404;
    error.code = 'MEMORY_NOT_FOUND';
    throw error;
  }
  if (!canAccessMemory(existing, { companyId, userId, teamId, teamIds, isManager })) {
    const error = new Error('Accès refusé à cette mémoire.');
    error.status = 403;
    error.code = 'MEMORY_ACCESS_DENIED';
    throw error;
  }
  const allowed = ['title', 'content', 'kind', 'status', 'tags', 'importance', 'confidence', 'memoryLevel', 'teamId', 'customerId', 'sensitive', 'validFrom'];
  const rawPatch = {};
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) rawPatch[key] = patch[key];
  }
  if (rawPatch.memoryLevel !== undefined) rawPatch.memoryLevel = normalizeMemoryLevel(rawPatch.memoryLevel);
  if (rawPatch.memoryLevel === 'personal' && !rawPatch.ownerId) {
    if (!existing.ownerId && !userId) throw invalidInput('Un propriétaire est requis pour une mémoire personnelle.');
  }
  const update = { ...rawPatch };
  if (Object.prototype.hasOwnProperty.call(rawPatch, 'content')) {
    const base = meetingMemoryService.normalizeMeetingMemoryInput({
      companyId,
      content: rawPatch.content,
      kind: rawPatch.kind || existing.kind || 'summary',
    });
    update.content = base.content;
    update.contentHash = base.contentHash;
    const sensitive = rawPatch.sensitive === true || existing.sensitive === true || existing.encrypted === true;
    const protectedContent = protectContent(base.content, { sensitive, policy, env });
    update.content = protectedContent.content;
    update.encrypted = protectedContent.encrypted;
    update.encryptionVersion = protectedContent.encryptionVersion;
    if (existing.embedding) update.embedding = undefined;
  }
  if (Object.prototype.hasOwnProperty.call(rawPatch, 'sensitive') && rawPatch.sensitive === true && !update.content) {
    const protectedContent = protectContent(serializeMemory(existing).content, { sensitive: true, policy, env });
    update.content = protectedContent.content;
    update.encrypted = true;
    update.encryptionVersion = protectedContent.encryptionVersion;
  }
  update.updatedBy = userId || null;
  const options = { new: true };
  if (session) options.session = session;
  const saved = typeof M.MeetingMemory.findOneAndUpdate === 'function'
    ? await M.MeetingMemory.findOneAndUpdate({ _id: String(memoryId), companyId: String(companyId) }, { $set: update }, options)
    : null;
  return { memory: serializeMemory(saved || { ...existing, ...update }, { env }), updatedFields: Object.keys(update).filter((key) => key !== 'updatedBy') };
}

async function archiveMemory({
  companyId,
  memoryId,
  userId = null,
  models = {},
  session = null,
  teamId = '',
  teamIds = [],
  isManager = false,
} = {}) {
  const M = resolveModels(models);
  requireObjectId(companyId, 'L’entreprise');
  requireObjectId(memoryId, 'La mémoire');
  const existing = await findOneLean(M.MeetingMemory, { _id: String(memoryId), companyId: String(companyId) });
  if (!existing) {
    const error = new Error('Mémoire introuvable.');
    error.status = 404;
    error.code = 'MEMORY_NOT_FOUND';
    throw error;
  }
  if (!canAccessMemory(existing, { companyId, userId, teamId, teamIds, isManager })) {
    const error = new Error('Accès refusé à cette mémoire.');
    error.status = 403;
    error.code = 'MEMORY_ACCESS_DENIED';
    throw error;
  }
  const options = { new: true };
  if (session) options.session = session;
  const updated = await M.MeetingMemory.findOneAndUpdate(
    { _id: String(memoryId), companyId: String(companyId) },
    { $set: { status: 'archived' } },
    options
  );
  return serializeMemory(updated || { ...existing, status: 'archived' });
}

async function searchMemories({
  companyId,
  userId = null,
  query = '',
  teamId = '',
  teamIds = [],
  isManager = false,
  levels = [],
  customerId = null,
  kind = '',
  limit = 10,
  models = {},
  policy = null,
  allowSemantic = true,
  queryEmbedding = null,
  includeEmbeddings = true,
} = {}) {
  const entries = await listMemories({
    companyId,
    userId,
    teamId,
    teamIds,
    isManager,
    levels,
    customerId,
    kind,
    limit: 250,
    models,
    includeEmbeddings,
    decrypt: true,
  });
  const embeddingResult = Array.isArray(queryEmbedding)
    ? { embedding: queryEmbedding, fallbackReason: '' }
    : await resolveQueryEmbedding(query, entries, { allowSemantic, policy });
  const ranked = rankMemoriesByQuery(entries, query, { queryEmbedding: embeddingResult.embedding });
  return {
    results: ranked.slice(0, Math.min(Math.max(Number(limit) || 10, 1), 50)),
    searchMode: Array.isArray(embeddingResult.embedding) && embeddingResult.embedding.length ? 'semantic' : 'keyword',
    fallbackReason: embeddingResult.fallbackReason || '',
    totalCandidates: entries.length,
  };
}

async function summarizeLevels({
  companyId,
  userId = null,
  teamId = '',
  teamIds = [],
  isManager = false,
  models = {},
} = {}) {
  const entries = await listMemories({ companyId, userId, teamId, teamIds, isManager, limit: 300, models });
  const counts = Object.fromEntries(MEMORY_LEVELS.map((level) => [level, 0]));
  const sensitive = { encrypted: 0, total: 0 };
  for (const entry of entries) {
    const level = entry.memoryLevel || 'company';
    if (counts[level] !== undefined) counts[level] += 1;
    if (entry.sensitive || entry.encrypted) {
      sensitive.total += 1;
      if (entry.encrypted) sensitive.encrypted += 1;
    }
  }
  return {
    levels: MEMORY_LEVELS,
    counts,
    total: entries.length,
    sensitive,
    encryptionNotice: 'Les mémoires sensibles sont chiffrées au repos lorsque la clé de chiffrement est configurée ; les mémoires personnelles ne sont visibles que par leur propriétaire.',
    teamIds: normalizeTeamIds(teamId, teamIds),
  };
}

module.exports = {
  MEMORY_LEVELS,
  archiveMemory,
  createMemory,
  getMemory,
  listMemories,
  listAccessibleMemories: listMemories,
  normalizeMemoryInput,
  normalizeMemoryLevel,
  protectContent,
  searchMemories,
  summarizeLevels,
  updateMemory,
};
