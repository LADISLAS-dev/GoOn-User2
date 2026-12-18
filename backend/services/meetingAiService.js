const crypto = require('crypto');
const {
  AI_PRIVACY_MODES,
  PROFILE_KEYS,
  normalizeCustomConfig,
  normalizeProviderList,
} = require('./privacy/privacyProfiles');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const SESSION_KINDS = new Set(['in_person', 'call', 'online_goon', 'other']);
const OBJECTIVES_SOURCES = new Set(['', 'user', 'dictated', 'ai_suggested']);
const CONSENT_METHODS = new Set(['explicit_confirmation', 'verbal_on_recording', 'written']);
const DEFAULT_RETENTION_DAYS = 30;
const MAX_RETENTION_DAYS = 3650;
const DEFAULT_MONTHLY_MINUTES_LIMIT = 600;
const PROVIDER_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const MIN_TEMPERATURE = 0;
const MAX_TEMPERATURE = 2;
const MIN_MAX_TOKENS = 64;
const MAX_MAX_TOKENS = 32000;
const DAY_MS = 24 * 60 * 60 * 1000;

function invalid(message, status = 400, code = '') {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

function hasOwn(input, key) {
  return Object.prototype.hasOwnProperty.call(input || {}, key);
}

function requireObject(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid('Les informations de la réunion sont invalides.');
  }
}

function normalizeOptionalId(value, label) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (!OBJECT_ID_PATTERN.test(text)) throw invalid(`${label} est invalide.`);
  return text;
}

function normalizeOptionalDate(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw invalid(`${label} est invalide.`);
  return date;
}

function normalizeRetentionDays(value, label) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(number) || number < 0 || number > MAX_RETENTION_DAYS) {
    throw invalid(`${label} doit être un entier entre 0 et ${MAX_RETENTION_DAYS}.`);
  }
  return number;
}

function normalizeSessionField(field, value) {
  switch (field) {
    case 'title':
      return String(value || '').trim().slice(0, 160);
    case 'kind': {
      const kind = String(value || 'in_person').trim().toLowerCase();
      if (!SESSION_KINDS.has(kind)) throw invalid('Le type de réunion est invalide.');
      return kind;
    }
    case 'language': {
      const language = String(value || '').trim().toLowerCase();
      if (!language) return 'fr';
      if (!/^[a-z]{2,3}$/.test(language)) throw invalid('La langue de la réunion est invalide.');
      return language;
    }
    case 'objectives':
      return String(value || '').trim().slice(0, 2000);
    case 'objectivesSource': {
      const source = String(value || '').trim().toLowerCase();
      if (!OBJECTIVES_SOURCES.has(source)) throw invalid('L’origine des objectifs est invalide.');
      return source;
    }
    case 'appointmentId':
      return normalizeOptionalId(value, 'Le rendez-vous');
    case 'customerId':
      return normalizeOptionalId(value, 'Le client');
    case 'scheduledAt':
      return normalizeOptionalDate(value, 'La date planifiée');
    case 'retentionDays':
      return normalizeRetentionDays(value, 'La durée de conservation');
    case 'recordingRetentionDays':
      return normalizeRetentionDays(value, 'La durée de conservation audio');
    case 'providerPolicy': {
      const policy = String(value || '').trim().slice(0, 60);
      return policy || 'default';
    }
    case 'privacyProfileKey': {
      const key = String(value || '').trim().toLowerCase();
      if (!key) return '';
      if (!PROFILE_KEYS.includes(key)) throw invalid('Le profil de confidentialité est invalide.');
      return key;
    }
    case 'aiPrivacyMode': {
      const mode = String(value || '').trim().toLowerCase();
      if (!mode) return '';
      if (!AI_PRIVACY_MODES.includes(mode)) throw invalid('Le mode de confidentialité IA est invalide.');
      return mode;
    }
    case 'allowedAiProviders':
      return normalizeProviderList(value, []);
    case 'privacyCustomConfig': {
      if (value === null || value === undefined) return {};
      if (typeof value !== 'object' || Array.isArray(value)) {
        throw invalid('La configuration personnalisée de confidentialité est invalide.');
      }
      return normalizeCustomConfig(value);
    }
    default:
      throw invalid('Champ de réunion non autorisé.');
  }
}

function normalizeMeetingSessionInput(input = {}, { partial = false, defaults = {} } = {}) {
  requireObject(input);
  const retentionDefault = defaults.retentionDays ?? DEFAULT_RETENTION_DAYS;
  const recordingDefault = defaults.recordingRetentionDays ?? DEFAULT_RETENTION_DAYS;
  const fields = [
    'title', 'kind', 'language', 'objectives', 'objectivesSource',
    'appointmentId', 'customerId', 'scheduledAt',
    'retentionDays', 'recordingRetentionDays', 'providerPolicy',
    'privacyProfileKey', 'aiPrivacyMode', 'allowedAiProviders', 'privacyCustomConfig',
  ];

  const normalized = {};
  for (const field of fields) {
    if (partial) {
      if (!hasOwn(input, field) || input[field] === undefined) continue;
    }
    let value = input[field];
    if (!partial) {
      if (value === undefined && field === 'retentionDays') value = retentionDefault;
      if (value === undefined && field === 'recordingRetentionDays') value = recordingDefault;
      if (value === undefined && field === 'kind') value = 'in_person';
      if (value === undefined && field === 'language') value = 'fr';
      if (value === undefined && field === 'providerPolicy') value = 'default';
      if (value === undefined && field === 'allowedAiProviders') value = [];
      if (value === undefined && field === 'privacyCustomConfig') value = {};
      if (value === undefined) value = field === 'appointmentId' || field === 'customerId' || field === 'scheduledAt' ? null : '';
    }
    normalized[field] = normalizeSessionField(field, value);
  }
  return normalized;
}

function normalizeProviderName(value, label) {
  const provider = String(value || '').trim().toLowerCase();
  if (!provider) return '';
  if (!PROVIDER_PATTERN.test(provider)) throw invalid(`${label} est invalide.`);
  return provider;
}

function normalizeModelName(value) {
  return String(value || '').trim().slice(0, 80);
}

function normalizeTemperature(value) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number) || number < MIN_TEMPERATURE || number > MAX_TEMPERATURE) {
    throw invalid(`La température doit être un nombre entre ${MIN_TEMPERATURE} et ${MAX_TEMPERATURE}.`);
  }
  return Math.round(number * 100) / 100;
}

function normalizeMaxTokens(value) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(number) || number < MIN_MAX_TOKENS || number > MAX_MAX_TOKENS) {
    throw invalid(`maxTokens doit être un entier entre ${MIN_MAX_TOKENS} et ${MAX_MAX_TOKENS}.`);
  }
  return number;
}

function normalizeMeetingSettingsInput(input = {}) {
  requireObject(input);
  const normalized = {};
  for (const field of ['suggestionsEnabled', 'coachEnabled', 'automationEnabled', 'crmAutoApply']) {
    if (!hasOwn(input, field) || input[field] === undefined) continue;
    if (typeof input[field] !== 'boolean') throw invalid('Les options de réunion doivent être des booléens.');
    normalized[field] = input[field];
  }
  for (const field of ['retentionDays', 'recordingRetentionDays']) {
    if (!hasOwn(input, field) || input[field] === undefined) continue;
    const label = field === 'retentionDays' ? 'La durée de conservation' : 'La durée de conservation audio';
    normalized[field] = normalizeRetentionDays(input[field], label);
  }
  if (hasOwn(input, 'providerPolicy') && input.providerPolicy !== undefined) {
    normalized.providerPolicy = String(input.providerPolicy || '').trim().slice(0, 60) || 'default';
  }
  if (hasOwn(input, 'provider') && input.provider !== undefined) {
    normalized.provider = normalizeProviderName(input.provider, 'Le fournisseur IA');
  }
  if (hasOwn(input, 'model') && input.model !== undefined) {
    normalized.model = normalizeModelName(input.model);
  }
  if (hasOwn(input, 'fallbackProvider') && input.fallbackProvider !== undefined) {
    normalized.fallbackProvider = normalizeProviderName(input.fallbackProvider, 'Le fournisseur IA de secours');
  }
  if (hasOwn(input, 'fallbackModel') && input.fallbackModel !== undefined) {
    normalized.fallbackModel = normalizeModelName(input.fallbackModel);
  }
  if (hasOwn(input, 'temperature') && input.temperature !== undefined) {
    normalized.temperature = normalizeTemperature(input.temperature);
  }
  if (hasOwn(input, 'maxTokens') && input.maxTokens !== undefined) {
    normalized.maxTokens = normalizeMaxTokens(input.maxTokens);
  }
  if (hasOwn(input, 'language') && input.language !== undefined) {
    const language = String(input.language || '').trim().toLowerCase();
    if (language && !/^[a-z]{2,3}$/.test(language)) throw invalid('La langue de l’IA est invalide.');
    normalized.language = language;
  }
  for (const field of ['privacyProfileKey', 'aiPrivacyMode', 'allowedAiProviders', 'privacyCustomConfig']) {
    if (!hasOwn(input, field) || input[field] === undefined) continue;
    normalized[field] = normalizeSessionField(field, input[field]);
  }
  return normalized;
}

function hashConsentText(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function normalizeConsentInput(input = {}) {
  requireObject(input);
  const participantKey = String(input.participantKey || '').trim().slice(0, 40);
  if (!participantKey) throw invalid('L’identifiant du participant est obligatoire.');
  const participantName = String(input.participantName || '').trim().slice(0, 160);
  const consentVersion = String(input.consentVersion || '').trim().slice(0, 20);
  if (!consentVersion) throw invalid('La version du consentement est obligatoire.');
  const method = String(input.method || 'explicit_confirmation').trim().toLowerCase();
  if (!CONSENT_METHODS.has(method)) throw invalid('La méthode de consentement est invalide.');
  const consentText = typeof input.consentText === 'string' ? input.consentText.slice(0, 4000) : '';
  const consentTextHash = hashConsentText(consentText || consentVersion);
  return { participantKey, participantName, consentVersion, consentTextHash, method };
}

function hashIp(ip) {
  const value = String(ip || '').trim();
  if (!value) return '';
  const salt = String(process.env.MEETINGS_IP_SALT || 'goon-meetings-ip-salt');
  return crypto.createHash('sha256').update(`${salt}:${value}`).digest('hex');
}

// 0 means "keep until an explicit deletion request"; a positive value enables the TTL index.
function computeRetentionExpiry(days, from = new Date()) {
  const number = Number(days);
  if (!Number.isFinite(number) || number <= 0) return null;
  const base = from instanceof Date ? from : new Date(from);
  if (!Number.isFinite(base.getTime())) return null;
  return new Date(base.getTime() + number * DAY_MS);
}

function getPeriodKey(date = new Date()) {
  const base = date instanceof Date ? date : new Date(date);
  const year = base.getUTCFullYear();
  const month = String(base.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function getMonthlyMinutesLimit() {
  const configured = Number(process.env.MEETINGS_MONTHLY_MINUTES_LIMIT);
  return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : DEFAULT_MONTHLY_MINUTES_LIMIT;
}

function stateConflict(message) {
  return invalid(message, 409, 'SESSION_STATE_CONFLICT');
}

function startSession(session, now = new Date()) {
  if (!['scheduled', 'consent_pending'].includes(session.status)) {
    throw stateConflict('La séance ne peut pas être démarrée dans son état actuel.');
  }
  session.status = 'recording';
  session.startedAt = now;
  session.pausedAt = null;
  session.pausedSec = 0;
  return session;
}

function pauseSession(session, now = new Date()) {
  if (session.status !== 'recording') {
    throw stateConflict('La séance ne peut pas être mise en pause dans son état actuel.');
  }
  session.status = 'paused';
  session.pausedAt = now;
  return session;
}

function resumeSession(session, now = new Date()) {
  if (session.status !== 'paused') {
    throw stateConflict('La séance ne peut pas être reprise dans son état actuel.');
  }
  const pausedAt = session.pausedAt ? new Date(session.pausedAt) : now;
  session.pausedSec = Number(session.pausedSec || 0) + Math.max(0, Math.round((now.getTime() - pausedAt.getTime()) / 1000));
  session.pausedAt = null;
  session.status = 'recording';
  return session;
}

function stopSession(session, now = new Date()) {
  if (!['recording', 'paused'].includes(session.status)) {
    throw stateConflict('La séance ne peut pas être arrêtée dans son état actuel.');
  }
  let pausedSec = Number(session.pausedSec || 0);
  if (session.status === 'paused' && session.pausedAt) {
    pausedSec += Math.max(0, Math.round((now.getTime() - new Date(session.pausedAt).getTime()) / 1000));
  }
  const startedAt = session.startedAt ? new Date(session.startedAt) : now;
  const totalSec = Math.max(0, Math.round((now.getTime() - startedAt.getTime()) / 1000));
  session.pausedSec = pausedSec;
  session.durationSec = Math.max(0, totalSec - pausedSec);
  session.status = 'processing';
  session.endedAt = now;
  session.pausedAt = null;
  return session;
}

function sanitizeConsent(consent) {
  if (!consent) return null;
  const data = typeof consent.toObject === 'function' ? consent.toObject() : { ...consent };
  delete data.ipHash;
  return data;
}

function buildBriefV1({ customer = null, tasks = [], documents = [], sessions = [], invoices = [], now = new Date() } = {}) {
  const soonLimit = now.getTime() + 2 * DAY_MS;
  const reminders = [];

  for (const task of tasks) {
    const dueAt = task?.dueAt ? new Date(task.dueAt) : null;
    const urgentPriority = ['high', 'urgent'].includes(String(task?.priority || '').toLowerCase());
    const dueSoon = dueAt && Number.isFinite(dueAt.getTime()) && dueAt.getTime() <= soonLimit;
    if (!urgentPriority && !dueSoon) continue;
    reminders.push({
      type: 'task_due',
      refId: String(task._id || ''),
      text: String(task.title || '').slice(0, 160),
      dueAt: dueAt && Number.isFinite(dueAt.getTime()) ? dueAt.toISOString() : null,
      priority: String(task.priority || 'normal'),
    });
  }

  for (const invoice of invoices) {
    const dueAt = invoice?.dueAt ? new Date(invoice.dueAt) : null;
    const totalMinor = Number(invoice?.totalMinor || 0);
    const paidMinor = Number(invoice?.paidMinor || 0);
    reminders.push({
      type: 'invoice_open',
      refId: String(invoice._id || ''),
      text: `Facture ${String(invoice.invoiceNumber || '').trim() || 'en attente'} à relancer`,
      dueAt: dueAt && Number.isFinite(dueAt.getTime()) ? dueAt.toISOString() : null,
      balanceMinor: Math.max(0, totalMinor - paidMinor),
      currency: String(invoice.currency || ''),
    });
  }

  reminders.sort((first, second) => {
    if (!first.dueAt && !second.dueAt) return 0;
    if (!first.dueAt) return 1;
    if (!second.dueAt) return -1;
    return new Date(first.dueAt) - new Date(second.dueAt);
  });

  return {
    customer,
    openTasks: tasks,
    documents,
    recentMeetings: sessions,
    openInvoices: invoices,
    reminders: reminders.slice(0, 12),
    generatedAt: now.toISOString(),
  };
}

module.exports = {
  CONSENT_METHODS,
  DEFAULT_MONTHLY_MINUTES_LIMIT,
  DEFAULT_RETENTION_DAYS,
  SESSION_KINDS,
  buildBriefV1,
  computeRetentionExpiry,
  getMonthlyMinutesLimit,
  getPeriodKey,
  hashConsentText,
  hashIp,
  normalizeConsentInput,
  normalizeMeetingSessionInput,
  normalizeMeetingSettingsInput,
  pauseSession,
  resumeSession,
  sanitizeConsent,
  startSession,
  stopSession,
};
