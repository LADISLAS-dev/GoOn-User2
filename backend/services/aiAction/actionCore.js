const AIAgentAction = require('../../models/AIAgentAction');
const AIWorkflow = require('../../models/AIWorkflow');
const AIWorkflowRun = require('../../models/AIWorkflowRun');
const AIActionSetting = require('../../models/AIActionSetting');
const AIAutomationRule = require('../../models/AIAutomationRule');
const AIAutomationRun = require('../../models/AIAutomationRun');
const BusinessTask = require('../../models/BusinessTask');
const Customer = require('../../models/Customer');
const BusinessDocument = require('../../models/BusinessDocument');
const Notification = require('../../models/Notification');
const Appointment = require('../../models/Appointment');
const MeetingSession = require('../../models/MeetingSession');
const MeetingIntelligence = require('../../models/MeetingIntelligence');
const MeetingMemory = require('../../models/MeetingMemory');
const SmsConsent = require('../../models/SmsConsent');
const IntegrationMessage = require('../../models/IntegrationMessage');
const AuditLog = require('../../models/AuditLog');

const ACTION_TYPES = Object.freeze([
  'send_email',
  'send_sms',
  'create_task',
  'create_reminder',
  'schedule_appointment',
  'update_crm',
  'generate_document',
  'send_notification',
  'prepare_meeting',
]);

const ACTION_STATUSES = Object.freeze([
  'pending',
  'waiting_approval',
  'approved',
  'executing',
  'completed',
  'failed',
  'cancelled',
  'rolled_back',
]);

const ACTION_TIME_SAVED_MINUTES = Object.freeze({
  send_email: 6,
  send_sms: 3,
  create_task: 3,
  create_reminder: 2,
  schedule_appointment: 8,
  update_crm: 4,
  generate_document: 15,
  send_notification: 2,
  prepare_meeting: 20,
});

const DEFAULT_MODELS = Object.freeze({
  AIAgentAction,
  AIWorkflow,
  AIWorkflowRun,
  AIActionSetting,
  AIAutomationRule,
  AIAutomationRun,
  BusinessTask,
  Customer,
  BusinessDocument,
  Notification,
  Appointment,
  MeetingSession,
  MeetingIntelligence,
  MeetingMemory,
  SmsConsent,
  IntegrationMessage,
  AuditLog,
});

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function invalidInput(message, status = 400, code = 'INVALID_AI_ACTION_INPUT') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function actionError(message, status = 400, code = 'AI_ACTION_ERROR', extra = {}) {
  const error = invalidInput(message, status, code);
  Object.assign(error, extra);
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

function normalizeActionType(value) {
  const type = String(value || '').trim().toLowerCase();
  if (!ACTION_TYPES.includes(type)) {
    throw invalidInput(`Type d’action IA invalide. Valeurs acceptées : ${ACTION_TYPES.join(', ')}.`, 400, 'INVALID_ACTION_TYPE');
  }
  return type;
}

function normalizeNow(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : new Date();
}

function toPlain(value) {
  if (!value) return value;
  return typeof value.toObject === 'function' ? value.toObject() : value;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function resolveModels(models = null) {
  if (models && typeof models === 'object' && Object.keys(models).length) return { ...models };
  return { ...DEFAULT_MODELS };
}

async function findLean(Model, filter, { sort = null, limit = null, skip = null } = {}) {
  if (!Model || typeof Model.find !== 'function') return [];
  let query = Model.find(filter);
  if (query && typeof query.sort === 'function' && sort) query = query.sort(sort);
  if (query && typeof query.skip === 'function' && skip) query = query.skip(skip);
  if (query && typeof query.limit === 'function' && limit) query = query.limit(limit);
  if (query && typeof query.lean === 'function') query = query.lean();
  const result = await query;
  return Array.isArray(result) ? result : [];
}

async function safeFindLean(Model, filter, options = {}) {
  try {
    return await findLean(Model, filter, options);
  } catch (_) {
    return [];
  }
}

async function findOneLean(Model, filter, { select = null } = {}) {
  if (!Model || typeof Model.findOne !== 'function') return null;
  let query = Model.findOne(filter);
  if (query && typeof query.select === 'function' && select) query = query.select(select);
  if (query && typeof query.lean === 'function') query = query.lean();
  return (await query) || null;
}

async function safeFindOneLean(Model, filter, options = {}) {
  try {
    return await findOneLean(Model, filter, options);
  } catch (_) {
    return null;
  }
}

async function createRecord(Model, data, session = null) {
  if (!Model || typeof Model.create !== 'function') {
    return { _id: null, ...data, createdAt: new Date(), updatedAt: new Date() };
  }
  if (session) {
    const created = await Model.create([data], { session });
    return Array.isArray(created) ? created[0] : created;
  }
  return Model.create(data);
}

async function updateActionRecord(Model, action, { set = {}, inc = null, session = null } = {}) {
  const source = toPlain(action) || {};
  const filter = { _id: source._id, companyId: source.companyId };
  if (Model && typeof Model.findOneAndUpdate === 'function') {
    const update = { $set: { ...set } };
    if (inc && Object.keys(inc).length) update.$inc = inc;
    const options = { new: true };
    if (session) options.session = session;
    const updated = await Model.findOneAndUpdate(filter, update, options);
    if (updated) return toPlain(updated);
  }
  const next = { ...source, ...set, updatedAt: new Date() };
  if (inc) {
    for (const [key, value] of Object.entries(inc)) next[key] = Number(next[key] || 0) + Number(value || 0);
  }
  if (typeof action.save === 'function' && !source._isPlain) {
    Object.assign(action, next);
    await action.save(session ? { session } : undefined);
    return toPlain(action);
  }
  return next;
}

function appendHistory(action, entry = {}) {
  const source = toPlain(action) || {};
  const current = asArray(source.history);
  const item = {
    at: entry.at instanceof Date ? entry.at : new Date(entry.at || Date.now()),
    by: entry.by || null,
    action: String(entry.action || 'updated').slice(0, 80),
    detail: entry.detail && typeof entry.detail === 'object' ? entry.detail : {},
  };
  return [...current, item].slice(-100);
}

function serializeAction(action) {
  const plain = toPlain(action);
  if (!plain) return null;
  return { ...plain, _id: plain._id ? String(plain._id) : null };
}

function isRetryableError(error) {
  if (!error) return true;
  if (error.retryable === false) return false;
  if (error.retryable === true) return true;
  const status = Number(error.status) || 0;
  if ([400, 401, 403, 404, 409, 422].includes(status)) return false;
  if (['VALIDATION_REQUIRED', 'SMS_CONSENT_REQUIRED', 'PRIVACY_CONSENT_REQUIRED', 'ACTION_NOT_APPROVED', 'ACTION_NOT_ROLLBACKABLE'].includes(error.code)) return false;
  return true;
}

function parseDate(value, fallback = null) {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : fallback;
}

function truncate(value, max = 500) {
  return String(value || '').trim().slice(0, max);
}

module.exports = {
  ACTION_STATUSES,
  ACTION_TIME_SAVED_MINUTES,
  ACTION_TYPES,
  DEFAULT_MODELS,
  actionError,
  appendHistory,
  asArray,
  createRecord,
  findLean,
  findOneLean,
  invalidInput,
  isRetryableError,
  isValidObjectId,
  normalizeActionType,
  normalizeNow,
  parseDate,
  requireObjectId,
  resolveModels,
  safeFindLean,
  safeFindOneLean,
  serializeAction,
  toPlain,
  truncate,
  updateActionRecord,
};
