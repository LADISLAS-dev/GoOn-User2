'use strict';

const mongoose = require('mongoose');
const AIModuleConfig = require('../../models/AIModuleConfig');
const aiCache = require('./aiCache');
const aiMetrics = require('./aiMetrics');
const { emitAIEvent } = require('./aiEvents');
const { recordAIHistory } = require('./aiHistory');
const { runJob } = require('./aiJobs');

const MODULE_DEFINITIONS = {
  user_recommendations: {
    label: 'Recommandations utilisateur',
    description: 'Suggestions personnalisées pour la page Pour vous.',
    ttlMs: 15 * 60 * 1000,
    timeoutMs: 8000,
  },
  merchant_assistant: {
    label: 'Assistant commerçant',
    description: 'Analyse des ventes, clients, produits et récompenses.',
    ttlMs: 15 * 60 * 1000,
    timeoutMs: 10000,
  },
  campaign_generator: {
    label: 'Générateur de campagnes',
    description: 'Brouillons de campagnes à valider par le commerçant.',
    ttlMs: 5 * 60 * 1000,
    timeoutMs: 8000,
  },
  analytics_forecast: {
    label: 'Prévisions analytics',
    description: 'Prévisions de ventes, fréquentation et récompenses.',
    ttlMs: 30 * 60 * 1000,
    timeoutMs: 12000,
  },
  gamification_suggestions: {
    label: 'Suggestions gamification',
    description: 'Missions, défis, bonus et badges personnalisés.',
    ttlMs: 24 * 60 * 60 * 1000,
    timeoutMs: 10000,
  },
};

const modules = new Map();

function registerModule(definition) {
  if (!definition?.key || typeof definition.run !== 'function') {
    throw new Error('An AI module needs a key and a run function.');
  }
  const base = MODULE_DEFINITIONS[definition.key] || {};
  modules.set(definition.key, {
    ...base,
    ...definition,
    ttlMs: definition.ttlMs || base.ttlMs || 15 * 60 * 1000,
    timeoutMs: definition.timeoutMs || base.timeoutMs || 8000,
  });
}

function listRegisteredModules() {
  return [...modules.values()].map(({ key, label, description, ttlMs, timeoutMs }) => ({
    key, label, description, ttlMs, timeoutMs,
  }));
}

async function ensureDefaults() {
  const operations = Object.entries(MODULE_DEFINITIONS).map(([key, definition]) => ({
    updateOne: {
      filter: { key },
      update: {
        $setOnInsert: {
          key,
          label: definition.label,
          description: definition.description,
          enabled: true,
        },
      },
      upsert: true,
    },
  }));
  if (!operations.length) return;
  if (mongoose.connection.readyState !== 1) return;
  try {
    await AIModuleConfig.bulkWrite(operations, { ordered: false });
  } catch {
    // The engine still defaults to enabled when the collection is unavailable.
  }
}

async function getModuleConfigs() {
  let rows = [];
  if (mongoose.connection.readyState !== 1) {
    return Object.entries(MODULE_DEFINITIONS).map(([key, definition]) => ({
      key, label: definition.label, description: definition.description, enabled: true, updatedAt: null,
    }));
  }
  try {
    rows = await AIModuleConfig.find({}).lean();
  } catch {
    rows = [];
  }
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return Object.entries(MODULE_DEFINITIONS).map(([key, definition]) => ({
    key,
    label: byKey.get(key)?.label || definition.label,
    description: byKey.get(key)?.description || definition.description,
    enabled: byKey.get(key)?.enabled !== false,
    updatedAt: byKey.get(key)?.updatedAt || null,
  }));
}

async function isModuleEnabled(key) {
  if (mongoose.connection.readyState !== 1) return true;
  try {
    const row = await AIModuleConfig.findOne({ key }).select('enabled').lean();
    return row ? row.enabled !== false : true;
  } catch {
    return true;
  }
}

async function setModuleEnabled(key, enabled, actorId = null) {
  if (!MODULE_DEFINITIONS[key]) {
    throw Object.assign(new Error('Module IA inconnu.'), { status: 404 });
  }
  if (mongoose.connection.readyState !== 1) {
    throw Object.assign(new Error('Base de données indisponible.'), { status: 503 });
  }
  const row = await AIModuleConfig.findOneAndUpdate(
    { key },
    { $set: { enabled: Boolean(enabled), updatedBy: actorId } },
    { new: true, upsert: true, runValidators: true },
  ).lean();
  await aiCache.clear(`ai:${key}:`);
  await recordAIHistory({
    moduleKey: key,
    action: 'module.toggle',
    actorType: 'admin',
    actorId,
    inputSummary: `enabled=${Boolean(enabled)}`,
    outputSummary: `enabled=${row.enabled}`,
  });
  emitAIEvent('ai.module.toggled', { moduleKey: key, payload: { enabled: row.enabled } });
  return row;
}

function stableContext(context = {}) {
  const safe = {};
  for (const key of ['userId', 'firebaseUid', 'companyId', 'language', 'type', 'limit']) {
    if (context[key] !== undefined && context[key] !== null) safe[key] = String(context[key]);
  }
  return JSON.stringify(safe);
}

async function runModule(key, context = {}) {
  const definition = modules.get(key);
  if (!definition) {
    throw Object.assign(new Error('Module IA inconnu.'), { status: 404 });
  }
  const started = Date.now();
  const enabled = await isModuleEnabled(key);
  if (!enabled) {
    aiMetrics.recordRun({ moduleKey: key, durationMs: Date.now() - started, disabled: true });
    return { moduleKey: key, enabled: false, generatedAt: new Date(), data: null };
  }

  const cacheKey = context.cacheKey || `ai:${key}:${stableContext(context)}`;
  const cached = await aiCache.get(cacheKey);
  if (cached) {
    aiMetrics.recordRun({ moduleKey: key, durationMs: Date.now() - started, cacheHit: true });
    return { ...cached, cached: true };
  }

  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('AI module timeout')), definition.timeoutMs);
      timer.unref?.();
    });
    const data = await Promise.race([
      runJob({
        jobKey: cacheKey,
        moduleKey: key,
        payload: { userId: context.userId, companyId: context.companyId, language: context.language, type: context.type },
        handler: () => definition.run(context),
      }),
      timeout,
    ]);
    const result = {
      moduleKey: key,
      enabled: true,
      generatedAt: new Date(),
      data,
    };
    await aiCache.set(cacheKey, result, definition.ttlMs);
    aiMetrics.recordRun({ moduleKey: key, durationMs: Date.now() - started });
    await recordAIHistory({
      moduleKey: key,
      action: 'run',
      actorType: context.actorType || 'system',
      actorId: context.actorId || null,
      userId: context.userId || null,
      companyId: context.companyId || null,
      inputSummary: stableContext(context).slice(0, 300),
      outputSummary: `ok in ${Date.now() - started}ms`,
      durationMs: Date.now() - started,
    });
    emitAIEvent('ai.module.completed', {
      moduleKey: key,
      userId: context.userId || null,
      companyId: context.companyId || null,
      payload: { durationMs: Date.now() - started },
    });
    return result;
  } catch (error) {
    aiMetrics.recordRun({ moduleKey: key, durationMs: Date.now() - started, error: true });
    await recordAIHistory({
      moduleKey: key,
      action: 'run.failed',
      actorType: context.actorType || 'system',
      actorId: context.actorId || null,
      userId: context.userId || null,
      companyId: context.companyId || null,
      inputSummary: stableContext(context).slice(0, 300),
      outputSummary: String(error?.message || error).slice(0, 300),
      durationMs: Date.now() - started,
    });
    emitAIEvent('ai.module.failed', {
      moduleKey: key,
      userId: context.userId || null,
      companyId: context.companyId || null,
      payload: { error: String(error?.message || error).slice(0, 200) },
    });
    return {
      moduleKey: key,
      enabled: true,
      degraded: true,
      generatedAt: new Date(),
      error: 'Ce module IA est temporairement indisponible.',
      data: null,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

module.exports = {
  MODULE_DEFINITIONS,
  registerModule,
  listRegisteredModules,
  ensureDefaults,
  getModuleConfigs,
  isModuleEnabled,
  setModuleEnabled,
  runModule,
  stableContext,
};
