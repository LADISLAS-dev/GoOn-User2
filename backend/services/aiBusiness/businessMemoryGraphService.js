const encryptionService = require('../encryptionService');
const { NODE_TYPES, MEMORY_TIERS } = require('../../models/BusinessMemoryNode');
const { RELATION_TYPES } = require('../../models/BusinessMemoryRelation');
const {
  asArray, clamp, clone, createRecord, invalidInput, isNodeAllowed, isValidObjectId, normalizeNow,
  requireObjectId, resolveModels, safeFindLean, safeFindOneLean, toPlain, truncate, updateRecord,
} = require('./phase5Core');

const SENSITIVE_PROFILES = new Set(['medical', 'legal', 'financial', 'hr', 'government']);

function shouldEncrypt({ sensitive, policy, privacyProfileKey }) {
  if (sensitive === true) return true;
  if (policy?.requireEncryption === true || policy?.encryption?.required === true) return true;
  if (policy?.profileKey && SENSITIVE_PROFILES.has(String(policy.profileKey))) return true;
  if (privacyProfileKey && SENSITIVE_PROFILES.has(String(privacyProfileKey))) return true;
  return false;
}

function normalizeNodeType(value) {
  const type = String(value || '').trim().toLowerCase();
  if (!NODE_TYPES.includes(type)) throw invalidInput(`Type de nœud mémoire invalide. Valeurs acceptées : ${NODE_TYPES.join(', ')}.`, 'INVALID_MEMORY_NODE_TYPE');
  return type;
}

function normalizeTier(value) {
  const tier = String(value || 'long_term').trim().toLowerCase();
  if (!MEMORY_TIERS.includes(tier)) throw invalidInput(`Niveau de mémoire invalide. Valeurs acceptées : ${MEMORY_TIERS.join(', ')}.`, 'INVALID_MEMORY_TIER');
  return tier;
}

function normalizeRelationType(value) {
  const type = String(value || '').trim().toLowerCase();
  if (!RELATION_TYPES.includes(type)) throw invalidInput(`Type de relation mémoire invalide. Valeurs acceptées : ${RELATION_TYPES.join(', ')}.`, 'INVALID_MEMORY_RELATION_TYPE');
  return type;
}

function decryptContent(node) {
  const plain = toPlain(node) || {};
  if (!plain.contentEncrypted) return plain.content || '';
  if (plain.contentDecrypted === true) return plain.content || '';
  try {
    return encryptionService.decrypt(plain.content);
  } catch (_) {
    return '[Contenu chiffré indisponible]';
  }
}

function serializeNode(node, { includeContent = false } = {}) {
  const plain = toPlain(node);
  if (!plain) return null;
  const result = {
    ...plain,
    _id: plain._id ? String(plain._id) : null,
    companyId: plain.companyId ? String(plain.companyId) : null,
    userId: plain.userId ? String(plain.userId) : null,
    customerId: plain.customerId ? String(plain.customerId) : null,
    meetingId: plain.meetingId ? String(plain.meetingId) : null,
    actionId: plain.actionId ? String(plain.actionId) : null,
    contentEncrypted: plain.contentEncrypted === true,
    hasContent: Boolean(plain.content),
  };
  if (includeContent) {
    result.content = decryptContent(plain);
    result.contentDecrypted = plain.contentEncrypted === true && result.content !== '[Contenu chiffré indisponible]';
  } else delete result.content;
  return result;
}

function serializeRelation(relation) {
  const plain = toPlain(relation);
  if (!plain) return null;
  return {
    ...plain,
    _id: plain._id ? String(plain._id) : null,
    companyId: plain.companyId ? String(plain.companyId) : null,
    fromNodeId: plain.fromNodeId ? String(plain.fromNodeId) : null,
    toNodeId: plain.toNodeId ? String(plain.toNodeId) : null,
  };
}

function serializePolicy(policy) {
  const plain = toPlain(policy);
  if (!plain) return null;
  return {
    ...plain,
    _id: plain._id ? String(plain._id) : null,
    companyId: plain.companyId ? String(plain.companyId) : null,
    userId: plain.userId ? String(plain.userId) : null,
    customerId: plain.customerId ? String(plain.customerId) : null,
    meetingId: plain.meetingId ? String(plain.meetingId) : null,
  };
}

async function createMemoryNode({
  companyId, userId = null, nodeType, memoryTier = 'long_term', memoryLevel = 'company',
  title = '', summary = '', content = '', sensitive = false, policy = null, privacyProfileKey = '',
  sourceType = 'manual', sourceId = '', customerId = null, meetingId = null, taskId = null,
  documentId = null, actionId = null, outcomeId = '', importance = 0.6, confidence = 0.75,
  tags = [], validFrom = null, expiresAt = null, metadata = {}, models = {}, now = new Date(), session = null,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedNodeType = normalizeNodeType(nodeType);
  const normalizedTier = normalizeTier(memoryTier);
  const normalizedTitle = truncate(title || summary || 'Souvenir d’entreprise', 200);
  if (!normalizedTitle) throw invalidInput('Le titre du nœud mémoire est obligatoire.', 'MEMORY_NODE_TITLE_REQUIRED');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const encrypt = shouldEncrypt({ sensitive, policy, privacyProfileKey });
  let storedContent = truncate(content, 60000);
  let encryptionKeyId = '';
  if (encrypt && storedContent) {
    storedContent = encryptionService.encrypt(storedContent);
    try { encryptionKeyId = encryptionService.getEncryptionStatus().keyId || ''; } catch (_) { encryptionKeyId = ''; }
  }
  const data = {
    companyId: normalizedCompanyId,
    userId: userId && isValidObjectId(userId) ? String(userId) : null,
    nodeType: normalizedNodeType,
    memoryTier: normalizedTier,
    memoryLevel: truncate(memoryLevel || 'company', 30),
    title: normalizedTitle,
    summary: truncate(summary, 2000),
    content: storedContent,
    contentEncrypted: encrypt && Boolean(storedContent),
    sensitive: encrypt,
    sourceType: truncate(sourceType || 'manual', 60),
    sourceId: truncate(sourceId, 120),
    customerId: customerId && isValidObjectId(customerId) ? String(customerId) : null,
    meetingId: meetingId && isValidObjectId(meetingId) ? String(meetingId) : null,
    taskId: taskId && isValidObjectId(taskId) ? String(taskId) : null,
    documentId: documentId && isValidObjectId(documentId) ? String(documentId) : null,
    actionId: actionId && isValidObjectId(actionId) ? String(actionId) : null,
    outcomeId: truncate(outcomeId, 120),
    importance: clamp(importance, 0, 1, 0.6),
    confidence: clamp(confidence, 0, 1, 0.75),
    tags: asArray(tags).map((tag) => truncate(tag, 40)).filter(Boolean).slice(0, 30),
    status: 'active',
    encryptionKeyId,
    validFrom: validFrom ? normalizeNow(validFrom) : at,
    expiresAt: expiresAt ? normalizeNow(expiresAt) : null,
    metadata: metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? clone(metadata) : {},
    createdBy: userId && isValidObjectId(userId) ? String(userId) : null,
    updatedBy: userId && isValidObjectId(userId) ? String(userId) : null,
  };
  const created = await createRecord(M.BusinessMemoryNode, data, session);
  return serializeNode(created || { ...data, _id: null }, { includeContent: false });
}

async function getMemoryNode({ companyId, nodeId, includeContent = true, models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedNodeId = requireObjectId(nodeId, 'Le nœud mémoire');
  const M = resolveModels(models);
  const node = await safeFindOneLean(M.BusinessMemoryNode, { _id: normalizedNodeId, companyId: normalizedCompanyId });
  if (!node || String(node.companyId) !== normalizedCompanyId) {
    const error = new Error('Nœud mémoire introuvable.');
    error.status = 404;
    error.code = 'MEMORY_NODE_NOT_FOUND';
    throw error;
  }
  return serializeNode(node, { includeContent });
}

async function findNodeBySource({ companyId, nodeType = null, sourceType = '', sourceId = '', models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const filter = { companyId: normalizedCompanyId };
  if (nodeType) filter.nodeType = normalizeNodeType(nodeType);
  if (sourceType) filter.sourceType = truncate(sourceType, 60);
  if (sourceId) filter.sourceId = truncate(sourceId, 120);
  const node = await safeFindOneLean(M.BusinessMemoryNode, filter);
  if (!node || String(node.companyId) !== normalizedCompanyId) return null;
  return node;
}

async function createMemoryRelation({
  companyId, userId = null, fromNodeId, toNodeId, relationType, weight = 0.7, confidence = 0.75,
  evidence = '', metadata = {}, models = {}, now = new Date(), session = null,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedFrom = requireObjectId(fromNodeId, 'Le nœud source');
  const normalizedTo = requireObjectId(toNodeId, 'Le nœud cible');
  if (normalizedFrom === normalizedTo) throw invalidInput('Un nœud ne peut pas être relié à lui-même.', 'MEMORY_SELF_RELATION');
  const normalizedType = normalizeRelationType(relationType);
  const M = resolveModels(models);
  const [fromNode, toNode] = await Promise.all([
    safeFindOneLean(M.BusinessMemoryNode, { _id: normalizedFrom, companyId: normalizedCompanyId }),
    safeFindOneLean(M.BusinessMemoryNode, { _id: normalizedTo, companyId: normalizedCompanyId }),
  ]);
  if (!fromNode || !toNode || String(fromNode.companyId) !== normalizedCompanyId || String(toNode.companyId) !== normalizedCompanyId) {
    const error = new Error('Nœud mémoire introuvable pour cette entreprise.');
    error.status = 404;
    error.code = 'MEMORY_NODE_NOT_FOUND';
    throw error;
  }
  const existing = await safeFindOneLean(M.BusinessMemoryRelation, {
    companyId: normalizedCompanyId, fromNodeId: normalizedFrom, toNodeId: normalizedTo, relationType: normalizedType,
  });
  if (existing && String(existing.companyId) === normalizedCompanyId) return { ...serializeRelation(existing), reused: true };
  const at = normalizeNow(now);
  const data = {
    companyId: normalizedCompanyId,
    fromNodeId: normalizedFrom,
    toNodeId: normalizedTo,
    relationType: normalizedType,
    weight: clamp(weight, 0, 1, 0.7),
    confidence: clamp(confidence, 0, 1, 0.75),
    evidence: truncate(evidence, 1200),
    metadata: metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? clone(metadata) : {},
    createdBy: userId && isValidObjectId(userId) ? String(userId) : null,
    createdAt: at,
    updatedAt: at,
  };
  try {
    const created = await createRecord(M.BusinessMemoryRelation, data, session);
    return { ...serializeRelation(created || { ...data, _id: null }), reused: false };
  } catch (error) {
    if (error?.code === 11000) {
      const duplicate = await safeFindOneLean(M.BusinessMemoryRelation, {
        companyId: normalizedCompanyId, fromNodeId: normalizedFrom, toNodeId: normalizedTo, relationType: normalizedType,
      });
      if (duplicate) return { ...serializeRelation(duplicate), reused: true };
    }
    throw error;
  }
}

async function getMemoryGraph({
  companyId, userId = null, roleKey = '', isOwner = false, nodeTypes = [], memoryTiers = [],
  customerId = null, meetingId = null, status = 'active', includeContent = false, limit = 200,
  models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const policies = await listAccessPolicies({ companyId: normalizedCompanyId, models: M });
  const accessContext = { roleKey, userId: userId ? String(userId) : '', isOwner: Boolean(isOwner) };
  const filter = { companyId: normalizedCompanyId };
  if (status && ['active', 'archived'].includes(String(status))) filter.status = String(status);
  if (customerId && isValidObjectId(customerId)) filter.customerId = String(customerId);
  if (meetingId && isValidObjectId(meetingId)) filter.meetingId = String(meetingId);
  if (asArray(nodeTypes).length) filter.nodeType = { $in: asArray(nodeTypes).map(normalizeNodeType) };
  if (asArray(memoryTiers).length) filter.memoryTier = { $in: asArray(memoryTiers).map(normalizeTier) };
  const rawNodes = await safeFindLean(M.BusinessMemoryNode, filter, {
    sort: { importance: -1, updatedAt: -1 },
    limit: Math.min(Math.max(Number(limit) || 200, 1), 500),
  });
  const nodes = rawNodes.filter((node) => {
    if (String(node.companyId) !== normalizedCompanyId) return false;
    if (status && node.status !== status) return false;
    if (node.expiresAt && new Date(node.expiresAt).getTime() < at.getTime()) return false;
    if (userId && node.userId && String(node.userId) !== String(userId) && node.memoryLevel === 'personal') return false;
    if (customerId && String(node.customerId || '') !== String(customerId)) return false;
    if (meetingId && String(node.meetingId || '') !== String(meetingId)) return false;
    if (asArray(nodeTypes).length && !asArray(nodeTypes).includes(node.nodeType)) return false;
    if (asArray(memoryTiers).length && !asArray(memoryTiers).includes(node.memoryTier)) return false;
    return isNodeAllowed(node, policies, accessContext);
  }).slice(0, Math.min(Math.max(Number(limit) || 200, 1), 500));
  const nodeIds = new Set(nodes.map((node) => String(node._id)));
  const rawRelations = await safeFindLean(M.BusinessMemoryRelation, { companyId: normalizedCompanyId }, { limit: 1000 });
  const relations = rawRelations.filter((relation) => String(relation.companyId) === normalizedCompanyId
    && nodeIds.has(String(relation.fromNodeId)) && nodeIds.has(String(relation.toNodeId)));
  const byType = {};
  const byTier = {};
  for (const node of nodes) {
    byType[node.nodeType] = (byType[node.nodeType] || 0) + 1;
    byTier[node.memoryTier] = (byTier[node.memoryTier] || 0) + 1;
  }
  return {
    companyId: normalizedCompanyId,
    nodes: nodes.map((node) => serializeNode(node, { includeContent })),
    relations: relations.map(serializeRelation),
    edges: relations.map(serializeRelation),
    stats: { nodeCount: nodes.length, relationCount: relations.length, byType, byTier },
    count: nodes.length,
    generatedAt: at.toISOString(),
  };
}

async function archiveMemoryNode({ companyId, userId = null, nodeId, reason = '', models = {}, now = new Date() } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedNodeId = requireObjectId(nodeId, 'Le nœud mémoire');
  const M = resolveModels(models);
  const node = await safeFindOneLean(M.BusinessMemoryNode, { _id: normalizedNodeId, companyId: normalizedCompanyId });
  if (!node || String(node.companyId) !== normalizedCompanyId) {
    const error = new Error('Nœud mémoire introuvable.');
    error.status = 404;
    error.code = 'MEMORY_NODE_NOT_FOUND';
    throw error;
  }
  const updated = await updateRecord(M.BusinessMemoryNode, node, {
    set: {
      status: 'archived',
      updatedBy: userId && isValidObjectId(userId) ? String(userId) : null,
      metadata: { ...(node.metadata || {}), archivedReason: truncate(reason, 300), archivedAt: normalizeNow(now).toISOString() },
    },
  });
  return serializeNode(updated || { ...node, status: 'archived' }, { includeContent: false });
}

async function createAccessPolicy({
  companyId, userId = null, name = 'Politique mémoire', scope = 'company', roleKey = '',
  targetUserId = null, customerId = null, meetingId = null, memoryTiers = [], nodeTypes = [],
  allowedRoles = [], canRead = true, canWrite = false, canShare = false, canExport = false,
  retentionDays = 0, privacyProfileKey = 'standard', models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedScope = ['company', 'role', 'user', 'client', 'meeting'].includes(String(scope)) ? String(scope) : 'company';
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const data = {
    companyId: normalizedCompanyId,
    name: truncate(name || 'Politique mémoire', 120),
    scope: normalizedScope,
    roleKey: truncate(roleKey, 40),
    userId: targetUserId && isValidObjectId(targetUserId) ? String(targetUserId) : null,
    customerId: customerId && isValidObjectId(customerId) ? String(customerId) : null,
    meetingId: meetingId && isValidObjectId(meetingId) ? String(meetingId) : null,
    memoryTiers: asArray(memoryTiers).map(normalizeTier),
    nodeTypes: asArray(nodeTypes).filter((type) => NODE_TYPES.includes(type)),
    allowedRoles: asArray(allowedRoles).map((role) => truncate(role, 40)).filter(Boolean),
    canRead: canRead !== false,
    canWrite: canWrite === true,
    canShare: canShare === true,
    canExport: canExport === true,
    retentionDays: Math.max(0, Math.min(3650, Number(retentionDays) || 0)),
    privacyProfileKey: truncate(privacyProfileKey || 'standard', 30),
    isActive: true,
    createdBy: userId && isValidObjectId(userId) ? String(userId) : null,
    updatedBy: userId && isValidObjectId(userId) ? String(userId) : null,
    createdAt: at,
    updatedAt: at,
  };
  const created = await createRecord(M.MemoryAccessPolicy, data);
  return serializePolicy(created || { ...data, _id: null });
}

async function listAccessPolicies({ companyId, models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const rows = await safeFindLean(M.MemoryAccessPolicy, { companyId: normalizedCompanyId, isActive: true }, { limit: 200 });
  return rows
    .filter((policy) => String(policy.companyId) === normalizedCompanyId && policy.isActive !== false)
    .map(serializePolicy);
}

module.exports = {
  MEMORY_TIERS,
  NODE_TYPES,
  RELATION_TYPES,
  archiveMemoryNode,
  createAccessPolicy,
  createMemoryNode,
  createMemoryRelation,
  decryptContent,
  findNodeBySource,
  getMemoryGraph,
  getMemoryNode,
  listAccessPolicies,
  normalizeNodeType,
  normalizeRelationType,
  normalizeTier,
  serializeNode,
  serializePolicy,
  serializeRelation,
  shouldEncrypt,
};
