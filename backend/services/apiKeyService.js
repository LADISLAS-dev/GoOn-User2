'use strict';

const mongoose = require('mongoose');
const IntegrationApplication = require('../models/IntegrationApplication');
const IntegrationApiKey = require('../models/IntegrationApiKey');
const IntegrationUsage = require('../models/IntegrationUsage');
const { generateApiKey, hashApiKey, parseApiKey, safeEqual } = require('./integrationCrypto');
const { normalizeScopes } = require('./integrationRegistry');
const { logIntegration } = require('./integrationLogService');

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

async function createApiKey({
  applicationId,
  name = 'Clé API',
  scopes,
  expiresAt = null,
  environment,
  actorId = null,
  rotatedFrom = null,
} = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(applicationId))) throw invalid('Identifiant d’application invalide.');
  const application = await IntegrationApplication.findById(applicationId).lean();
  if (!application) throw invalid('Application introuvable.', 404);
  if (application.status !== 'active') throw invalid('Application inactive.', 409);
  const requestedScopes = scopes === undefined ? application.scopes || [] : normalizeScopes(scopes);
  const appScopes = new Set(application.scopes || []);
  if (requestedScopes.some((scope) => !appScopes.has(scope))) throw invalid('Un scope demandé n’est pas autorisé pour cette application.', 403);
  if (expiresAt) {
    const date = new Date(expiresAt);
    if (!Number.isFinite(date.getTime()) || date <= new Date()) throw invalid('La date d’expiration doit être dans le futur.');
  }
  const generated = generateApiKey({ environment: environment || application.environment });
  const record = await IntegrationApiKey.create({
    applicationId,
    name: String(name || 'Clé API').trim().slice(0, 80) || 'Clé API',
    prefix: generated.prefix,
    keyHash: generated.keyHash,
    last4: generated.last4,
    environment: generated.environment,
    scopes: requestedScopes,
    expiresAt: expiresAt ? new Date(expiresAt) : null,
    rotatedFrom,
    createdBy: actorId,
  });
  await logIntegration(rotatedFrom ? 'api_key.rotated' : 'api_key.created', {
    companyId: application.companyId,
    applicationId,
    actorId,
    message: `Clé ${record.name} créée.`,
    metadata: { keyId: String(record._id), scopes: requestedScopes },
  });
  return {
    key: {
      id: record._id,
      name: record.name,
      prefix: record.prefix,
      last4: record.last4,
      environment: record.environment,
      scopes: record.scopes,
      status: record.status,
      expiresAt: record.expiresAt,
      createdAt: record.createdAt,
    },
    rawKey: generated.rawKey,
  };
}

async function listApiKeys(applicationId) {
  if (!mongoose.Types.ObjectId.isValid(String(applicationId))) throw invalid('Identifiant d’application invalide.');
  return IntegrationApiKey.find({ applicationId })
    .sort({ createdAt: -1 })
    .limit(100)
    .select('name prefix last4 environment scopes status expiresAt lastUsedAt revokedAt createdAt')
    .lean();
}

async function revokeApiKey({ applicationId, keyId, actorId = null } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(keyId))) throw invalid('Identifiant de clé invalide.');
  const key = await IntegrationApiKey.findOneAndUpdate(
    { _id: keyId, applicationId, status: 'active' },
    { $set: { status: 'revoked', revokedAt: new Date(), revokedBy: actorId || null } },
    { new: true },
  ).lean();
  if (!key) throw invalid('Clé introuvable ou déjà révoquée.', 404);
  await logIntegration('api_key.revoked', {
    companyId: null,
    applicationId,
    actorId,
    message: `Clé ${key.name} révoquée.`,
    metadata: { keyId: String(key._id) },
  });
  return key;
}

async function rotateApiKey({ applicationId, keyId, actorId = null } = {}) {
  const existing = await IntegrationApiKey.findOne({ _id: keyId, applicationId, status: 'active' }).lean();
  if (!existing) throw invalid('Clé introuvable ou déjà révoquée.', 404);
  const created = await createApiKey({
    applicationId,
    name: existing.name,
    scopes: existing.scopes,
    expiresAt: existing.expiresAt,
    environment: existing.environment,
    actorId,
    rotatedFrom: existing._id,
  });
  await revokeApiKey({ applicationId, keyId: existing._id, actorId });
  return created;
}

async function authenticateApiKey(rawKey, { now = new Date() } = {}) {
  const parsed = parseApiKey(rawKey);
  if (!parsed) throw invalid('Clé API invalide.', 401);
  const key = await IntegrationApiKey.findOne({ prefix: parsed.prefix, status: 'active' })
    .select('+keyHash')
    .lean();
  if (!key) throw invalid('Clé API invalide.', 401);
  if (key.environment !== parsed.environment) throw invalid('Environnement de clé API invalide.', 401);
  if (!safeEqual(hashApiKey(parsed.rawKey), key.keyHash)) throw invalid('Clé API invalide.', 401);
  if (key.expiresAt && new Date(key.expiresAt) <= now) {
    await IntegrationApiKey.updateOne({ _id: key._id, status: 'active' }, { $set: { status: 'expired' } });
    throw invalid('Clé API expirée.', 401);
  }
  const application = await IntegrationApplication.findById(key.applicationId).lean();
  if (!application || application.status !== 'active') throw invalid('Application inactive ou révoquée.', 403);
  await IntegrationApiKey.updateOne({ _id: key._id }, { $set: { lastUsedAt: now } });
  return { key, application };
}

function periodKeys(now = new Date()) {
  const date = new Date(now);
  const iso = date.toISOString();
  return {
    minute: iso.slice(0, 16),
    month: iso.slice(0, 7),
  };
}

async function consumeQuota(periodType, applicationId, periodKey, limit, usageModel = IntegrationUsage) {
  if (!limit || limit <= 0) return { allowed: true, count: 0 };
  const query = usageModel.findOneAndUpdate(
    { applicationId, periodType, periodKey },
    { $inc: { count: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  const record = query && typeof query.lean === 'function' ? await query.lean() : await query;
  if (Number(record?.count || 0) > limit) {
    await usageModel.updateOne({ applicationId, periodType, periodKey }, { $inc: { count: -1 } });
    return { allowed: false, count: Number(record.count), limit };
  }
  return { allowed: true, count: Number(record?.count || 0), limit };
}

async function enforceQuota(application, { now = new Date(), usageModel = IntegrationUsage } = {}) {
  const keys = periodKeys(now);
  const minute = await consumeQuota('minute', application._id, keys.minute, application.rateLimitPerMinute, usageModel);
  if (!minute.allowed) {
    const error = invalid('Quota par minute dépassé. Réessayez plus tard.', 429);
    error.code = 'RATE_LIMITED';
    error.retryAfter = 60;
    throw error;
  }
  const month = await consumeQuota('month', application._id, keys.month, application.monthlyQuota, usageModel);
  if (!month.allowed) {
    await usageModel.updateOne(
      { applicationId: application._id, periodType: 'minute', periodKey: keys.minute },
      { $inc: { count: -1 } },
    );
    const error = invalid('Quota mensuel dépassé.', 429);
    error.code = 'MONTHLY_QUOTA_EXCEEDED';
    throw error;
  }
  return { minute: minute.count, month: month.count, keys };
}

function requireScopes(granted, required) {
  const available = new Set(granted || []);
  return (required || []).every((scope) => available.has(scope));
}

module.exports = {
  authenticateApiKey,
  consumeQuota,
  createApiKey,
  enforceQuota,
  listApiKeys,
  periodKeys,
  requireScopes,
  revokeApiKey,
  rotateApiKey,
};
