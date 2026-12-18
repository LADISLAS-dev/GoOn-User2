const MeetingAIRequestLog = require('../models/MeetingAIRequestLog');

const REQUEST_LOG_STATUSES = new Set(['success', 'failed', 'blocked']);
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function invalidRequestLog(message, status = 400, code = 'INVALID_AI_REQUEST_LOG') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizeOptionalId(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw invalidRequestLog(`${label} est invalide.`);
  return text;
}

function toNonNegative(value, label) {
  if (value === undefined || value === null || value === '') return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw invalidRequestLog(`${label} doit être un nombre positif ou nul.`);
  }
  return number;
}

function normalizeAIRequestLogInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidRequestLog('Les informations de journal IA sont invalides.');
  }
  const companyId = String(input.companyId || '').trim();
  if (!OBJECT_ID_PATTERN.test(companyId)) throw invalidRequestLog('Identifiant d’entreprise invalide.');

  const provider = String(input.provider || '').trim().toLowerCase().slice(0, 60);
  if (!provider) throw invalidRequestLog('Le fournisseur IA est obligatoire.');
  const operation = String(input.operation || '').trim().toLowerCase().slice(0, 60);
  if (!operation) throw invalidRequestLog('L’opération IA est obligatoire.');

  const status = String(input.status || 'success').trim().toLowerCase();
  if (!REQUEST_LOG_STATUSES.has(status)) throw invalidRequestLog('Le statut du journal IA est invalide.');

  return {
    companyId,
    meetingId: normalizeOptionalId(input.meetingId, 'La réunion'),
    userId: normalizeOptionalId(input.userId, 'L’utilisateur'),
    provider,
    model: String(input.model || '').trim().slice(0, 80),
    operation,
    tokensInput: toNonNegative(input.tokensInput, 'Les tokens d’entrée'),
    tokensOutput: toNonNegative(input.tokensOutput, 'Les tokens de sortie'),
    duration: toNonNegative(input.duration, 'La durée'),
    cost: toNonNegative(input.cost, 'Le coût'),
    status,
    error: String(input.error || '').trim().slice(0, 500),
  };
}

async function recordAIRequest(input = {}) {
  const data = normalizeAIRequestLogInput(input);
  return MeetingAIRequestLog.create(data);
}

async function listAIRequestLogs({ companyId, status = null, limit = 50 } = {}) {
  const normalizedCompanyId = String(companyId || '').trim();
  if (!OBJECT_ID_PATTERN.test(normalizedCompanyId)) throw invalidRequestLog('Identifiant d’entreprise invalide.');
  const filter = { companyId: normalizedCompanyId };
  if (status) {
    const normalizedStatus = String(status).trim().toLowerCase();
    if (!REQUEST_LOG_STATUSES.has(normalizedStatus)) throw invalidRequestLog('Le statut du journal IA est invalide.');
    filter.status = normalizedStatus;
  }
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return MeetingAIRequestLog.find(filter).sort({ createdAt: -1 }).limit(safeLimit).lean();
}

module.exports = {
  REQUEST_LOG_STATUSES,
  listAIRequestLogs,
  normalizeAIRequestLogInput,
  recordAIRequest,
};
