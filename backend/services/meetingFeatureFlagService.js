const mongoose = require('mongoose');
const MeetingFeatureFlag = require('../models/MeetingFeatureFlag');

const MEETING_FEATURES = [
  { key: 'liveTranscription', defaultEnabled: false, beta: false },
  { key: 'aiSummary', defaultEnabled: false, beta: false },
  { key: 'meetingCoach', defaultEnabled: false, beta: false },
  { key: 'memory', defaultEnabled: false, beta: false },
  { key: 'smartBrief', defaultEnabled: true, beta: false },
  { key: 'speakerRecognition', defaultEnabled: false, beta: false },
  { key: 'voiceCommands', defaultEnabled: false, beta: true },
  { key: 'translation', defaultEnabled: false, beta: true },
  { key: 'enterpriseFeatures', defaultEnabled: false, beta: false },
  // Phase 3 — AI Experience & Business Brain.
  { key: 'aiHome', defaultEnabled: true, beta: false },
  { key: 'dailyBrief', defaultEnabled: true, beta: false },
  { key: 'businessBrain', defaultEnabled: true, beta: false },
  { key: 'naturalLanguageSearch', defaultEnabled: true, beta: false },
  { key: 'preMeetingAssistant', defaultEnabled: true, beta: false },
  { key: 'postMeetingAssistant', defaultEnabled: true, beta: false },
  { key: 'realtimeCoach', defaultEnabled: false, beta: false },
  { key: 'enterpriseMemory', defaultEnabled: true, beta: false },
  { key: 'smartAutomation', defaultEnabled: false, beta: false },
  { key: 'executiveAnalytics', defaultEnabled: true, beta: false },
  { key: 'enterpriseSearch', defaultEnabled: true, beta: false },
  // Phase 4 — AI Action Layer & Intelligent Automation.
  { key: 'aiActionCenter', defaultEnabled: true, beta: false },
  { key: 'aiActionExecution', defaultEnabled: true, beta: false },
  { key: 'aiActionAnalytics', defaultEnabled: true, beta: false },
  { key: 'aiWorkflows', defaultEnabled: false, beta: false },
  { key: 'aiCommunicationAssistant', defaultEnabled: true, beta: false },
  { key: 'aiCalendarAssistant', defaultEnabled: true, beta: false },
  { key: 'aiCrmAutopilot', defaultEnabled: false, beta: false },
  { key: 'aiDocumentGenerator', defaultEnabled: true, beta: false },
  // Phase 5 — Autonomous Business AI Platform.
  { key: 'aiBusinessMemoryGraph', defaultEnabled: false, beta: false },
  { key: 'aiRagEnterpriseSearch', defaultEnabled: false, beta: false },
  { key: 'aiExecutiveCopilot', defaultEnabled: false, beta: false },
  { key: 'aiAutonomousWorkflows', defaultEnabled: false, beta: false },
  { key: 'aiQualityLearning', defaultEnabled: true, beta: false },
  { key: 'aiSecurityGateway', defaultEnabled: true, beta: false },
  { key: 'aiBusinessAnalytics', defaultEnabled: true, beta: false },
];

// Flags may have been stored in lowercase by the old schema: resolve keys case-insensitively.
const FEATURE_DEFINITIONS = new Map(MEETING_FEATURES.map((feature) => [feature.key.toLowerCase(), feature]));
const FEATURE_SCOPES = new Set(['global', 'company', 'user']);
const SCOPE_ORDER = ['global', 'company', 'user'];

function invalidFeature(message, status = 400, code = 'INVALID_MEETING_FEATURE') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function listMeetingFeatureKeys() {
  return MEETING_FEATURES.map((feature) => feature.key);
}

function getMeetingFeatureDefinition(key) {
  return FEATURE_DEFINITIONS.get(String(key || '').trim().toLowerCase()) || null;
}

function normalizeFeatureKey(key) {
  const normalized = String(key || '').trim();
  const feature = FEATURE_DEFINITIONS.get(normalized.toLowerCase());
  if (!feature) {
    throw invalidFeature(`Fonctionnalité de réunion inconnue : ${normalized}`);
  }
  return feature.key;
}

function normalizeFeatureUpdates(input) {
  const rawUpdates = [];
  if (Array.isArray(input)) {
    for (const item of input) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw invalidFeature('Chaque fonctionnalité doit être un objet.');
      }
      rawUpdates.push(item);
    }
  } else if (input && typeof input === 'object') {
    for (const [key, value] of Object.entries(input)) {
      rawUpdates.push({ key, enabled: value });
    }
  } else {
    throw invalidFeature('Les fonctionnalités de réunion sont invalides.');
  }

  if (!rawUpdates.length) throw invalidFeature('Aucune fonctionnalité fournie.');

  return rawUpdates.map((item) => {
    const key = normalizeFeatureKey(item.key);
    if (typeof item.enabled !== 'boolean') {
      throw invalidFeature(`L’état de la fonctionnalité ${key} doit être un booléen.`);
    }
    const normalized = { key, enabled: item.enabled };
    if (item.beta !== undefined) {
      if (typeof item.beta !== 'boolean') {
        throw invalidFeature(`Le mode bêta de la fonctionnalité ${key} doit être un booléen.`);
      }
      normalized.beta = item.beta;
    }
    return normalized;
  });
}

// Pure resolver: global < company < user. Rows come from MeetingFeatureFlag.
function mergeMeetingFeatureFlags(rows = []) {
  const byKey = new Map();
  for (const scope of SCOPE_ORDER) {
    for (const row of rows) {
      if (!row || row.scope !== scope) continue;
      const feature = FEATURE_DEFINITIONS.get(String(row.key || '').toLowerCase());
      if (!feature) continue;
      byKey.set(feature.key, row);
    }
  }

  const resolved = {};
  for (const feature of MEETING_FEATURES) {
    const override = byKey.get(feature.key);
    resolved[feature.key] = {
      key: feature.key,
      enabled: override ? Boolean(override.enabled) : feature.defaultEnabled,
      beta: override ? Boolean(override.beta) : feature.beta,
      source: override ? override.scope : 'default',
    };
  }
  return resolved;
}

async function resolveMeetingFeatures({ companyId = null, userId = null } = {}) {
  const or = [{ scope: 'global' }];
  if (companyId) or.push({ scope: 'company', companyId });
  if (companyId && userId) or.push({ scope: 'user', companyId, userId });

  const queryKeys = [...new Set(listMeetingFeatureKeys().flatMap((key) => [key, key.toLowerCase()]))];
  const rows = await MeetingFeatureFlag.find({ $or: or, key: { $in: queryKeys } }).lean();
  return mergeMeetingFeatureFlags(rows || []);
}

async function updateMeetingFeatureFlags({
  companyId = null,
  userId = null,
  scope = 'company',
  features = [],
  actorId = null,
  session = null,
} = {}) {
  const normalizedScope = String(scope || '').trim().toLowerCase();
  if (!FEATURE_SCOPES.has(normalizedScope)) {
    throw invalidFeature('Portée de fonctionnalité invalide.');
  }
  if (normalizedScope !== 'global') {
    if (!companyId || !mongoose.Types.ObjectId.isValid(String(companyId))) {
      throw invalidFeature('Identifiant d’entreprise invalide.');
    }
  }
  if (normalizedScope === 'user' && (!userId || !mongoose.Types.ObjectId.isValid(String(userId)))) {
    throw invalidFeature('Identifiant utilisateur invalide.');
  }

  const updates = normalizeFeatureUpdates(features);
  const saved = [];
  for (const item of updates) {
    const filter = normalizedScope === 'global'
      ? { key: item.key, scope: 'global', companyId: null, userId: null }
      : normalizedScope === 'user'
        ? { key: item.key, scope: 'user', companyId, userId }
        : { key: item.key, scope: 'company', companyId, userId: null };

    const update = {
      $set: {
        enabled: item.enabled,
        ...(item.beta !== undefined ? { beta: item.beta } : {}),
        updatedBy: actorId || null,
      },
      $setOnInsert: {
        key: item.key,
        scope: normalizedScope,
        companyId: normalizedScope === 'global' ? null : companyId,
        userId: normalizedScope === 'user' ? userId : null,
      },
    };

    const options = {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    };
    if (session) options.session = session;
    const doc = await MeetingFeatureFlag.findOneAndUpdate(filter, update, options);
    saved.push(doc);
  }
  return saved;
}

module.exports = {
  FEATURE_SCOPES,
  MEETING_FEATURES,
  getMeetingFeatureDefinition,
  listMeetingFeatureKeys,
  mergeMeetingFeatureFlags,
  normalizeFeatureKey,
  normalizeFeatureUpdates,
  resolveMeetingFeatures,
  updateMeetingFeatureFlags,
};
