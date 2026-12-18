const mongoose = require('mongoose');
const MeetingSession = require('../../models/MeetingSession');
const MeetingIntelligence = require('../../models/MeetingIntelligence');
const MeetingMemory = require('../../models/MeetingMemory');
const BusinessTask = require('../../models/BusinessTask');
const Customer = require('../../models/Customer');
const BusinessDocument = require('../../models/BusinessDocument');
const Appointment = require('../../models/Appointment');
const Notification = require('../../models/Notification');
const MeetingCRMInteraction = require('../../models/MeetingCRMInteraction');
const PrivacyProfile = require('../../models/PrivacyProfile');
const DailyBrief = require('../../models/DailyBrief');
const AIAutomationRule = require('../../models/AIAutomationRule');
const AIAutomationRun = require('../../models/AIAutomationRun');
const AIExperiencePreference = require('../../models/AIExperiencePreference');
const encryptionService = require('../encryptionService');
const privacyEncryptionService = require('../privacy/privacyEncryptionService');
const privacyPolicyService = require('../privacy/privacyPolicyService');
const dataRedactionService = require('../privacy/dataRedactionService');
const { normalizePolicy } = require('../privacy/privacyProfiles');
const aiProviderService = require('../aiProviderService');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const MEMORY_LEVELS = Object.freeze(['personal', 'team', 'company', 'client']);
const AUTOMATION_TYPES = Object.freeze([
  'task_creation',
  'next_meeting_prep',
  'follow_up_reminder',
  'smart_reminder',
  'agenda_organization',
  'agenda_generation',
]);
const WIDGET_KEYS = Object.freeze([
  'daySummary',
  'nextMeetings',
  'urgentTasks',
  'promises',
  'pendingDecisions',
  'priorityCustomers',
  'opportunities',
  'risks',
  'reminders',
  'recentDocuments',
  'productivityScore',
]);

const DEFAULT_MODELS = Object.freeze({
  MeetingSession,
  MeetingIntelligence,
  MeetingMemory,
  BusinessTask,
  Customer,
  BusinessDocument,
  Appointment,
  Notification,
  MeetingCRMInteraction,
  PrivacyProfile,
  DailyBrief,
  AIAutomationRule,
  AIAutomationRun,
  AIExperiencePreference,
});

function invalidInput(message, status = 400, code = 'INVALID_AI_EXPERIENCE_INPUT') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function isValidObjectId(value) {
  return OBJECT_ID_PATTERN.test(String(value || '').trim());
}

function requireObjectId(value, label) {
  const text = String(value || '').trim();
  if (!isValidObjectId(text)) throw invalidInput(`${label} est invalide.`);
  return text;
}

function toPlain(value) {
  if (!value) return value;
  return typeof value.toObject === 'function' ? value.toObject() : value;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function clamp(value, min = 0, max = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
}

function normalizeSearchText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const STOP_WORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'et', 'ou', 'a', 'au', 'aux', 'en', 'dans', 'pour',
  'sur', 'avec', 'par', 'ce', 'cet', 'cette', 'ces', 'mon', 'ma', 'mes', 'nos', 'notre', 'vos', 'votre',
  'qui', 'que', 'quoi', 'quel', 'quelle', 'quels', 'quelles', 'est', 'sont', 'ete', 'avoir', 'fait', 'faire',
  'the', 'and', 'for', 'with', 'what', 'who', 'show', 'me', 'my', 'all', 'from', 'about',
]);

function tokenize(value) {
  return normalizeSearchText(value)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function textScore(query, ...parts) {
  const queryTokens = tokenize(query);
  if (!queryTokens.length) return 0;
  const haystack = normalizeSearchText(parts.filter(Boolean).join(' '));
  if (!haystack) return 0;
  let hits = 0;
  for (const token of queryTokens) {
    if (haystack.includes(token)) hits += 1;
  }
  const normalizedQuery = normalizeSearchText(query).trim();
  const exact = normalizedQuery.length >= 3 && haystack.includes(normalizedQuery) ? 0.25 : 0;
  return clamp(hits / queryTokens.length + exact, 0, 1);
}

function normalizeNow(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : new Date();
}

function parseTimezoneOffsetMinutes(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(840, Math.max(-840, Math.round(number)));
}

function dayKey(date = new Date(), timezoneOffsetMinutes = 0) {
  const at = normalizeNow(date);
  const offset = parseTimezoneOffsetMinutes(timezoneOffsetMinutes);
  return new Date(at.getTime() + offset * 60000).toISOString().slice(0, 10);
}

function dayBounds(dateOrKey = new Date(), timezoneOffsetMinutes = 0) {
  const offset = parseTimezoneOffsetMinutes(timezoneOffsetMinutes);
  const key = /^\d{4}-\d{2}-\d{2}$/.test(String(dateOrKey || ''))
    ? String(dateOrKey)
    : dayKey(dateOrKey, offset);
  const start = new Date(`${key}T00:00:00.000Z`).getTime() - offset * 60000;
  return { dateKey: key, start: new Date(start), end: new Date(start + 86400000 - 1) };
}

function resolveModels(models = null) {
  // Production callers pass nothing and use the real Mongoose models.
  // Tests/workers can inject only the models they need; missing injected models stay unavailable instead of buffering DB queries.
  if (models && typeof models === 'object' && Object.keys(models).length) return { ...models };
  return { ...DEFAULT_MODELS };
}

async function findLean(Model, filter, { sort = null, limit = null, select = null } = {}) {
  if (!Model || typeof Model.find !== 'function') return [];
  let query = Model.find(filter);
  if (query && typeof query.sort === 'function' && sort) query = query.sort(sort);
  if (query && typeof query.select === 'function' && select) query = query.select(select);
  if (query && typeof query.limit === 'function' && limit) query = query.limit(limit);
  if (query && typeof query.lean === 'function') query = query.lean();
  const result = await query;
  return Array.isArray(result) ? result : [];
}

async function safeFindLean(Model, filter, options, fallback = []) {
  try {
    return await findLean(Model, filter, options);
  } catch (_) {
    return fallback;
  }
}

async function findOneLean(Model, filter, { select = null } = {}) {
  if (!Model || typeof Model.findOne !== 'function') return null;
  let query = Model.findOne(filter);
  if (query && typeof query.select === 'function' && select) query = query.select(select);
  if (query && typeof query.lean === 'function') query = query.lean();
  const result = await query;
  return result || null;
}

async function safeFindOneLean(Model, filter, options, fallback = null) {
  try {
    return await findOneLean(Model, filter, options);
  } catch (_) {
    return fallback;
  }
}

function decryptContent(content, env = process.env) {
  if (typeof content !== 'string' || !content) return { content: content || '', decryptionFailed: false };
  if (!encryptionService.isEncrypted(content)) return { content, decryptionFailed: false };
  try {
    return { content: encryptionService.decrypt(content, { env }), decryptionFailed: false };
  } catch (_) {
    return { content: '', decryptionFailed: true };
  }
}

function serializeMemory(entry, { decrypt = true, env = process.env } = {}) {
  const plain = toPlain(entry) || {};
  if (!plain.encrypted || !decrypt) return { ...plain, memoryLevel: plain.memoryLevel || 'company' };
  const { content, decryptionFailed } = decryptContent(plain.content, env);
  return {
    ...plain,
    content,
    decryptionFailed,
    encrypted: true,
    memoryLevel: plain.memoryLevel || 'company',
  };
}

function normalizeTeamIds(teamId, teamIds) {
  const list = [];
  if (teamId) list.push(String(teamId).trim());
  if (Array.isArray(teamIds)) {
    for (const item of teamIds) {
      const value = String(item || '').trim();
      if (value) list.push(value);
    }
  }
  return [...new Set(list.filter(Boolean))].slice(0, 20);
}

// Builds the MongoDB access filter for enterprise memory levels.
// Personal memories are always restricted to their owner, even for managers.
function buildMemoryAccessFilter({
  companyId,
  userId,
  teamId = '',
  teamIds = [],
  isManager = false,
  levels = [],
  customerId = null,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedUserId = String(userId || '').trim();
  const requested = [...new Set(
    (Array.isArray(levels) ? levels : String(levels || '').split(','))
      .map((level) => String(level || '').trim().toLowerCase())
      .filter((level) => MEMORY_LEVELS.includes(level))
  )];
  const effectiveLevels = requested.length ? requested : [...MEMORY_LEVELS];
  const teams = normalizeTeamIds(teamId, teamIds);
  const clauses = [];

  for (const level of effectiveLevels) {
    if (level === 'personal') {
      if (normalizedUserId) clauses.push({ memoryLevel: 'personal', ownerId: normalizedUserId });
    } else if (level === 'team') {
      if (isManager) clauses.push({ memoryLevel: 'team' });
      else if (teams.length) clauses.push({ memoryLevel: 'team', teamId: { $in: teams } });
    } else if (level === 'company' || level === 'client') {
      clauses.push({ $or: [{ memoryLevel: { $in: ['company', 'client'] } }, { memoryLevel: { $exists: false } }] });
    }
  }

  if (!clauses.length) return { _id: null };
  const filter = { companyId: normalizedCompanyId, $and: [{ $or: clauses }] };
  if (isValidObjectId(customerId)) filter.customerId = String(customerId);
  return filter;
}

function canAccessMemory(entry, { companyId, userId, teamId = '', teamIds = [], isManager = false } = {}) {
  if (!entry) return false;
  if (String(entry.companyId) !== String(companyId)) return false;
  const level = entry.memoryLevel || 'company';
  if (level === 'personal') return String(entry.ownerId || '') === String(userId || '');
  if (level === 'team') {
    if (isManager) return true;
    const teams = normalizeTeamIds(teamId, teamIds);
    return Boolean(entry.teamId) && teams.includes(String(entry.teamId));
  }
  return true;
}

function cosineSimilarity(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || !left.length || left.length !== right.length) return 0;
  let dot = 0;
  let normLeft = 0;
  let normRight = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = Number(left[index]) || 0;
    const b = Number(right[index]) || 0;
    dot += a * b;
    normLeft += a * a;
    normRight += b * b;
  }
  if (!normLeft || !normRight) return 0;
  return dot / (Math.sqrt(normLeft) * Math.sqrt(normRight));
}

async function resolveQueryEmbedding(query, entries = [], { allowSemantic = true, policy = null } = {}) {
  if (allowSemantic === false) return { embedding: null, fallbackReason: 'semantic_disabled' };
  const withEmbedding = asArray(entries).some((entry) => Array.isArray(entry?.embedding) && entry.embedding.length);
  if (!withEmbedding) return { embedding: null, fallbackReason: 'no_embeddings' };
  const normalizedPolicy = policy ? normalizePolicy(policy) : null;
  if (normalizedPolicy && (normalizedPolicy.aiMode === 'local_only' || normalizedPolicy.externalAiAllowed === false)) {
    return { embedding: null, fallbackReason: 'privacy_policy_blocks_external_embeddings' };
  }
  try {
    const vectors = await aiProviderService.requestEmbeddings({
      input: [String(query || '').slice(0, 500)],
      inputType: 'query',
      timeoutMs: 6000,
    });
    const embedding = Array.isArray(vectors) ? vectors[0] : null;
    if (!Array.isArray(embedding) || !embedding.length) {
      return { embedding: null, fallbackReason: 'embedding_empty' };
    }
    return { embedding, fallbackReason: '' };
  } catch (error) {
    return { embedding: null, fallbackReason: String(error?.code || error?.message || 'embedding_unavailable').slice(0, 80) };
  }
}

function rankMemoriesByQuery(entries = [], query = '', { queryEmbedding = null } = {}) {
  const hydrated = asArray(entries).map((entry) => {
    const plain = toPlain(entry) || {};
    return plain;
  });
  const useSemantic = Array.isArray(queryEmbedding) && queryEmbedding.length > 0;
  const scored = hydrated.map((entry) => {
    const keywordScore = textScore(query, entry.title, entry.content, ...(entry.tags || []));
    const semanticScore = useSemantic && Array.isArray(entry.embedding) && entry.embedding.length
      ? clamp((cosineSimilarity(queryEmbedding, entry.embedding) + 1) / 2, 0, 1)
      : 0;
    const score = useSemantic && semanticScore > 0
      ? round((keywordScore * 0.4) + (semanticScore * 0.6), 4)
      : round(keywordScore, 4);
    return { ...entry, keywordScore: round(keywordScore, 4), semanticScore: round(semanticScore, 4), searchScore: score };
  }).filter((entry) => entry.searchScore > 0 || (entry.semanticScore > 0 && entry.searchScore > 0.5));
  return scored.sort((left, right) => right.searchScore - left.searchScore || Number(right.importance || 0) - Number(left.importance || 0));
}

function normalizeTask(task = {}) {
  const plain = toPlain(task) || {};
  return {
    id: String(plain._id || plain.id || ''),
    title: String(plain.title || '').slice(0, 160),
    description: String(plain.description || '').slice(0, 600),
    status: plain.status || 'todo',
    priority: plain.priority || 'normal',
    dueAt: plain.dueAt || null,
    assigneeId: plain.assigneeId || null,
    createdAt: plain.createdAt || null,
    overdue: Boolean(plain.dueAt && new Date(plain.dueAt).getTime() < Date.now() && !['done', 'cancelled'].includes(plain.status)),
  };
}

function normalizeMeeting(session = {}, intelligence = null) {
  const plain = toPlain(session) || {};
  const intel = intelligence ? toPlain(intelligence) || {} : null;
  return {
    id: String(plain._id || plain.id || ''),
    title: plain.title || intel?.understanding?.mainTopic || 'Réunion',
    status: plain.status || 'scheduled',
    kind: plain.kind || 'other',
    customerId: plain.customerId || intel?.customerId || null,
    appointmentId: plain.appointmentId || null,
    scheduledAt: plain.scheduledAt || null,
    startedAt: plain.startedAt || null,
    endedAt: plain.endedAt || null,
    durationSec: Number(plain.durationSec || 0),
    objectives: plain.objectives || '',
    intelligenceStatus: intel?.status || null,
    summary: intel?.summaries?.executive || intel?.summaries?.quick || '',
    meetingScore: intel?.insights?.meetingScore ?? null,
  };
}

function indexBy(items = [], key = '_id') {
  const map = new Map();
  for (const item of asArray(items)) {
    const plain = toPlain(item) || {};
    if (plain[key]) map.set(String(plain[key]), plain);
  }
  return map;
}

function buildOpenActions(intelligenceList = [], sessions = []) {
  const sessionMap = indexBy(sessions);
  const actions = [];
  for (const intel of asArray(intelligenceList)) {
    const plain = toPlain(intel) || {};
    const meeting = sessionMap.get(String(plain.meetingId || '')) || {};
    for (const action of asArray(plain.actions)) {
      if (['done', 'cancelled'].includes(String(action.status || '').toLowerCase())) continue;
      actions.push({
        id: String(action.actionId || `${plain._id}:${action.task}`),
        meetingId: String(plain.meetingId || ''),
        meetingTitle: meeting.title || 'Réunion',
        customerId: String(plain.customerId || meeting.customerId || ''),
        title: action.task || '',
        task: action.task || '',
        owner: action.owner || '',
        deadline: action.deadline || '',
        dueAt: action.dueAt || null,
        priority: action.priority || 'normal',
        status: action.status || 'todo',
        confidence: action.confidence ?? null,
        evidence: action.evidence || '',
      });
    }
  }
  return actions;
}

function buildDecisions(intelligenceList = [], sessions = []) {
  const sessionMap = indexBy(sessions);
  const decisions = [];
  for (const intel of asArray(intelligenceList)) {
    const plain = toPlain(intel) || {};
    const meeting = sessionMap.get(String(plain.meetingId || '')) || {};
    for (const decision of asArray(plain.decisions)) {
      decisions.push({
        id: String(decision.decisionId || `${plain._id}:${decision.decision}`),
        meetingId: String(plain.meetingId || ''),
        meetingTitle: meeting.title || 'Réunion',
        customerId: String(plain.customerId || meeting.customerId || ''),
        decision: decision.decision || '',
        date: decision.date || plain.generatedAt || plain.createdAt || null,
        participants: asArray(decision.participants),
        confidence: decision.confidence ?? null,
        status: 'to_confirm',
      });
    }
  }
  return decisions.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
}

function buildRisks(intelligenceList = [], sessions = []) {
  const sessionMap = indexBy(sessions);
  const weights = { critical: 4, high: 3, medium: 2, low: 1 };
  const risks = [];
  for (const intel of asArray(intelligenceList)) {
    const plain = toPlain(intel) || {};
    const meeting = sessionMap.get(String(plain.meetingId || '')) || {};
    for (const risk of asArray(plain.risks)) {
      risks.push({
        id: String(risk.riskId || `${plain._id}:${risk.description}`),
        meetingId: String(plain.meetingId || ''),
        meetingTitle: meeting.title || 'Réunion',
        customerId: String(plain.customerId || meeting.customerId || ''),
        category: risk.category || 'autre',
        description: risk.description || '',
        severity: risk.severity || 'medium',
        impact: risk.impact || '',
        confidence: risk.confidence ?? null,
      });
    }
  }
  return risks.sort((a, b) => (weights[b.severity] || 0) - (weights[a.severity] || 0));
}

function buildOpportunities(intelligenceList = [], sessions = []) {
  const sessionMap = indexBy(sessions);
  const opportunities = [];
  for (const intel of asArray(intelligenceList)) {
    const plain = toPlain(intel) || {};
    const meeting = sessionMap.get(String(plain.meetingId || '')) || {};
    for (const opportunity of asArray(plain.opportunities)) {
      opportunities.push({
        id: String(opportunity.opportunityId || `${plain._id}:${opportunity.description}`),
        meetingId: String(plain.meetingId || ''),
        meetingTitle: meeting.title || 'Réunion',
        customerId: String(plain.customerId || meeting.customerId || ''),
        type: opportunity.type || 'autre',
        description: opportunity.description || '',
        potentialValue: opportunity.potentialValue || '',
        confidence: opportunity.confidence ?? null,
      });
    }
  }
  return opportunities.sort((a, b) => Number(b.confidence || 0) - Number(a.confidence || 0));
}

function buildPriorityCustomers(customers = [], sessions = [], intelligenceList = []) {
  const upcomingCustomerIds = new Set();
  const now = Date.now();
  for (const session of asArray(sessions)) {
    const plain = toPlain(session) || {};
    if (plain.customerId && plain.scheduledAt && new Date(plain.scheduledAt).getTime() >= now - 86400000) {
      upcomingCustomerIds.add(String(plain.customerId));
    }
  }
  const opportunityCustomerIds = new Set(
    buildOpportunities(intelligenceList, sessions).map((item) => item.customerId).filter(Boolean)
  );
  return asArray(customers).map((raw) => {
    const customer = toPlain(raw) || {};
    const id = String(customer._id || '');
    const tags = asArray(customer.tags).map((tag) => String(tag).toLowerCase());
    let score = 0;
    const reasons = [];
    if (customer.isFavorite) { score += 3; reasons.push('Client favori'); }
    if (tags.some((tag) => ['vip', 'prioritaire', 'priority', 'important'].includes(tag))) { score += 3; reasons.push('Tag prioritaire'); }
    if (upcomingCustomerIds.has(id)) { score += 2; reasons.push('Réunion à venir'); }
    if (opportunityCustomerIds.has(id)) { score += 2; reasons.push('Opportunité détectée'); }
    if (customer.status === 'active') { score += 1; reasons.push('Client actif'); }
    if (customer.status === 'inactive') { score -= 1; }
    return {
      id,
      name: customer.name || 'Client',
      email: customer.email || '',
      phone: customer.phone || '',
      status: customer.status || 'active',
      tags: asArray(customer.tags),
      updatedAt: customer.updatedAt || customer.createdAt || null,
      priorityScore: score,
      reasons,
    };
  }).filter((customer) => customer.priorityScore > 0)
    .sort((left, right) => right.priorityScore - left.priorityScore)
    .slice(0, 10);
}

function findClientsToContact(customers = [], sessions = [], now = new Date()) {
  const at = normalizeNow(now);
  const lastMeetingByCustomer = new Map();
  for (const raw of asArray(sessions)) {
    const session = toPlain(raw) || {};
    if (!session.customerId) continue;
    const date = session.endedAt || session.scheduledAt || session.updatedAt || null;
    if (!date) continue;
    const key = String(session.customerId);
    const time = new Date(date).getTime();
    if (!Number.isFinite(time)) continue;
    if (!lastMeetingByCustomer.has(key) || time > lastMeetingByCustomer.get(key)) {
      lastMeetingByCustomer.set(key, time);
    }
  }
  return asArray(customers).map((raw) => {
    const customer = toPlain(raw) || {};
    const id = String(customer._id || '');
    const updatedAt = customer.updatedAt || customer.createdAt || null;
    const daysSinceUpdate = updatedAt ? Math.floor((at.getTime() - new Date(updatedAt).getTime()) / 86400000) : null;
    const lastMeetingAt = lastMeetingByCustomer.get(id) || null;
    const daysSinceMeeting = lastMeetingAt ? Math.floor((at.getTime() - lastMeetingAt) / 86400000) : null;
    const reference = lastMeetingAt || (updatedAt ? new Date(updatedAt).getTime() : null);
    const silenceDays = reference ? Math.floor((at.getTime() - reference) / 86400000) : null;
    const inactive = customer.status === 'inactive';
    const followed = silenceDays !== null && silenceDays >= 14;
    const hasContact = Boolean(customer.email || customer.phone);
    if (!inactive && !followed) return null;
    return {
      customerId: id,
      name: customer.name || 'Client',
      email: customer.email || '',
      phone: customer.phone || '',
      status: customer.status || 'active',
      daysSinceContact: silenceDays,
      daysSinceUpdate,
      daysSinceMeeting,
      reason: inactive ? 'Client inactif dans le CRM' : 'Aucun échange ou mise à jour depuis au moins 14 jours',
      hasContactDetails: hasContact,
      confidence: daysSinceMeeting !== null || updatedAt ? 0.7 : 0.4,
      dataLimit: hasContact ? '' : 'Aucune coordonnée de contact renseignée.',
    };
  }).filter(Boolean)
    .sort((left, right) => Number(right.daysSinceContact || 0) - Number(left.daysSinceContact || 0))
    .slice(0, 12);
}

function computeProductivityScore({ tasks = [], intelligence = [], meetings = [], actions = [], now = new Date() } = {}) {
  const at = normalizeNow(now);
  const taskList = asArray(tasks).map(toPlain);
  const openTasks = taskList.filter((task) => ['todo', 'in_progress', 'blocked'].includes(task.status));
  const doneTasks = taskList.filter((task) => task.status === 'done');
  const overdue = openTasks.filter((task) => task.dueAt && new Date(task.dueAt).getTime() < at.getTime());
  const urgent = openTasks.filter((task) => ['urgent', 'high'].includes(task.priority));
  const meetingList = asArray(meetings).map(toPlain);
  const completedMeetings = meetingList.filter((meeting) => ['completed', 'ready', 'archived'].includes(meeting.status));
  const highRisks = buildRisks(intelligence, meetingList).filter((risk) => ['critical', 'high'].includes(risk.severity));
  const openActions = asArray(actions);
  const ownedActions = openActions.filter((action) => action.owner).length;

  let score = 50;
  const factors = [];
  if (doneTasks.length) {
    const bonus = Math.min(15, doneTasks.length * 3);
    score += bonus;
    factors.push({ label: 'Tâches terminées', impact: bonus });
  }
  if (completedMeetings.length) {
    const bonus = Math.min(12, completedMeetings.length * 2);
    score += bonus;
    factors.push({ label: 'Réunions analysées', impact: bonus });
  }
  if (openActions.length && ownedActions) {
    const bonus = Math.min(8, Math.round((ownedActions / openActions.length) * 8));
    score += bonus;
    factors.push({ label: 'Actions avec responsable', impact: bonus });
  }
  if (urgent.length) {
    const malus = Math.min(10, urgent.length * 3);
    score -= malus;
    factors.push({ label: 'Tâches urgentes ouvertes', impact: -malus });
  }
  if (overdue.length) {
    const malus = Math.min(10, overdue.length * 4);
    score -= malus;
    factors.push({ label: 'Tâches en retard', impact: -malus });
  }
  if (highRisks.length) {
    const malus = Math.min(8, highRisks.length * 2);
    score -= malus;
    factors.push({ label: 'Risques élevés ouverts', impact: -malus });
  }
  const bounded = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score: bounded,
    factors,
    explanation: 'Score indicatif calculé à partir des tâches, réunions analysées, actions suivies et risques ouverts disponibles dans GoOn.',
    limits: [
      'Ne mesure pas la valeur produite ni la qualité réelle du travail.',
      'Dépend des données saisies ou analysées dans GoOn ; les activités hors plateforme ne sont pas comptées.',
      'Les scores de réunions proviennent d’une extraction IA approximative.',
    ],
    calculatedAt: at.toISOString(),
  };
}

async function loadExecutiveSnapshot({ companyId, userId, now = new Date(), timezoneOffsetMinutes = 0, models } = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const at = normalizeNow(now);
  const offset = parseTimezoneOffsetMinutes(timezoneOffsetMinutes);
  const bounds = dayBounds(at, offset);

  const [
    sessions,
    intelligence,
    tasks,
    customers,
    documents,
    notifications,
    appointments,
    memoryCount,
  ] = await Promise.all([
    safeFindLean(M.MeetingSession, {
      companyId: normalizedCompanyId,
      status: { $nin: ['cancelled', 'deleted', 'archived', 'expired'] },
      $or: [
        { scheduledAt: { $gte: bounds.start, $lte: bounds.end } },
        { startedAt: { $gte: bounds.start, $lte: bounds.end } },
        { scheduledAt: { $gte: at } },
      ],
    }, { sort: { scheduledAt: 1 }, limit: 40 }),
    safeFindLean(M.MeetingIntelligence, { companyId: normalizedCompanyId }, { sort: { generatedAt: -1, createdAt: -1 }, limit: 80 }),
    safeFindLean(M.BusinessTask, {
      companyId: normalizedCompanyId,
      status: { $in: ['todo', 'in_progress', 'blocked', 'done'] },
    }, { sort: { dueAt: 1, updatedAt: -1 }, limit: 250 }),
    safeFindLean(M.Customer, { companyId: normalizedCompanyId }, { sort: { updatedAt: -1 }, limit: 150 }),
    safeFindLean(M.BusinessDocument, { companyId: normalizedCompanyId, archivedAt: null }, { sort: { updatedAt: -1 }, limit: 20 }),
    userId
      ? safeFindLean(M.Notification, { companyId: normalizedCompanyId, receiverId: userId, read: false }, { sort: { createdAt: -1 }, limit: 15 })
      : Promise.resolve([]),
    safeFindLean(M.Appointment, {
      companyId: normalizedCompanyId,
      status: { $nin: ['cancelled', 'rejected', 'completed'] },
    }, { sort: { date: 1 }, limit: 30 }),
    (async () => {
      try {
        if (M.MeetingMemory && typeof M.MeetingMemory.countDocuments === 'function') {
          return await M.MeetingMemory.countDocuments({ companyId: normalizedCompanyId, status: 'active' });
        }
      } catch (_) {}
      return 0;
    })(),
  ]);

  const sessionIds = new Set(asArray(sessions).map((session) => String(toPlain(session)?._id || '')));
  const intelligenceByMeeting = new Map();
  for (const intel of asArray(intelligence)) {
    const plain = toPlain(intel) || {};
    if (!intelligenceByMeeting.has(String(plain.meetingId))) {
      intelligenceByMeeting.set(String(plain.meetingId), plain);
    }
  }

  return {
    companyId: normalizedCompanyId,
    userId: userId ? String(userId) : null,
    now: at,
    bounds,
    timezoneOffsetMinutes: offset,
    sessions: asArray(sessions).map(toPlain),
    todaySessions: asArray(sessions).map(toPlain).filter((session) => {
      const date = session.scheduledAt || session.startedAt;
      return date && new Date(date) >= bounds.start && new Date(date) <= bounds.end;
    }),
    upcomingMeetings: asArray(sessions).map(toPlain).filter((session) => {
      const date = session.scheduledAt || session.startedAt;
      return date && new Date(date).getTime() >= at.getTime() - 3600000 && !['completed', 'ready', 'archived'].includes(session.status);
    }),
    intelligence: asArray(intelligence).map(toPlain),
    tasks: asArray(tasks).map(toPlain),
    customers: asArray(customers).map(toPlain),
    documents: asArray(documents).map(toPlain),
    notifications: asArray(notifications).map(toPlain),
    appointments: asArray(appointments).map(toPlain),
    memoryCount: Number(memoryCount) || 0,
    intelligenceByMeeting,
    sessionIds,
  };
}

function getAppointmentDate(appointment = {}) {
  const plain = toPlain(appointment) || {};
  if (!plain.date) return null;
  const value = new Date(plain.date);
  return Number.isFinite(value.getTime()) ? value : null;
}

function redactForOutput(value, policy) {
  if (!policy || !policy.masking || policy.masking.enabled !== true) return String(value || '');
  try {
    return String(value || '');
  } catch (_) {
    return '';
  }
}

async function runOptionalAiEnrichment({
  task = 'analysis',
  input = {},
  companyId,
  meetingId = null,
  userId = null,
  plan = 'pro',
  access = null,
  options = {},
  now = new Date(),
} = {}) {
  if (options.useAi !== true) return { used: false, data: null, fallbackReason: 'ai_not_requested' };
  try {
    const aiIntelligenceService = require('../meetingIntelligence/aiIntelligenceService');
    const result = await aiIntelligenceService.runIntelligenceAiTask({
      task,
      operation: 'analysis',
      input,
      settings: options.settings || {},
      companyId,
      meetingId,
      userId,
      plan,
      options: {
        env: options.env || process.env,
        privacy: options.privacy || { audit: options.audit !== false },
        ...(options.aiOptions || {}),
      },
      now,
    });
    return {
      used: true,
      data: result?.data ?? null,
      provider: result?.provider || '',
      model: result?.model || '',
      costUsd: result?.costUsd ?? null,
      disclaimer: 'Suggestion générée par IA, à vérifier avant utilisation.',
    };
  } catch (error) {
    return {
      used: false,
      data: null,
      fallbackReason: String(error?.code || error?.message || 'ai_unavailable').slice(0, 100),
      disclaimer: 'Réponse générée sans fournisseur IA externe (mode de repli).',
    };
  }
}

function applyRedactionIfNeeded(text, policy) {
  const normalized = policy ? normalizePolicy(policy) : null;
  if (!normalized || normalized.maskingEnabled !== true) return String(text || '');
  try {
    return dataRedactionService.redactText(String(text || ''), normalized.masking).redactedText;
  } catch (_) {
    return String(text || '');
  }
}

module.exports = {
  AUTOMATION_TYPES,
  DEFAULT_MODELS,
  MEMORY_LEVELS,
  WIDGET_KEYS,
  applyRedactionIfNeeded,
  asArray,
  buildDecisions,
  buildMemoryAccessFilter,
  buildOpenActions,
  buildOpportunities,
  buildPriorityCustomers,
  buildRisks,
  canAccessMemory,
  clamp,
  computeProductivityScore,
  cosineSimilarity,
  dayBounds,
  dayKey,
  decryptContent,
  findClientsToContact,
  findLean,
  findOneLean,
  getAppointmentDate,
  indexBy,
  invalidInput,
  isValidObjectId,
  loadExecutiveSnapshot,
  normalizeMeeting,
  normalizeNow,
  normalizeSearchText,
  normalizeTask,
  normalizeTeamIds,
  parseTimezoneOffsetMinutes,
  rankMemoriesByQuery,
  redactForOutput,
  requireObjectId,
  resolveModels,
  resolveQueryEmbedding,
  round,
  runOptionalAiEnrichment,
  safeFindLean,
  safeFindOneLean,
  serializeMemory,
  textScore,
  toPlain,
  tokenize,
};
