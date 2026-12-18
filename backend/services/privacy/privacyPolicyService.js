const mongoose = require('mongoose');
const PrivacyProfile = require('../../models/PrivacyProfile');
const meetingAiService = require('../meetingAiService');
const {
  AI_PRIVACY_MODES,
  PROFILE_KEYS,
  NOTICE,
  buildPolicyFromDocument,
  getBuiltinProfile,
  isPlainObject,
  mergePolicyDocuments,
  normalizeAiMode,
  normalizeCustomConfig,
  normalizePolicy,
  normalizeProfileKey,
  normalizeProviderList,
} = require('./privacyProfiles');
const { recordPrivacyEvent, PRIVACY_EVENT_TYPES } = require('./privacyAuditService');

function invalidProfile(message, code = 'INVALID_PRIVACY_PROFILE') {
  const error = new Error(message);
  error.status = 400;
  error.code = code;
  return error;
}

function isDbConnected() {
  return mongoose.connection?.readyState === 1;
}

function companyScopeKey(companyId) {
  return `company:${String(companyId)}`;
}

function meetingScopeKey(meetingId) {
  return `meeting:${String(meetingId)}`;
}

function profileModel(models) {
  return models?.PrivacyProfile || PrivacyProfile;
}

async function resolveQuery(query) {
  if (!query) return null;
  if (typeof query.lean === 'function') return query.lean();
  return query;
}

async function findCompanyDocument(companyId, models) {
  if (!companyId) return null;
  const Model = profileModel(models);
  const query = Model.findOne({ scopeKey: companyScopeKey(companyId), isActive: true });
  return resolveQuery(query);
}

async function findMeetingDocument(meetingId, models) {
  if (!meetingId) return null;
  const Model = profileModel(models);
  const query = Model.findOne({ scopeKey: meetingScopeKey(meetingId), isActive: true });
  return resolveQuery(query);
}

function buildCompanyPolicy(document, options = {}) {
  if (!document) return normalizePolicy({ profileKey: 'standard' });
  return buildPolicyFromDocument(document.profileKey, document);
}

async function resolveCompanyPolicy({ companyId, models, env } = {}) {
  const document = await findCompanyDocument(companyId, models);
  const policy = buildCompanyPolicy(document);
  policy.source = document ? 'company' : 'default';
  policy.profileDocumentId = document?._id ? String(document._id) : null;
  return policy;
}

async function resolveMeetingPolicy({
  companyId,
  meetingId,
  session = null,
  settings = null,
  models = null,
  skipDbLookup = false,
} = {}) {
  if (skipDbLookup) {
    return mergePolicyDocuments({ companyDocument: null, meetingDocument: null, session, settings });
  }
  const [companyDocument, meetingDocument] = await Promise.all([
    findCompanyDocument(companyId, models),
    meetingId ? findMeetingDocument(meetingId, models) : null,
  ]);
  return mergePolicyDocuments({ companyDocument, meetingDocument, session, settings });
}

// Runtime helpers (pipeline, transcription) must never trigger DB queries in unit tests
// where Mongoose is disconnected. In production the DB is connected and lookups run.
async function resolveRuntimePolicy({
  companyId,
  meetingId = null,
  session = null,
  settings = null,
  models = null,
} = {}) {
  const canLookup = Boolean(models?.PrivacyProfile) || isDbConnected();
  if (session?.privacyPolicy && typeof session.privacyPolicy === 'object') {
    const policy = normalizePolicy(session.privacyPolicy);
    policy.source = 'meeting';
    return policy;
  }
  if (settings?.privacyPolicy && typeof settings.privacyPolicy === 'object' && !session) {
    const policy = normalizePolicy(settings.privacyPolicy);
    policy.source = 'company';
    return policy;
  }
  return resolveMeetingPolicy({
    companyId,
    meetingId,
    session,
    settings,
    models,
    skipDbLookup: !canLookup,
  });
}

function normalizePolicyInput(input = {}, { scope = 'company' } = {}) {
  if (!isPlainObject(input)) throw invalidProfile('Configuration de confidentialité invalide.');
  const normalized = {};
  if (input.profileKey !== undefined) {
    const key = String(input.profileKey || '').trim().toLowerCase();
    if (!PROFILE_KEYS.includes(key)) {
      throw invalidProfile(`Profil de confidentialité invalide. Valeurs acceptées : ${PROFILE_KEYS.join(', ')}.`);
    }
    normalized.profileKey = key;
  }
  if (input.aiMode !== undefined) {
    const raw = String(input.aiMode || '').trim().toLowerCase();
    if (raw === '' && scope === 'meeting') {
      normalized.aiMode = '';
    } else if (AI_PRIVACY_MODES.includes(raw)) {
      normalized.aiMode = raw;
    } else {
      throw invalidProfile(`Mode de confidentialité IA invalide. Valeurs acceptées : ${AI_PRIVACY_MODES.join(', ')}.`);
    }
  }
  if (input.allowedAiProviders !== undefined) {
    if (!Array.isArray(input.allowedAiProviders) && typeof input.allowedAiProviders !== 'string') {
      throw invalidProfile('La liste des fournisseurs IA autorisés est invalide.');
    }
    normalized.allowedAiProviders = normalizeProviderList(input.allowedAiProviders, []);
  }
  if (input.customConfig !== undefined) {
    if (!isPlainObject(input.customConfig)) throw invalidProfile('La configuration personnalisée est invalide.');
    normalized.customConfig = normalizeCustomConfig(input.customConfig);
  }
  if (input.isActive !== undefined) {
    if (typeof input.isActive !== 'boolean') throw invalidProfile('Le statut du profil de confidentialité est invalide.');
    normalized.isActive = input.isActive;
  }
  return normalized;
}

function buildUpdateDefaults(normalized, { companyId, meetingId, scope }) {
  const profileKey = normalized.profileKey || 'standard';
  const builtin = getBuiltinProfile(profileKey);
  const setOnInsert = {
    companyId,
    meetingId: meetingId || null,
    scopeKey: scope === 'meeting' ? meetingScopeKey(meetingId) : companyScopeKey(companyId),
    profileKey,
    aiMode: scope === 'meeting' ? '' : builtin.ai.mode,
    allowedAiProviders: normalized.allowedAiProviders || builtin.ai.allowedProviders,
    customConfig: normalized.customConfig || {},
    isActive: true,
  };
  return setOnInsert;
}

async function upsertCompanyPolicy({ companyId, input = {}, actorId = null, req = null, models } = {}) {
  const normalized = normalizePolicyInput(input, { scope: 'company' });
  const Model = profileModel(models);
  const setOnInsert = buildUpdateDefaults(normalized, { companyId, scope: 'company' });
  const update = { ...normalized, updatedBy: actorId || null };
  for (const field of Object.keys(normalized)) delete setOnInsert[field];
  const result = await Model.findOneAndUpdate(
    { scopeKey: companyScopeKey(companyId) },
    { $set: update, $setOnInsert: setOnInsert },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  const document = await resolveQuery(result);
  const policy = buildCompanyPolicy(document || setOnInsert);
  policy.source = 'company';
  policy.profileDocumentId = document?._id ? String(document._id) : null;
  await recordPrivacyEvent({
    companyId,
    actorId,
    req,
    eventType: PRIVACY_EVENT_TYPES.POLICY_UPDATED,
    action: 'company.privacy_policy.update',
    resourceType: 'privacy_profile',
    resourceId: policy.profileDocumentId || String(companyId),
    entityType: 'privacy_profile',
    entityId: policy.profileDocumentId || String(companyId),
    outcome: 'recorded',
    profileKey: policy.profileKey,
    aiMode: policy.aiMode,
    message: 'Politique de confidentialité de l’entreprise mise à jour.',
    metadata: { changedFields: Object.keys(normalized) },
  }, { models });
  return policy;
}

async function upsertMeetingPolicy({ companyId, meetingId, input = {}, actorId = null, req = null, models } = {}) {
  const normalized = normalizePolicyInput(input, { scope: 'meeting' });
  const Model = profileModel(models);
  const setOnInsert = buildUpdateDefaults(normalized, { companyId, meetingId, scope: 'meeting' });
  const update = { ...normalized, updatedBy: actorId || null };
  for (const field of Object.keys(normalized)) delete setOnInsert[field];
  const result = await Model.findOneAndUpdate(
    { scopeKey: meetingScopeKey(meetingId) },
    { $set: update, $setOnInsert: setOnInsert },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  const document = await resolveQuery(result);
  const effective = await resolveMeetingPolicy({ companyId, meetingId, models });
  await recordPrivacyEvent({
    companyId,
    meetingId,
    actorId,
    req,
    eventType: PRIVACY_EVENT_TYPES.POLICY_UPDATED,
    action: 'meeting.privacy_policy.update',
    resourceType: 'privacy_profile',
    resourceId: document?._id ? String(document._id) : String(meetingId),
    entityType: 'meeting_session',
    entityId: String(meetingId),
    outcome: 'recorded',
    profileKey: effective.profileKey,
    aiMode: effective.aiMode,
    message: 'Surcharge de confidentialité de la réunion mise à jour.',
    metadata: { changedFields: Object.keys(normalized) },
  }, { models });
  return { document, policy: effective };
}

async function deleteMeetingPolicy({ companyId, meetingId, actorId = null, req = null, models } = {}) {
  const Model = profileModel(models);
  if (typeof Model.findOneAndDelete === 'function') {
    await Model.findOneAndDelete({ scopeKey: meetingScopeKey(meetingId), companyId });
  }
  const policy = await resolveMeetingPolicy({ companyId, meetingId, models });
  await recordPrivacyEvent({
    companyId,
    meetingId,
    actorId,
    req,
    eventType: PRIVACY_EVENT_TYPES.POLICY_UPDATED,
    action: 'meeting.privacy_policy.reset',
    resourceType: 'privacy_profile',
    resourceId: String(meetingId),
    entityType: 'meeting_session',
    entityId: String(meetingId),
    outcome: 'recorded',
    profileKey: policy.profileKey,
    aiMode: policy.aiMode,
    message: 'Surcharge de confidentialité de la réunion supprimée.',
  }, { models });
  return policy;
}

function describeProfiles() {
  const profiles = PROFILE_KEYS.map((key) => {
    const profile = getBuiltinProfile(key);
    return {
      key: profile.profileKey,
      label: profile.label,
      sector: profile.sector,
      description: profile.description,
      retention: profile.retention,
      encryption: profile.encryption,
      masking: profile.masking,
      access: profile.access,
      sharing: profile.sharing,
      export: profile.export,
      ai: profile.ai,
      consent: profile.consent,
    };
  });
  return {
    profiles,
    aiPrivacyModes: AI_PRIVACY_MODES,
    defaultProfile: 'standard',
    notice: NOTICE,
  };
}

function applyPolicyRetention(policy, sessionPatch = {}) {
  const patch = { ...sessionPatch };
  if (patch.retentionDays === undefined) patch.retentionDays = policy.retentionDays;
  if (patch.recordingRetentionDays === undefined) patch.recordingRetentionDays = policy.recordingRetentionDays;
  if (patch.retentionDays !== undefined) {
    const base = sessionPatch.createdAt ? new Date(sessionPatch.createdAt) : new Date();
    patch.retentionExpiresAt = meetingAiService.computeRetentionExpiry(patch.retentionDays, base);
  }
  return {
    ...patch,
    privacyProfileKey: policy.profileKey,
    aiPrivacyMode: policy.aiMode,
  };
}

module.exports = {
  AI_PRIVACY_MODES,
  PROFILE_KEYS,
  applyPolicyRetention,
  buildCompanyPolicy,
  companyScopeKey,
  deleteMeetingPolicy,
  describeProfiles,
  findCompanyDocument,
  findMeetingDocument,
  invalidProfile,
  isDbConnected,
  meetingScopeKey,
  normalizePolicy,
  normalizePolicyInput,
  resolveCompanyPolicy,
  resolveMeetingPolicy,
  resolveRuntimePolicy,
  upsertCompanyPolicy,
  upsertMeetingPolicy,
};
