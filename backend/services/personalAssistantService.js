const rbacService = require('./rbacService');
const {
  asArray,
  findOneLean,
  invalid,
  normalizeLanguage,
  requireUserId,
  resolveModels,
  serializeEntity,
  toPlain,
  truncate,
  upsertOne,
} = require('./personalAssistant/personalCore');
const PersonalAIAssistantModel = require('../models/PersonalAIAssistant');

const PRIVACY_MODES = ['private', 'company', 'shared'];
const PERMISSION_KEYS = ['allowMeetingListening', 'allowPersonalMemory', 'allowAiAnalysis'];
const DEFAULT_PERMISSIONS = Object.freeze({
  allowMeetingListening: false,
  allowPersonalMemory: true,
  allowAiAnalysis: true,
});
const DEFAULT_ASSISTANT = Object.freeze({
  name: 'GoOn Assistant',
  personality: 'supportive',
  language: 'fr',
  communicationStyle: 'concise',
  goals: [],
  preferences: {},
  active: true,
  privacyMode: 'private',
  permissions: { ...DEFAULT_PERMISSIONS },
});

function normalizePermissions(input = {}, base = DEFAULT_PERMISSIONS) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid('Permissions de l’assistant invalides.');
  }
  const output = { ...base };
  for (const key of PERMISSION_KEYS) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== 'boolean') {
      throw invalid(`La permission ${key} doit être un booléen.`);
    }
    output[key] = input[key];
  }
  return output;
}

function normalizeGoals(value) {
  if (!Array.isArray(value)) throw invalid('Les objectifs doivent être une liste.');
  return [...new Set(value.map((item) => truncate(item, 160)).filter(Boolean))].slice(0, 12);
}

function normalizePreferences(value) {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw invalid('Les préférences de l’assistant sont invalides.');
  }
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length > 8000) throw new Error('too large');
    return JSON.parse(serialized);
  } catch (_) {
    throw invalid('Les préférences de l’assistant sont invalides.');
  }
}

function normalizeAssistantInput(input = {}, { partial = false, basePermissions = DEFAULT_PERMISSIONS } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid('Données de l’assistant invalides.');
  }
  const output = {};
  if (!partial || input.name !== undefined) {
    const name = truncate(input.name || 'GoOn Assistant', 60);
    if (!name) throw invalid('Le nom de l’assistant est obligatoire.');
    output.name = name;
  }
  if (!partial || input.personality !== undefined) {
    output.personality = truncate(input.personality || 'supportive', 40) || 'supportive';
  }
  if (!partial || input.language !== undefined) {
    output.language = normalizeLanguage(input.language, 'fr');
  }
  if (!partial || input.communicationStyle !== undefined) {
    output.communicationStyle = truncate(input.communicationStyle || 'concise', 40) || 'concise';
  }
  if (!partial || input.goals !== undefined) {
    output.goals = input.goals === undefined ? [] : normalizeGoals(input.goals);
  }
  if (!partial || input.preferences !== undefined) {
    output.preferences = input.preferences === undefined ? {} : normalizePreferences(input.preferences);
  }
  if (!partial || input.active !== undefined) {
    if (input.active !== undefined && typeof input.active !== 'boolean') {
      throw invalid('Le statut actif de l’assistant doit être un booléen.');
    }
    output.active = input.active === undefined ? true : input.active;
  }
  if (!partial || input.privacyMode !== undefined) {
    const mode = String(input.privacyMode || 'private').trim().toLowerCase();
    if (!PRIVACY_MODES.includes(mode)) {
      throw invalid(`Mode de confidentialité invalide. Valeurs acceptées : ${PRIVACY_MODES.join(', ')}.`);
    }
    output.privacyMode = mode;
  }
  if (!partial || input.permissions !== undefined) {
    output.permissions = normalizePermissions(input.permissions || {}, basePermissions);
  }
  if (partial && !Object.keys(output).length) throw invalid('Aucune modification de l’assistant fournie.');
  return output;
}

function serializeAssistant(doc) {
  const entity = serializeEntity(doc);
  return {
    ...entity,
    permissions: { ...DEFAULT_PERMISSIONS, ...(entity.permissions || {}) },
  };
}

async function getOrCreateAssistant({ userId, companyId = null, models = {}, now = new Date() } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const Model = M.PersonalAIAssistant;
  let existing = await findOneLean(Model, { userId: uid });
  if (!existing) {
    const data = {
      userId: uid,
      companyId: companyId || null,
      ...DEFAULT_ASSISTANT,
      permissions: { ...DEFAULT_PERMISSIONS },
      goals: [],
      preferences: {},
      lastDataDeletedAt: null,
    };
    try {
      existing = toPlain(await Model.create(data));
    } catch (error) {
      if (error?.code === 11000) existing = await findOneLean(Model, { userId: uid });
      else throw error;
    }
  }
  return serializeAssistant(existing);
}

async function updateAssistant({ userId, updates = {}, models = {}, now = new Date() } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const Model = M.PersonalAIAssistant;
  const current = await getOrCreateAssistant({ userId: uid, models: M, now });
  const normalized = normalizeAssistantInput(updates, { partial: true, basePermissions: current.permissions });
  const saved = await upsertOne(Model, { userId: uid }, normalized, { now });
  return serializeAssistant(saved || { ...current, ...normalized });
}

async function updatePrivacySettings({ userId, privacyMode, permissions, models = {}, now = new Date() } = {}) {
  const uid = requireUserId(userId);
  const current = await getOrCreateAssistant({ userId: uid, models, now });
  const updates = {};
  if (privacyMode !== undefined) {
    const mode = String(privacyMode || '').trim().toLowerCase();
    if (!PRIVACY_MODES.includes(mode)) {
      throw invalid(`Mode de confidentialité invalide. Valeurs acceptées : ${PRIVACY_MODES.join(', ')}.`);
    }
    updates.privacyMode = mode;
  }
  if (permissions !== undefined) {
    updates.permissions = normalizePermissions(permissions, current.permissions);
  }
  if (!Object.keys(updates).length) throw invalid('Aucune préférence de confidentialité fournie.');
  return updateAssistant({ userId: uid, updates, models, now });
}

function assertAssistantActive(assistant) {
  if (assistant && assistant.active === false) {
    throw invalid('Votre assistant IA personnel est désactivé.', 403, 'PERSONAL_ASSISTANT_INACTIVE');
  }
}

function assertAssistantPermission(assistant, key) {
  if (!PERMISSION_KEYS.includes(key)) throw invalid('Permission personnelle inconnue.');
  assertAssistantActive(assistant);
  const permissions = { ...DEFAULT_PERMISSIONS, ...(assistant?.permissions || {}) };
  if (permissions[key] !== true) {
    const code = key === 'allowMeetingListening'
      ? 'PERSONAL_MEETING_LISTENING_NOT_ALLOWED'
      : key === 'allowPersonalMemory'
        ? 'PERSONAL_MEMORY_DISABLED'
        : 'PERSONAL_AI_ANALYSIS_DISABLED';
    const labels = {
      allowMeetingListening: 'L’écoute des réunions n’est pas autorisée dans vos paramètres de confidentialité.',
      allowPersonalMemory: 'La mémoire personnelle est désactivée dans vos paramètres de confidentialité.',
      allowAiAnalysis: 'L’analyse IA personnelle est désactivée dans vos paramètres de confidentialité.',
    };
    throw invalid(labels[key], 403, code);
  }
}

async function resolvePersonalCompanyAccess({ firebaseUid, companyId, permission = 'meetings:read', rbac = rbacService } = {}) {
  const cid = String(companyId || '').trim();
  if (!cid) return { companyId: null, access: null };
  if (!/^[a-f\d]{24}$/i.test(cid)) throw invalid('Identifiant d’entreprise invalide.');
  const access = await rbac.resolveCompanyAccess({ firebaseUid, companyId: cid, permission });
  if (access?.error) {
    throw invalid(access.error.message || 'Permission insuffisante pour cette entreprise.', access.error.status || 403, 'PERSONAL_COMPANY_ACCESS_DENIED');
  }
  return { companyId: cid, access };
}

function buildPersonalOutboxEvent({ eventType, aggregateId, userId = null, companyId = null, actorId = null, data = {} } = {}) {
  return {
    eventType: String(eventType || 'personal.assistant.updated'),
    aggregateType: 'personal_assistant',
    aggregateId: String(aggregateId || userId || 'personal-assistant'),
    payload: {
      companyId: companyId ? String(companyId) : null,
      actorId: actorId ? String(actorId) : (userId ? String(userId) : null),
      data: data && typeof data === 'object' && !Array.isArray(data) ? data : {},
    },
  };
}

async function deletePersonalData({ userId, models = {}, now = new Date(), includeAssistant = false } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const collections = [
    'PersonalMemory',
    'DailyPersonalBrief',
    'MeetingPreparationBrief',
    'LiveMeetingInsight',
    'PersonalSuggestion',
    'PersonalCoachReport',
  ];
  const deleted = {};
  for (const key of collections) {
    const Model = M[key];
    if (!Model || typeof Model.deleteMany !== 'function') {
      deleted[key] = 0;
      continue;
    }
    const result = await Model.deleteMany({ userId: uid });
    deleted[key] = Number(result?.deletedCount ?? result?.n ?? 0);
  }
  if (includeAssistant && M.PersonalAIAssistant && typeof M.PersonalAIAssistant.deleteOne === 'function') {
    const result = await M.PersonalAIAssistant.deleteOne({ userId: uid });
    deleted.PersonalAIAssistant = Number(result?.deletedCount ?? result?.n ?? 0);
  } else if (M.PersonalAIAssistant && typeof M.PersonalAIAssistant.updateOne === 'function') {
    await M.PersonalAIAssistant.updateOne({ userId: uid }, { $set: { lastDataDeletedAt: now } });
  }
  const total = Object.values(deleted).reduce((sum, count) => sum + Number(count || 0), 0);
  return {
    userId: uid,
    deleted,
    totalDeleted: total,
    deletedAt: now instanceof Date ? now.toISOString() : new Date(now).toISOString(),
    externalActionsTriggered: false,
    notice: 'Historique et données personnelles supprimés. Aucune action externe n’a été déclenchée.',
  };
}

module.exports = {
  DEFAULT_ASSISTANT,
  DEFAULT_PERMISSIONS,
  PERMISSION_KEYS,
  PRIVACY_MODES,
  assertAssistantActive,
  assertAssistantPermission,
  buildPersonalOutboxEvent,
  deletePersonalData,
  getOrCreateAssistant,
  normalizeAssistantInput,
  normalizePermissions,
  resolvePersonalCompanyAccess,
  serializeAssistant,
  updateAssistant,
  updatePrivacySettings,
};
