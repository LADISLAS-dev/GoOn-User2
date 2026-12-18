const mongoose = require('mongoose');
const PersonalAIAssistant = require('../../models/PersonalAIAssistant');
const PersonalMemory = require('../../models/PersonalMemory');
const DailyPersonalBrief = require('../../models/DailyPersonalBrief');
const MeetingPreparationBrief = require('../../models/MeetingPreparationBrief');
const LiveMeetingInsight = require('../../models/LiveMeetingInsight');
const PersonalSuggestion = require('../../models/PersonalSuggestion');
const PersonalCoachReport = require('../../models/PersonalCoachReport');
const Appointment = require('../../models/Appointment');
const PersonalAppointment = require('../../models/PersonalAppointment');
const BusinessTask = require('../../models/BusinessTask');
const BusinessDocument = require('../../models/BusinessDocument');
const Customer = require('../../models/Customer');
const MeetingTranscript = require('../../models/MeetingTranscript');
const MeetingSession = require('../../models/MeetingSession');
const MeetingConsent = require('../../models/MeetingConsent');
const MeetingRecording = require('../../models/MeetingRecording');
const MeetingJob = require('../../models/MeetingJob');
const aiCostGuardService = require('../aiCostGuardService');

const DEFAULT_MODELS = Object.freeze({
  PersonalAIAssistant,
  PersonalMemory,
  DailyPersonalBrief,
  MeetingPreparationBrief,
  LiveMeetingInsight,
  PersonalSuggestion,
  PersonalCoachReport,
  Appointment,
  PersonalAppointment,
  BusinessTask,
  BusinessDocument,
  Customer,
  MeetingTranscript,
  MeetingSession,
  MeetingConsent,
  MeetingRecording,
  MeetingJob,
});

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function invalid(message, status = 400, code = 'INVALID_PERSONAL_AI_INPUT') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function resolveModels(models = {}) {
  return { ...DEFAULT_MODELS, ...(models || {}) };
}

function toPlain(value) {
  if (!value) return value;
  return typeof value.toObject === 'function' ? value.toObject() : value;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function truncate(value, maxLength = 1000) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function isValidObjectId(value) {
  return OBJECT_ID_PATTERN.test(String(value || '').trim());
}

function requireUserId(value) {
  const id = String(value || '').trim();
  if (!id || (!isValidObjectId(id) && !id.startsWith('user-'))) {
    throw invalid('Identifiant utilisateur invalide.', 400, 'PERSONAL_USER_REQUIRED');
  }
  return id;
}

function optionalObjectId(value) {
  const id = String(value || '').trim();
  return id && isValidObjectId(id) ? id : null;
}

function clamp(value, min = 0, max = 1, fallback = min) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
}

function normalizeText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

const STOP_WORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'et', 'ou', 'a', 'au', 'aux', 'en', 'dans', 'pour',
  'sur', 'avec', 'par', 'ce', 'cet', 'cette', 'ces', 'mon', 'ma', 'mes', 'mes', 'moi', 'je', 'tu', 'il',
  'qui', 'que', 'quoi', 'quel', 'quelle', 'est', 'sont', 'the', 'and', 'for', 'with', 'what', 'who', 'my',
]);

function tokenize(value) {
  return normalizeText(value).split(/[^a-z0-9]+/).filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function dayKey(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function periodKey(now = new Date(), periodType = 'month') {
  const date = now instanceof Date ? now : new Date(now);
  const iso = Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  return periodType === 'week' ? `${iso.slice(0, 4)}-W${getWeekNumber(date)}` : iso.slice(0, 7);
}

function getWeekNumber(date) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
}

async function finishQuery(query, { sort = null, limit = null } = {}) {
  let result = query;
  if (result && typeof result.sort === 'function' && sort) result = result.sort(sort);
  if (result && typeof result.limit === 'function' && limit) result = result.limit(limit);
  if (result && typeof result.lean === 'function') result = result.lean();
  return result;
}

async function findMany(Model, filter, options = {}) {
  if (!Model || typeof Model.find !== 'function') return [];
  const query = await finishQuery(Model.find(filter), options);
  return asArray(await query);
}

async function findOneLean(Model, filter, options = {}) {
  if (!Model || typeof Model.findOne !== 'function') return null;
  const query = await finishQuery(Model.findOne(filter), options);
  return toPlain(await query) || null;
}

async function upsertOne(Model, filter, data, { now = new Date() } = {}) {
  const at = now instanceof Date ? now : new Date(now);
  if (typeof Model.findOneAndUpdate === 'function') {
    const insertFields = {};
    for (const [key, value] of Object.entries(filter)) {
      if (key.startsWith('$')) continue;
      if (data[key] === undefined) insertFields[key] = value;
    }
    const saved = await Model.findOneAndUpdate(
      filter,
      { $set: { ...data, updatedAt: at }, $setOnInsert: { ...insertFields, createdAt: at } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    return toPlain(saved) || null;
  }
  if (typeof Model.create === 'function') {
    return toPlain(await Model.create({ ...filter, ...data, createdAt: at, updatedAt: at }));
  }
  return null;
}

function serializeEntity(doc) {
  const plain = toPlain(doc) || {};
  const result = { ...plain };
  if (result._id !== undefined) result.id = String(result._id);
  if (result._id !== undefined) delete result._id;
  if (result.__v !== undefined) delete result.__v;
  for (const key of ['userId', 'companyId']) {
    if (result[key] !== undefined && result[key] !== null) result[key] = String(result[key]);
  }
  return result;
}

function normalizeLanguage(value, fallback = 'fr') {
  const language = String(value || '').trim().toLowerCase().slice(0, 2);
  return ['fr', 'en', 'es', 'pt'].includes(language) ? language : fallback;
}

function extractSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 4)
    .slice(0, 80);
}

function guardPersonalAICost({
  operation = 'personal_assistant',
  textLength = 0,
  tokensInput = null,
  tokensOutput = 450,
  provider = process.env.PERSONAL_AI_PROVIDER || 'local',
  model = process.env.PERSONAL_AI_MODEL || '',
  maxCostUsd = Number(process.env.PERSONAL_AI_MAX_COST_USD || 0.05),
} = {}) {
  const inputTokens = Number.isFinite(Number(tokensInput))
    ? Math.max(0, Number(tokensInput))
    : Math.max(50, Math.ceil((Number(textLength) || 0) / 4) + 200);
  const estimate = aiCostGuardService.estimateCost({
    provider,
    model,
    operation,
    tokensInput: inputTokens,
    tokensOutput: Math.max(0, Number(tokensOutput) || 0),
  });
  const limit = Number.isFinite(Number(maxCostUsd)) ? Number(maxCostUsd) : 0.05;
  if (estimate.totalCostUsd > limit) {
    throw invalid('Limite de coût IA personnelle dépassée pour cette opération.', 429, 'PERSONAL_AI_COST_LIMIT_EXCEEDED');
  }
  return {
    provider: estimate.provider,
    model: estimate.model,
    operation,
    tokensInputEstimate: inputTokens,
    tokensOutputEstimate: Math.max(0, Number(tokensOutput) || 0),
    estimatedCostUsd: estimate.totalCostUsd,
    maxCostUsd: limit,
    guardApplied: true,
    guardSource: 'aiCostGuardService',
  };
}

module.exports = {
  DEFAULT_MODELS,
  clamp,
  dayKey,
  extractSentences,
  findMany,
  findOneLean,
  guardPersonalAICost,
  invalid,
  isValidObjectId,
  normalizeLanguage,
  normalizeText,
  optionalObjectId,
  periodKey,
  requireUserId,
  resolveModels,
  round,
  serializeEntity,
  toPlain,
  tokenize,
  truncate,
  upsertOne,
  asArray,
};
