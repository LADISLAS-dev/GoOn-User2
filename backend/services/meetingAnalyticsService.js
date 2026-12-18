const mongoose = require('mongoose');
const MeetingAnalytics = require('../models/MeetingAnalytics');

const MEETING_PLANS = {
  free: { key: 'free', label: 'Free', monthlyMinutes: 30, includedAiMinutes: 5 },
  pro: { key: 'pro', label: 'Pro', monthlyMinutes: 300, includedAiMinutes: 60 },
  business: { key: 'business', label: 'Business', monthlyMinutes: 1000, includedAiMinutes: 300 },
  enterprise: { key: 'enterprise', label: 'Enterprise', monthlyMinutes: null, includedAiMinutes: null },
};
const PLAN_KEYS = new Set(Object.keys(MEETING_PLANS));
const PERIOD_TYPES = new Set(['day', 'month']);

function invalidAnalytics(message, status = 400, code = 'INVALID_MEETING_ANALYTICS') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function formatDayKey(date) {
  const base = date instanceof Date ? date : new Date(date);
  const year = base.getUTCFullYear();
  const month = String(base.getUTCMonth() + 1).padStart(2, '0');
  const day = String(base.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatMonthKey(date) {
  const base = date instanceof Date ? date : new Date(date);
  const year = base.getUTCFullYear();
  const month = String(base.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function toNonNegative(value, label, { integer = false } = {}) {
  const number = value === undefined || value === null || value === '' ? 0 : Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw invalidAnalytics(`${label} doit être un nombre positif ou nul.`);
  }
  if (integer && !Number.isInteger(number)) {
    throw invalidAnalytics(`${label} doit être un entier.`);
  }
  return number;
}

function normalizeAnalyticsInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidAnalytics('Les données analytiques sont invalides.');
  }
  const companyId = String(input.companyId || '').trim();
  if (!mongoose.Types.ObjectId.isValid(companyId)) throw invalidAnalytics('Identifiant d’entreprise invalide.');

  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : (input.now instanceof Date ? input.now : new Date());
  if (!Number.isFinite(occurredAt.getTime())) throw invalidAnalytics('La date analytique est invalide.');

  const periodType = String(input.periodType || 'month').trim().toLowerCase();
  if (!PERIOD_TYPES.has(periodType)) throw invalidAnalytics('Le type de période est invalide.');
  const periodKey = String(input.periodKey || (periodType === 'day' ? formatDayKey(occurredAt) : formatMonthKey(occurredAt))).trim();
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(periodKey)) throw invalidAnalytics('La clé de période est invalide.');

  const plan = String(input.plan || 'free').trim().toLowerCase();
  if (!PLAN_KEYS.has(plan)) throw invalidAnalytics('Le plan est invalide.');

  return {
    companyId,
    periodType,
    periodKey,
    plan,
    meetingsCount: toNonNegative(input.meetingsCount, 'Le nombre de réunions', { integer: true }),
    totalDurationSec: toNonNegative(input.totalDurationSec, 'La durée totale'),
    aiMinutesUsed: toNonNegative(input.aiMinutesUsed, 'Les minutes IA utilisées'),
    tokensInput: toNonNegative(input.tokensInput, 'Les tokens d’entrée'),
    tokensOutput: toNonNegative(input.tokensOutput, 'Les tokens de sortie'),
    aiCostUsd: toNonNegative(input.aiCostUsd, 'Le coût IA'),
    errorsCount: toNonNegative(input.errorsCount, 'Le nombre d’erreurs', { integer: true }),
    latencyMsTotal: toNonNegative(input.latencyMsTotal, 'La latence cumulée'),
    latencySamples: toNonNegative(input.latencySamples, 'Le nombre de mesures de latence', { integer: true }),
  };
}

async function recordMeetingAnalytics(input = {}) {
  const data = normalizeAnalyticsInput(input);
  const increments = {
    meetingsCount: data.meetingsCount,
    totalDurationSec: data.totalDurationSec,
    aiMinutesUsed: data.aiMinutesUsed,
    tokensInput: data.tokensInput,
    tokensOutput: data.tokensOutput,
    aiCostUsd: data.aiCostUsd,
    errorsCount: data.errorsCount,
    latencyMsTotal: data.latencyMsTotal,
    latencySamples: data.latencySamples,
  };
  Object.keys(increments).forEach((key) => {
    if (increments[key] === 0) delete increments[key];
  });

  const update = { $set: { plan: data.plan } };
  if (Object.keys(increments).length) update.$inc = increments;

  return MeetingAnalytics.findOneAndUpdate(
    { companyId: data.companyId, periodType: data.periodType, periodKey: data.periodKey },
    update,
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
}

async function getMeetingAnalytics({ companyId, periodType = 'month', limit = 12 } = {}) {
  const normalizedCompanyId = String(companyId || '').trim();
  if (!mongoose.Types.ObjectId.isValid(normalizedCompanyId)) throw invalidAnalytics('Identifiant d’entreprise invalide.');
  const normalizedPeriodType = String(periodType || 'month').trim().toLowerCase();
  if (!PERIOD_TYPES.has(normalizedPeriodType)) throw invalidAnalytics('Le type de période est invalide.');
  const safeLimit = Math.min(Math.max(Number(limit) || 12, 1), 120);
  return MeetingAnalytics.find({ companyId: normalizedCompanyId, periodType: normalizedPeriodType })
    .sort({ periodKey: -1 })
    .limit(safeLimit)
    .lean();
}

function computeAverageLatency(doc = {}) {
  const samples = Number(doc.latencySamples || 0);
  if (!Number.isFinite(samples) || samples <= 0) return 0;
  const total = Number(doc.latencyMsTotal || 0);
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.round((total / samples) * 10) / 10;
}

function resolvePlanLimits(plan) {
  return MEETING_PLANS[String(plan || '').trim().toLowerCase()] || null;
}

module.exports = {
  MEETING_PLANS,
  PLAN_KEYS,
  computeAverageLatency,
  formatDayKey,
  formatMonthKey,
  getMeetingAnalytics,
  normalizeAnalyticsInput,
  recordMeetingAnalytics,
  resolvePlanLimits,
};
