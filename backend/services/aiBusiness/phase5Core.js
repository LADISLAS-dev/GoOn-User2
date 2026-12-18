const crypto = require('crypto');
const BusinessMemoryNode = require('../../models/BusinessMemoryNode');
const BusinessMemoryRelation = require('../../models/BusinessMemoryRelation');
const MemoryEmbedding = require('../../models/MemoryEmbedding');
const MemoryAccessPolicy = require('../../models/MemoryAccessPolicy');
const KnowledgeDocument = require('../../models/KnowledgeDocument');
const KnowledgeChunk = require('../../models/KnowledgeChunk');
const KnowledgeEmbedding = require('../../models/KnowledgeEmbedding');
const AIQualityScore = require('../../models/AIQualityScore');
const AIFeedback = require('../../models/AIFeedback');
const AIUsageAnalytics = require('../../models/AIUsageAnalytics');
const BusinessInsight = require('../../models/BusinessInsight');
const AIAgentAction = require('../../models/AIAgentAction');
const AIWorkflow = require('../../models/AIWorkflow');
const AIWorkflowRun = require('../../models/AIWorkflowRun');
const AIActionSetting = require('../../models/AIActionSetting');
const Customer = require('../../models/Customer');
const Invoice = require('../../models/Invoice');
const BusinessTask = require('../../models/BusinessTask');
const BusinessDocument = require('../../models/BusinessDocument');
const MeetingSession = require('../../models/MeetingSession');
const MeetingIntelligence = require('../../models/MeetingIntelligence');
const MeetingMemory = require('../../models/MeetingMemory');
const Appointment = require('../../models/Appointment');
const Notification = require('../../models/Notification');
const User = require('../../models/User');
const Employee = require('../../models/Employee');
const Company = require('../../models/company');

const DEFAULT_MODELS = Object.freeze({
  BusinessMemoryNode,
  BusinessMemoryRelation,
  MemoryEmbedding,
  MemoryAccessPolicy,
  KnowledgeDocument,
  KnowledgeChunk,
  KnowledgeEmbedding,
  AIQualityScore,
  AIFeedback,
  AIUsageAnalytics,
  BusinessInsight,
  AIAgentAction,
  AIWorkflow,
  AIWorkflowRun,
  AIActionSetting,
  Customer,
  Invoice,
  BusinessTask,
  BusinessDocument,
  MeetingSession,
  MeetingIntelligence,
  MeetingMemory,
  Appointment,
  Notification,
  User,
  Employee,
  Company,
});

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const STOPWORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'et', 'ou', 'a', 'au', 'aux', 'en', 'sur', 'pour', 'par', 'dans',
  'ce', 'cette', 'ces', 'est', 'sont', 'avec', 'sans', 'qui', 'que', 'quoi', 'quel', 'quels', 'quelle', 'quelles',
  'mon', 'ma', 'mes', 'notre', 'nos', 'votre', 'vos', 'son', 'sa', 'ses', 'the', 'and', 'or', 'of', 'to', 'for', 'in',
  'on', 'is', 'are', 'with', 'what', 'which', 'this', 'that', 'week', 'semaine', 'cette',
]);

function phase5Error(message, status = 400, code = 'AI_BUSINESS_INPUT_INVALID', extra = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  Object.assign(error, extra);
  return error;
}

function invalidInput(message, code = 'AI_BUSINESS_INPUT_INVALID') {
  return phase5Error(message, 400, code);
}

function isValidObjectId(value) {
  return OBJECT_ID_PATTERN.test(String(value || '').trim());
}

function requireObjectId(value, label) {
  const text = String(value || '').trim();
  if (!isValidObjectId(text)) throw invalidInput(`${label} est invalide.`, 'INVALID_OBJECT_ID');
  return text;
}

function normalizeNow(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : new Date();
}

function parseDate(value, fallback = null) {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : fallback;
}

function toPlain(value) {
  if (!value) return value;
  return typeof value.toObject === 'function' ? value.toObject() : value;
}

function clone(value) {
  if (value === undefined || value === null) return value;
  try {
    return structuredClone(value);
  } catch (_) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (__) {
      return value;
    }
  }
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function truncate(value, max = 500) {
  return String(value || '').trim().slice(0, max);
}

function clamp(value, min = 0, max = 1, fallback = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * factor) / factor;
}

function normalizeNumber(value, fallback = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return number;
}

function resolveModels(models = null) {
  if (models && typeof models === 'object' && Object.keys(models).length) return { ...models };
  return { ...DEFAULT_MODELS };
}

async function findLean(Model, filter = {}, { sort = null, limit = null, skip = null } = {}) {
  if (!Model || typeof Model.find !== 'function') return [];
  let query = Model.find(filter);
  if (query && typeof query.sort === 'function' && sort) query = query.sort(sort);
  if (query && typeof query.skip === 'function' && skip) query = query.skip(skip);
  if (query && typeof query.limit === 'function' && limit) query = query.limit(limit);
  if (query && typeof query.lean === 'function') query = query.lean();
  const rows = await query;
  return Array.isArray(rows) ? rows.map(toPlain) : [];
}

async function safeFindLean(Model, filter = {}, options = {}) {
  try {
    return await findLean(Model, filter, options);
  } catch (_) {
    return [];
  }
}

async function findOneLean(Model, filter = {}, { select = null } = {}) {
  if (!Model || typeof Model.findOne !== 'function') return null;
  let query = Model.findOne(filter);
  if (query && typeof query.select === 'function' && select) query = query.select(select);
  if (query && typeof query.lean === 'function') query = query.lean();
  const row = await query;
  return row ? toPlain(row) : null;
}

async function safeFindOneLean(Model, filter = {}, options = {}) {
  try {
    return await findOneLean(Model, filter, options);
  } catch (_) {
    return null;
  }
}

async function createRecord(Model, data, session = null) {
  if (!Model || typeof Model.create !== 'function') {
    return { _id: null, ...data, createdAt: new Date(), updatedAt: new Date() };
  }
  if (session) {
    const created = await Model.create([data], { session });
    return Array.isArray(created) ? created[0] : created;
  }
  return Model.create(data);
}

async function updateRecord(Model, docOrFilter, { set = {}, inc = null, session = null, upsert = false, setOnInsert = null } = {}) {
  const source = typeof docOrFilter === 'object' && docOrFilter && docOrFilter._id
    ? toPlain(docOrFilter)
    : null;
  const filter = source
    ? { _id: source._id, companyId: source.companyId }
    : { ...(docOrFilter || {}) };
  if (Model && typeof Model.findOneAndUpdate === 'function') {
    const update = { $set: { ...set, updatedAt: new Date() } };
    if (inc && Object.keys(inc).length) update.$inc = inc;
    if (setOnInsert) update.$setOnInsert = { ...setOnInsert };
    const options = { new: true, upsert: upsert === true, setDefaultsOnInsert: upsert === true };
    if (session) options.session = session;
    const updated = await Model.findOneAndUpdate(filter, update, options);
    if (updated) return toPlain(updated);
  }
  if (source) {
    const next = { ...source, ...set, updatedAt: new Date() };
    if (inc) for (const [key, value] of Object.entries(inc)) next[key] = Number(next[key] || 0) + Number(value || 0);
    if (typeof docOrFilter.save === 'function' && typeof docOrFilter._isPlain !== 'boolean') {
      Object.assign(docOrFilter, next);
      await docOrFilter.save(session ? { session } : undefined);
      return toPlain(docOrFilter);
    }
    return next;
  }
  return { ...(upsert && setOnInsert ? setOnInsert : {}), ...set };
}

async function countRecords(Model, filter = {}) {
  if (Model && typeof Model.countDocuments === 'function') {
    try {
      return await Model.countDocuments(filter);
    } catch (_) {
      // fall through to find count
    }
  }
  const rows = await safeFindLean(Model, filter, { limit: 1000 });
  return rows.length;
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(value) {
  const normalized = normalizeText(value);
  if (!normalized) return [];
  const tokens = normalized.split(' ').map((token) => token.replace(/^['-]+|['-]+$/g, '')).filter((token) => token.length > 1 && !STOPWORDS.has(token));
  return [...new Set(tokens)];
}

function lexicalScore(query, text) {
  const queryTokens = tokenize(query);
  const textTokens = tokenize(text);
  if (!queryTokens.length || !textTokens.length) return { score: 0, matched: [] };
  const textSet = new Set(textTokens);
  const normalizedText = normalizeText(text);
  const matched = [];
  let score = 0;
  for (const token of queryTokens) {
    if (textSet.has(token)) {
      matched.push(token);
      score += 1;
      continue;
    }
    if (token.length >= 4 && textTokens.some((candidate) => candidate.startsWith(token) || token.startsWith(candidate))) {
      matched.push(token);
      score += 0.6;
      continue;
    }
    if (token.length >= 4 && normalizedText.includes(token)) {
      matched.push(token);
      score += 0.4;
    }
  }
  return { score: round(score / queryTokens.length, 4), matched };
}

function hashText(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function contentHash(value) {
  return hashText(normalizeText(value).slice(0, 200000));
}

function localEmbedding(text, dimensions = 64) {
  const size = Math.max(8, Math.min(512, Number(dimensions) || 64));
  const vector = new Array(size).fill(0);
  const tokens = tokenize(text);
  const source = tokens.length ? tokens : [normalizeText(text) || 'empty'];
  for (const token of source) {
    const digest = crypto.createHash('sha256').update(token).digest();
    for (let i = 0; i < 4; i += 1) {
      const index = digest[i] % size;
      const sign = digest[i + 4] % 2 === 0 ? 1 : -1;
      vector[index] += sign * (1 + (digest[i + 8] % 7) / 10);
    }
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return norm > 0 ? vector.map((value) => round(value / norm, 6)) : vector;
}

function cosineSimilarity(a = [], b = []) {
  const left = asArray(a);
  const right = asArray(b);
  const length = Math.min(left.length, right.length);
  if (!length) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let i = 0; i < length; i += 1) {
    const x = Number(left[i]) || 0;
    const y = Number(right[i]) || 0;
    dot += x * y;
    leftNorm += x * x;
    rightNorm += y * y;
  }
  if (!leftNorm || !rightNorm) return 0;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isPolicyApplicable(policy, node, { roleKey = '', userId = '', isOwner = false } = {}) {
  if (!policy || policy.isActive === false || !node) return false;
  const tiers = asArray(policy.memoryTiers);
  if (tiers.length && !tiers.includes(node.memoryTier)) return false;
  const types = asArray(policy.nodeTypes);
  if (types.length && !types.includes(node.nodeType)) return false;
  const normalizedRole = String(roleKey || '').toLowerCase();
  if (policy.scope === 'role') {
    if (!isOwner && policy.roleKey && String(policy.roleKey).toLowerCase() !== normalizedRole) return false;
  }
  if (policy.scope === 'user') {
    if (!isOwner && policy.userId && String(policy.userId) !== String(userId || '')) return false;
  }
  if (policy.scope === 'client' && policy.customerId && String(policy.customerId) !== String(node.customerId || '')) return false;
  if (policy.scope === 'meeting' && policy.meetingId && String(policy.meetingId) !== String(node.meetingId || '')) return false;
  return true;
}

function policyMatchesNode(policy, node, context = {}) {
  if (!isPolicyApplicable(policy, node, context)) return false;
  if (policy.canRead === false) return false;
  const normalizedRole = String(context.roleKey || '').toLowerCase();
  const allowedRoles = asArray(policy.allowedRoles).map((role) => String(role || '').toLowerCase()).filter(Boolean);
  if (allowedRoles.length && !context.isOwner && !allowedRoles.includes(normalizedRole)) return false;
  return true;
}

function isNodeAllowed(node, policies = [], context = {}) {
  const active = asArray(policies).filter((policy) => policy && policy.isActive !== false);
  if (!active.length) return true;
  const applicable = active.filter((policy) => isPolicyApplicable(policy, node, context));
  if (!applicable.length) return true;
  return applicable.every((policy) => {
    if (policy.canRead === false) return false;
    const allowedRoles = asArray(policy.allowedRoles).map((role) => String(role || '').toLowerCase()).filter(Boolean);
    const normalizedRole = String(context.roleKey || '').toLowerCase();
    if (allowedRoles.length && !context.isOwner && !allowedRoles.includes(normalizedRole)) return false;
    return true;
  });
}

module.exports = {
  DEFAULT_MODELS,
  asArray,
  clamp,
  clone,
  contentHash,
  cosineSimilarity,
  countRecords,
  createRecord,
  escapeRegex,
  findLean,
  findOneLean,
  hashText,
  invalidInput,
  isNodeAllowed,
  isPolicyApplicable,
  isValidObjectId,
  lexicalScore,
  localEmbedding,
  normalizeNow,
  normalizeNumber,
  normalizeText,
  parseDate,
  phase5Error,
  policyMatchesNode,
  requireObjectId,
  resolveModels,
  round,
  safeFindLean,
  safeFindOneLean,
  toPlain,
  tokenize,
  truncate,
  updateRecord,
};
