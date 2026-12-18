const mongoose = require('mongoose');
const MeetingAnalytics = require('../models/MeetingAnalytics');
const MeetingAIRequestLog = require('../models/MeetingAIRequestLog');
const { resolvePlanLimits, formatDayKey, formatMonthKey } = require('./meetingAnalyticsService');
const { getProvider } = require('./ai/aiProviderService');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const GUARD_DEFAULTS = Object.freeze({
  AI_USAGE_LIMIT: null,
  AI_COST_LIMIT: 25,
  MAX_MEETING_DURATION: 4 * 60 * 60,
  MAX_TRANSCRIPTION_MINUTES: 240,
  AI_RATE_LIMIT_PER_USER: 30,
  AI_RATE_LIMIT_PER_COMPANY: 200,
  AI_PROVIDER_DAILY_LIMIT: 2000,
  RATE_LIMIT_WINDOW_MS: 60 * 60 * 1000,
  MAX_INPUT_TOKENS_PER_OPERATION: 200000,
  MAX_OUTPUT_TOKENS_PER_OPERATION: 32000,
});

// Approximate USD prices per 1k tokens and per audio minute. Used for estimates and guardrails only.
const PROVIDER_PRICING = Object.freeze({
  openai: {
    default: { inputPer1k: 0.00015, outputPer1k: 0.0006, audioPerMinute: 0.006 },
    'gpt-4o-mini': { inputPer1k: 0.00015, outputPer1k: 0.0006, audioPerMinute: 0.006 },
    'gpt-4o': { inputPer1k: 0.0025, outputPer1k: 0.01, audioPerMinute: 0.006 },
    'whisper-1': { inputPer1k: 0, outputPer1k: 0, audioPerMinute: 0.006 },
  },
  gemini: {
    default: { inputPer1k: 0.000075, outputPer1k: 0.0003, audioPerMinute: 0.003 },
    'gemini-1.5-flash': { inputPer1k: 0.000075, outputPer1k: 0.0003, audioPerMinute: 0.003 },
    'gemini-1.5-pro': { inputPer1k: 0.00125, outputPer1k: 0.005, audioPerMinute: 0.003 },
  },
  claude: {
    default: { inputPer1k: 0.003, outputPer1k: 0.015, audioPerMinute: 0 },
    'claude-3-5-sonnet': { inputPer1k: 0.003, outputPer1k: 0.015, audioPerMinute: 0 },
  },
  deepseek: {
    default: { inputPer1k: 0.00027, outputPer1k: 0.0011, audioPerMinute: 0 },
    'deepseek-chat': { inputPer1k: 0.00027, outputPer1k: 0.0011, audioPerMinute: 0 },
  },
  local: {
    default: { inputPer1k: 0, outputPer1k: 0, audioPerMinute: 0 },
  },
  google: {
    default: { inputPer1k: 0, outputPer1k: 0, audioPerMinute: 0.016 },
    'latest_long': { inputPer1k: 0, outputPer1k: 0, audioPerMinute: 0.016 },
    'latest_short': { inputPer1k: 0, outputPer1k: 0, audioPerMinute: 0.016 },
  },
  deepgram: {
    default: { inputPer1k: 0, outputPer1k: 0, audioPerMinute: 0.0059 },
    'nova-2': { inputPer1k: 0, outputPer1k: 0, audioPerMinute: 0.0059 },
    'nova-3': { inputPer1k: 0, outputPer1k: 0, audioPerMinute: 0.0077 },
  },
});

function guardError(message, code, status = 403, details = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  error.details = details;
  return error;
}

function invalidGuard(message, status = 400, code = 'INVALID_AI_GUARD_INPUT') {
  return guardError(message, code, status);
}

function readGuardNumber(source, names, fallback, { allowUnset = false } = {}) {
  for (const name of names) {
    const raw = source[name];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    const number = Number(raw);
    if (!Number.isFinite(number) || number < 0) {
      throw guardError(`Variable de configuration IA invalide : ${name}`, 'AI_GUARD_CONFIG_INVALID', 500);
    }
    return number;
  }
  return allowUnset ? null : fallback;
}

function resolveGuardConfig(env = process.env) {
  const source = env || {};
  return {
    AI_USAGE_LIMIT: readGuardNumber(source, ['AI_USAGE_LIMIT', 'MEETING_AI_USAGE_LIMIT'], null, { allowUnset: true }),
    AI_COST_LIMIT: readGuardNumber(source, ['AI_COST_LIMIT', 'MEETING_AI_COST_LIMIT_USD'], GUARD_DEFAULTS.AI_COST_LIMIT),
    MAX_MEETING_DURATION: readGuardNumber(source, ['MAX_MEETING_DURATION', 'MEETING_MAX_DURATION_SEC'], GUARD_DEFAULTS.MAX_MEETING_DURATION),
    MAX_TRANSCRIPTION_MINUTES: readGuardNumber(source, ['MAX_TRANSCRIPTION_MINUTES', 'MEETING_MAX_TRANSCRIPTION_MINUTES'], GUARD_DEFAULTS.MAX_TRANSCRIPTION_MINUTES),
    AI_RATE_LIMIT_PER_USER: readGuardNumber(source, ['AI_RATE_LIMIT_PER_USER', 'MEETING_AI_RATE_LIMIT_PER_USER'], GUARD_DEFAULTS.AI_RATE_LIMIT_PER_USER),
    AI_RATE_LIMIT_PER_COMPANY: readGuardNumber(source, ['AI_RATE_LIMIT_PER_COMPANY', 'MEETING_AI_RATE_LIMIT_PER_COMPANY'], GUARD_DEFAULTS.AI_RATE_LIMIT_PER_COMPANY),
    AI_PROVIDER_DAILY_LIMIT: readGuardNumber(source, ['MEETING_AI_PROVIDER_DAILY_LIMIT', 'AI_PROVIDER_DAILY_LIMIT'], GUARD_DEFAULTS.AI_PROVIDER_DAILY_LIMIT),
    RATE_LIMIT_WINDOW_MS: GUARD_DEFAULTS.RATE_LIMIT_WINDOW_MS,
    MAX_INPUT_TOKENS_PER_OPERATION: GUARD_DEFAULTS.MAX_INPUT_TOKENS_PER_OPERATION,
    MAX_OUTPUT_TOKENS_PER_OPERATION: GUARD_DEFAULTS.MAX_OUTPUT_TOKENS_PER_OPERATION,
  };
}

function requireObject(input, message = 'Les paramètres de contrôle des coûts IA sont invalides.') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalidGuard(message);
}

function normalizeCompanyId(value) {
  const companyId = String(value || '').trim();
  if (!OBJECT_ID_PATTERN.test(companyId)) throw invalidGuard('Identifiant d’entreprise invalide.');
  return companyId;
}

function normalizeOptionalId(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw invalidGuard(`${label} est invalide.`);
  return text;
}

function toNonNegative(value, label) {
  if (value === undefined || value === null || value === '') return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw invalidGuard(`${label} doit être un nombre positif ou nul.`);
  return number;
}

function round6(value) {
  return Math.round((Number(value) || 0) * 1e6) / 1e6;
}

function resolvePricing(provider, model = '') {
  const key = String(provider || '').trim().toLowerCase();
  const table = PROVIDER_PRICING[key];
  if (!table) throw guardError(`Fournisseur IA inconnu : ${key || '(vide)'}`, 'AI_PROVIDER_UNKNOWN', 400);
  const modelKey = String(model || '').trim().toLowerCase();
  return table[modelKey] || table.default;
}

function estimateCost(input = {}) {
  requireObject(input, 'Les informations d’estimation de coût sont invalides.');
  const provider = String(input.provider || 'openai').trim().toLowerCase();
  const model = String(input.model || '').trim();
  const pricing = resolvePricing(provider, model);
  const operation = String(input.operation || 'summary').trim().toLowerCase().slice(0, 60) || 'summary';
  const tokensInput = toNonNegative(input.tokensInput, 'Les tokens d’entrée');
  const tokensOutput = toNonNegative(input.tokensOutput, 'Les tokens de sortie');
  let audioMinutes = toNonNegative(input.audioMinutes, 'Les minutes audio');
  if (!audioMinutes && input.durationSec !== undefined) {
    audioMinutes = toNonNegative(input.durationSec, 'La durée audio') / 60;
  }

  const inputCostUsd = round6((tokensInput / 1000) * pricing.inputPer1k);
  const outputCostUsd = round6((tokensOutput / 1000) * pricing.outputPer1k);
  const transcriptionCostUsd = round6(audioMinutes * pricing.audioPerMinute);
  const totalCostUsd = round6(inputCostUsd + outputCostUsd + transcriptionCostUsd);

  return {
    provider,
    model: model || `${provider}-default`,
    operation,
    tokensInput,
    tokensOutput,
    audioMinutes: Math.round(audioMinutes * 100) / 100,
    inputCostUsd,
    outputCostUsd,
    transcriptionCostUsd,
    totalCostUsd,
    costUsd: totalCostUsd,
  };
}

function resolvePeriod({ periodType = 'month', periodKey = '', now = new Date() } = {}) {
  const normalizedType = String(periodType || 'month').trim().toLowerCase();
  if (!['day', 'month'].includes(normalizedType)) throw invalidGuard('Le type de période est invalide.');
  const key = String(periodKey || (normalizedType === 'day' ? formatDayKey(now) : formatMonthKey(now))).trim();
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(key)) throw invalidGuard('La clé de période est invalide.');
  return { periodType: normalizedType, periodKey: key };
}

async function checkQuota(input = {}) {
  requireObject(input);
  const companyId = normalizeCompanyId(input.companyId);
  const plan = String(input.plan || 'free').trim().toLowerCase();
  const planLimits = resolvePlanLimits(plan);
  if (!planLimits) throw invalidGuard('Plan d’entreprise inconnu.', 400, 'INVALID_MEETING_PLAN');

  const config = input.config || resolveGuardConfig(input.env || process.env);
  const now = input.now instanceof Date && Number.isFinite(input.now.getTime()) ? input.now : (input.now ? new Date(input.now) : new Date());
  if (!Number.isFinite(now.getTime())) throw invalidGuard('La date de contrôle de quota est invalide.');
  const { periodType, periodKey } = resolvePeriod({ periodType: input.periodType, periodKey: input.periodKey, now });
  const additionalAiMinutes = toNonNegative(input.additionalAiMinutes, 'Les minutes IA demandées');
  const additionalCostUsd = toNonNegative(input.additionalCostUsd, 'Le coût IA estimé');

  let analyticsDoc = input.analyticsDoc;
  if (analyticsDoc === undefined) {
    analyticsDoc = await MeetingAnalytics.findOne({ companyId, periodType, periodKey }).lean();
  }
  const doc = analyticsDoc && typeof analyticsDoc === 'object' ? analyticsDoc : {};
  const aiMinutesUsed = toNonNegative(doc.aiMinutesUsed, 'Les minutes IA utilisées');
  const aiCostUsdUsed = toNonNegative(doc.aiCostUsd, 'Le coût IA utilisé');

  const aiMinutesLimit = config.AI_USAGE_LIMIT !== null
    ? config.AI_USAGE_LIMIT
    : planLimits.includedAiMinutes;
  const aiCostLimitUsd = config.AI_COST_LIMIT;

  const limits = {
    plan,
    aiMinutesLimit,
    aiCostLimitUsd,
    includedAiMinutes: planLimits.includedAiMinutes,
    monthlyMinutes: planLimits.monthlyMinutes,
  };
  const usage = {
    periodType,
    periodKey,
    aiMinutesUsed: Math.round(aiMinutesUsed * 100) / 100,
    aiCostUsdUsed: round6(aiCostUsdUsed),
    projectedAiMinutes: Math.round((aiMinutesUsed + additionalAiMinutes) * 100) / 100,
    projectedCostUsd: round6(aiCostUsdUsed + additionalCostUsd),
  };

  if (aiMinutesLimit !== null && usedExceeds(aiMinutesUsed, additionalAiMinutes, aiMinutesLimit)) {
    return {
      allowed: false,
      code: 'AI_USAGE_LIMIT_EXCEEDED',
      reason: `Quota de minutes IA dépassé pour le plan ${planLimits.label}.`,
      limits,
      usage,
    };
  }
  if (aiCostLimitUsd !== null && usedExceeds(aiCostUsdUsed, additionalCostUsd, aiCostLimitUsd)) {
    return {
      allowed: false,
      code: 'AI_COST_LIMIT_EXCEEDED',
      reason: 'Limite de coût IA mensuel dépassée.',
      limits,
      usage,
    };
  }
  return { allowed: true, code: null, reason: '', limits, usage };
}

function usedExceeds(used, additional, limit) {
  return Math.round((used + additional) * 1e6) / 1e6 > limit;
}

function startOfUtcDay(date) {
  const base = date instanceof Date ? date : new Date(date);
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
}

async function checkProviderLimit(input = {}) {
  requireObject(input);
  const requestedProvider = String(input.provider || 'openai').trim().toLowerCase();
  let providerName;
  try {
    providerName = getProvider(requestedProvider).name;
  } catch (error) {
    if (PROVIDER_PRICING[requestedProvider]) providerName = requestedProvider;
    else throw error;
  }
  const provider = { name: providerName };
  const companyId = input.companyId ? normalizeCompanyId(input.companyId) : null;
  const config = input.config || resolveGuardConfig(input.env || process.env);
  const now = input.now instanceof Date && Number.isFinite(input.now.getTime()) ? input.now : new Date();
  const dailyLimit = input.dailyLimit !== undefined && input.dailyLimit !== null
    ? toNonNegative(input.dailyLimit, 'La limite quotidienne du fournisseur')
    : config.AI_PROVIDER_DAILY_LIMIT;

  let requestCount = input.requestCount;
  if (requestCount === undefined) {
    const filter = { provider: provider.name, createdAt: { $gte: startOfUtcDay(now) } };
    if (companyId) filter.companyId = companyId;
    requestCount = await MeetingAIRequestLog.countDocuments(filter);
  }
  requestCount = toNonNegative(requestCount, 'Le nombre de requêtes fournisseur');

  if (dailyLimit !== null && requestCount >= dailyLimit) {
    return {
      allowed: false,
      provider: provider.name,
      requestCount,
      dailyLimit,
      code: 'AI_PROVIDER_LIMIT_EXCEEDED',
      reason: `Limite quotidienne d’appels atteinte pour le fournisseur ${provider.name}.`,
    };
  }
  return { allowed: true, provider: provider.name, requestCount, dailyLimit, code: null, reason: '' };
}

async function checkRateLimit(input = {}) {
  requireObject(input);
  const companyId = normalizeCompanyId(input.companyId);
  const userId = normalizeOptionalId(input.userId, 'L’utilisateur');
  const config = input.config || resolveGuardConfig(input.env || process.env);
  const now = input.now instanceof Date && Number.isFinite(input.now.getTime()) ? input.now : new Date();
  const windowMs = Number(input.windowMs) > 0 ? Number(input.windowMs) : config.RATE_LIMIT_WINDOW_MS;
  const windowStart = new Date(now.getTime() - windowMs);

  let companyCount = input.companyCount;
  if (companyCount === undefined) {
    companyCount = await MeetingAIRequestLog.countDocuments({ companyId, createdAt: { $gte: windowStart } });
  }
  let userCount = input.userCount;
  if (userCount === undefined) {
    userCount = userId
      ? await MeetingAIRequestLog.countDocuments({ companyId, userId, createdAt: { $gte: windowStart } })
      : 0;
  }
  companyCount = toNonNegative(companyCount, 'Le nombre d’appels de l’entreprise');
  userCount = toNonNegative(userCount, 'Le nombre d’appels de l’utilisateur');

  const perUser = config.AI_RATE_LIMIT_PER_USER;
  const perCompany = config.AI_RATE_LIMIT_PER_COMPANY;
  const base = {
    limits: { perUser, perCompany, windowMs },
    counts: { user: userCount, company: companyCount },
    retryAfterSec: Math.ceil(windowMs / 1000),
  };

  if (userId && userCount >= perUser) {
    return {
      ...base,
      allowed: false,
      code: 'AI_RATE_LIMIT_PER_USER_EXCEEDED',
      reason: 'Limite d’appels IA par utilisateur atteinte. Réessayez plus tard.',
    };
  }
  if (companyCount >= perCompany) {
    return {
      ...base,
      allowed: false,
      code: 'AI_RATE_LIMIT_PER_COMPANY_EXCEEDED',
      reason: 'Limite d’appels IA de l’entreprise atteinte. Réessayez plus tard.',
    };
  }
  return { ...base, allowed: true, code: null, reason: '' };
}

async function blockExpensiveOperation(input = {}) {
  requireObject(input);
  const companyId = normalizeCompanyId(input.companyId);
  const config = input.config || resolveGuardConfig(input.env || process.env);
  const now = input.now instanceof Date && Number.isFinite(input.now.getTime()) ? input.now : (input.now ? new Date(input.now) : new Date());
  const operation = String(input.operation || 'summary').trim().toLowerCase().slice(0, 60) || 'summary';
  const durationSec = toNonNegative(input.durationSec, 'La durée de réunion');

  if (durationSec > config.MAX_MEETING_DURATION) {
    throw guardError(
      `Durée de réunion trop longue (maximum ${Math.floor(config.MAX_MEETING_DURATION / 60)} minutes).`,
      'MEETING_DURATION_EXCEEDED',
      400,
      { durationSec, maxDurationSec: config.MAX_MEETING_DURATION }
    );
  }

  const audioMinutes = input.audioMinutes !== undefined
    ? toNonNegative(input.audioMinutes, 'Les minutes audio')
    : durationSec / 60;
  if (audioMinutes > config.MAX_TRANSCRIPTION_MINUTES) {
    throw guardError(
      `Durée de transcription trop longue (maximum ${config.MAX_TRANSCRIPTION_MINUTES} minutes).`,
      'MAX_TRANSCRIPTION_MINUTES_EXCEEDED',
      400,
      { audioMinutes, maxTranscriptionMinutes: config.MAX_TRANSCRIPTION_MINUTES }
    );
  }

  const tokensInput = toNonNegative(input.tokensInput, 'Les tokens d’entrée');
  const tokensOutput = toNonNegative(input.tokensOutput, 'Les tokens de sortie');
  if (tokensInput > config.MAX_INPUT_TOKENS_PER_OPERATION) {
    throw guardError('Volume de tokens d’entrée trop élevé pour une seule opération IA.', 'AI_INPUT_TOKEN_LIMIT_EXCEEDED', 400, {
      tokensInput,
      maxInputTokens: config.MAX_INPUT_TOKENS_PER_OPERATION,
    });
  }
  if (tokensOutput > config.MAX_OUTPUT_TOKENS_PER_OPERATION) {
    throw guardError('Volume de tokens de sortie trop élevé pour une seule opération IA.', 'AI_OUTPUT_TOKEN_LIMIT_EXCEEDED', 400, {
      tokensOutput,
      maxOutputTokens: config.MAX_OUTPUT_TOKENS_PER_OPERATION,
    });
  }

  const estimate = estimateCost({
    provider: input.provider || 'openai',
    model: input.model || '',
    operation,
    tokensInput,
    tokensOutput,
    audioMinutes,
  });
  const additionalAiMinutes = input.additionalAiMinutes !== undefined
    ? toNonNegative(input.additionalAiMinutes, 'Les minutes IA demandées')
    : Math.round(audioMinutes * 100) / 100;
  const additionalCostUsd = input.additionalCostUsd !== undefined
    ? toNonNegative(input.additionalCostUsd, 'Le coût IA estimé')
    : estimate.totalCostUsd;

  const rateLimit = await checkRateLimit({
    companyId,
    userId: input.userId || null,
    now,
    config,
    userCount: input.userCount,
    companyCount: input.companyCount,
  });
  if (!rateLimit.allowed) {
    throw guardError(rateLimit.reason, rateLimit.code, 429, { rateLimit, estimate });
  }

  const providerLimit = await checkProviderLimit({
    companyId,
    provider: estimate.provider,
    now,
    config,
    requestCount: input.providerRequestCount,
  });
  if (!providerLimit.allowed) {
    throw guardError(providerLimit.reason, providerLimit.code, 429, { providerLimit, estimate });
  }

  const quota = await checkQuota({
    companyId,
    plan: input.plan || 'free',
    now,
    config,
    additionalAiMinutes,
    additionalCostUsd,
    analyticsDoc: input.analyticsDoc,
  });
  if (!quota.allowed) {
    throw guardError(quota.reason, quota.code, 403, { quota, estimate });
  }

  return {
    allowed: true,
    operation,
    provider: estimate.provider,
    model: estimate.model,
    estimatedCostUsd: estimate.totalCostUsd,
    estimate,
    quota,
    rateLimit,
    providerLimit,
  };
}

module.exports = {
  GUARD_DEFAULTS,
  PROVIDER_PRICING,
  blockExpensiveOperation,
  checkProviderLimit,
  checkQuota,
  checkRateLimit,
  estimateCost,
  resolveGuardConfig,
  resolvePricing,
};
