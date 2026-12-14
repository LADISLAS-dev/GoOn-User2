'use strict';

const mongoose = require('mongoose');
const IntegrationApplication = require('../models/IntegrationApplication');
const IntegrationApiKey = require('../models/IntegrationApiKey');
const WebhookEndpoint = require('../models/WebhookEndpoint');
const { normalizeScopes } = require('./integrationRegistry');
const { logIntegration } = require('./integrationLogService');

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function slugify(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function normalizeApplicationInput(input = {}, { partial = false } = {}) {
  const output = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
  if (!partial || has('name')) {
    const name = String(input.name || '').trim();
    if (name.length < 2 || name.length > 80) throw invalid('Le nom de l’application doit contenir de 2 à 80 caractères.');
    output.name = name;
    output.slug = slugify(input.slug || name);
    if (output.slug.length < 2) throw invalid('Le nom de l’application est invalide.');
  }
  if (!partial || has('description')) output.description = String(input.description || '').trim().slice(0, 500);
  if (!partial || has('website')) {
    const website = String(input.website || '').trim();
    if (website && !/^https:\/\//i.test(website)) throw invalid('Le site web doit commencer par https://.');
    output.website = website.slice(0, 300);
  }
  if (!partial || has('scopes')) output.scopes = normalizeScopes(input.scopes);
  if (!partial || has('environment')) output.environment = input.environment === 'live' ? 'live' : 'sandbox';
  if (!partial || has('rateLimitPerMinute')) {
    const rate = Number(input.rateLimitPerMinute || 60);
    if (!Number.isSafeInteger(rate) || rate < 1 || rate > 10000) throw invalid('La limite par minute doit être entre 1 et 10 000.');
    output.rateLimitPerMinute = rate;
  }
  if (!partial || has('monthlyQuota')) {
    const quota = Number(input.monthlyQuota || 100000);
    if (!Number.isSafeInteger(quota) || quota < 100 || quota > 100000000) throw invalid('Le quota mensuel doit être entre 100 et 100 000 000.');
    output.monthlyQuota = quota;
  }
  return output;
}

async function createApplication({ ownerId, companyId, input = {}, actorId = null } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
  const fields = normalizeApplicationInput(input);
  const application = await IntegrationApplication.create({
    ...fields,
    ownerId,
    companyId,
    status: 'active',
    metadata: { createdFrom: 'admin' },
  });
  await logIntegration('application.created', {
    companyId,
    applicationId: application._id,
    actorId: actorId || ownerId,
    message: `Application ${application.name} créée.`,
  });
  return application.toObject ? application.toObject() : application;
}

async function listApplications({ companyId, status, limit = 100 } = {}) {
  const filter = {};
  if (companyId) filter.companyId = companyId;
  if (['active', 'suspended', 'revoked'].includes(status)) filter.status = status;
  const rows = await IntegrationApplication.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.max(1, Math.min(500, Number(limit) || 100)))
    .lean();
  const ids = rows.map((row) => row._id);
  const [keyCounts, endpointCounts] = ids.length ? await Promise.all([
    IntegrationApiKey.aggregate([{ $match: { applicationId: { $in: ids } } }, { $group: { _id: '$applicationId', total: { $sum: 1 } } }]),
    WebhookEndpoint.aggregate([{ $match: { applicationId: { $in: ids } } }, { $group: { _id: '$applicationId', total: { $sum: 1 } } }]),
  ]) : [[], []];
  const keyMap = new Map(keyCounts.map((row) => [String(row._id), row.total]));
  const endpointMap = new Map(endpointCounts.map((row) => [String(row._id), row.total]));
  return rows.map((row) => ({ ...row, keyCount: keyMap.get(String(row._id)) || 0, webhookCount: endpointMap.get(String(row._id)) || 0 }));
}

async function getApplication(applicationId) {
  if (!mongoose.Types.ObjectId.isValid(String(applicationId))) throw invalid('Identifiant d’application invalide.');
  const application = await IntegrationApplication.findById(applicationId).lean();
  if (!application) throw invalid('Application introuvable.', 404);
  return application;
}

async function updateApplication({ applicationId, input = {}, actorId = null } = {}) {
  const application = await getApplication(applicationId);
  const fields = normalizeApplicationInput(input, { partial: true });
  if (fields.scopes) {
    const allowed = new Set(application.scopes || []);
    if (fields.scopes.some((scope) => !allowed.has(scope))) {
      throw invalid('Un scope ne peut pas être ajouté à une application existante sans validation administrateur.');
    }
  }
  const updated = await IntegrationApplication.findOneAndUpdate(
    { _id: applicationId, status: { $ne: 'revoked' } },
    { $set: { ...fields, ...(fields.name ? { slug: fields.slug } : {}) } },
    { new: true, runValidators: true },
  ).lean();
  if (!updated) throw invalid('Application introuvable ou révoquée.', 404);
  await logIntegration('application.updated', {
    companyId: updated.companyId,
    applicationId: updated._id,
    actorId,
    message: `Application ${updated.name} modifiée.`,
  });
  return updated;
}

async function revokeApplication({ applicationId, actorId = null, reason = '' } = {}) {
  const application = await getApplication(applicationId);
  if (application.status === 'revoked') return application;
  const updated = await IntegrationApplication.findByIdAndUpdate(
    applicationId,
    { $set: { status: 'revoked', revokedAt: new Date(), revokedBy: actorId || null } },
    { new: true },
  ).lean();
  await Promise.all([
    IntegrationApiKey.updateMany(
      { applicationId, status: 'active' },
      { $set: { status: 'revoked', revokedAt: new Date(), revokedBy: actorId || null } },
    ),
    WebhookEndpoint.updateMany({ applicationId, status: { $ne: 'disabled' } }, { $set: { status: 'disabled' } }),
  ]);
  await logIntegration('application.revoked', {
    level: 'warn',
    companyId: updated.companyId,
    applicationId: updated._id,
    actorId,
    message: reason ? `Application révoquée : ${reason}` : 'Application révoquée.',
  });
  return updated;
}

module.exports = {
  createApplication,
  getApplication,
  listApplications,
  normalizeApplicationInput,
  revokeApplication,
  slugify,
  updateApplication,
};
