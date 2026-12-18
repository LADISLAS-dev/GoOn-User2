const mongoose = require('mongoose');
const MeetingTranscript = require('../models/MeetingTranscript');
const encryptionService = require('./encryptionService');

const TRANSCRIPT_STATUSES = ['pending', 'processing', 'completed', 'failed'];
const EDITABLE_STATUSES = ['pending', 'processing'];
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const LANGUAGES_PATTERN = /^[a-z]{2,3}$/;

function invalidTranscript(message, status = 400, code = 'INVALID_MEETING_TRANSCRIPT') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function requireObject(input, message) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidTranscript(message);
  }
}

function normalizeObjectId(value, label) {
  const text = String(value || '').trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw invalidTranscript(`${label} est invalide.`);
  return text;
}

function normalizeConfidence(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1) {
    throw invalidTranscript('La confiance d’un segment doit être comprise entre 0 et 1.');
  }
  return number;
}

function normalizeSegment(input = {}, { encrypt = false, env = null } = {}) {
  requireObject(input, 'Le segment de transcription est invalide.');
  const speakerId = String(input.speakerId ?? '').trim().slice(0, 80);
  const startTime = Number(input.startTime);
  const endTime = input.endTime === undefined || input.endTime === null ? startTime : Number(input.endTime);
  if (!Number.isFinite(startTime) || startTime < 0) {
    throw invalidTranscript('Le temps de début du segment est invalide.');
  }
  if (!Number.isFinite(endTime) || endTime < startTime) {
    throw invalidTranscript('Le temps de fin du segment doit être supérieur ou égal au début.');
  }
  const rawText = String(input.text ?? '').trim().slice(0, 10000);
  if (!rawText) throw invalidTranscript('Le texte du segment est obligatoire.');
  const confidence = normalizeConfidence(input.confidence);

  if (encrypt) {
    const text = encryptionService.encrypt(rawText, { env: env || process.env });
    return { speakerId, startTime, endTime, text, confidence, encrypted: true };
  }
  return { speakerId, startTime, endTime, text: rawText, confidence, encrypted: false };
}

function normalizeOptionalObjectId(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw invalidTranscript(`${label} est invalide.`);
  return text;
}

function normalizeDurationValue(value, label) {
  if (value === undefined || value === null || value === '') return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw invalidTranscript(`${label} doit être un nombre positif ou nul.`);
  return number;
}

function normalizeObjectField(value, label) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw invalidTranscript(`${label} est invalide.`);
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length > 20000) return {};
    return JSON.parse(serialized);
  } catch (_) {
    throw invalidTranscript(`${label} est invalide.`);
  }
}

function normalizeTranscriptInput(input = {}) {
  requireObject(input, 'Les informations de transcription sont invalides.');
  const companyId = normalizeObjectId(input.companyId, 'Identifiant d’entreprise');
  const meetingId = normalizeObjectId(input.meetingId, 'Identifiant de réunion');
  const recordingId = normalizeOptionalObjectId(input.recordingId, 'L’enregistrement');
  const speakerMapping = normalizeObjectField(input.speakerMapping, 'La correspondance des locuteurs');
  const processingMetadata = normalizeObjectField(input.processingMetadata, 'Les métadonnées de traitement');

  const language = String(input.language || 'fr').trim().toLowerCase();
  if (!LANGUAGES_PATTERN.test(language)) throw invalidTranscript('La langue de la transcription est invalide.');

  let retentionExpiresAt = null;
  if (input.retentionDays !== undefined && input.retentionDays !== null && input.retentionDays !== '') {
    const days = Number(input.retentionDays);
    if (!Number.isInteger(days) || days < 0 || days > 3650) {
      throw invalidTranscript('La durée de rétention doit être un entier entre 0 et 3650.');
    }
    if (days > 0) {
      const now = input.now instanceof Date && Number.isFinite(input.now.getTime()) ? input.now : new Date();
      retentionExpiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    }
  }

  let metadata = {};
  if (input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata)) {
    try {
      const serialized = JSON.stringify(input.metadata);
      if (serialized.length <= 20000) metadata = JSON.parse(serialized);
    } catch (_) {
      metadata = {};
    }
  }

  return {
    companyId,
    meetingId,
    recordingId,
    language,
    provider: String(input.provider || '').trim().slice(0, 60),
    duration: normalizeDurationValue(input.duration, 'La durée audio'),
    processingTime: normalizeDurationValue(input.processingTime, 'Le temps de traitement'),
    metadata,
    speakerMapping,
    processingMetadata,
    retentionExpiresAt,
  };
}

async function createTranscript(input = {}) {
  const data = normalizeTranscriptInput(input);
  return MeetingTranscript.create({
    ...data,
    status: 'pending',
    segments: [],
    errorMessage: '',
    failedAt: null,
    completedAt: null,
  });
}

async function appendSegment({ companyId, transcriptId, segment, encrypt = false, env = null } = {}) {
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedTranscriptId = normalizeObjectId(transcriptId, 'Identifiant de transcription');
  const normalizedSegment = normalizeSegment(segment, { encrypt, env });

  const updated = await MeetingTranscript.findOneAndUpdate(
    { _id: normalizedTranscriptId, companyId: normalizedCompanyId, status: { $in: EDITABLE_STATUSES } },
    { $push: { segments: normalizedSegment }, $set: { status: 'processing' } },
    { new: true, runValidators: true }
  );
  if (!updated) {
    throw invalidTranscript('Transcription introuvable ou déjà finalisée.', 404, 'MEETING_TRANSCRIPT_NOT_FOUND');
  }
  return updated;
}

async function completeTranscript({ companyId, transcriptId, metadata = null, now = new Date() } = {}) {
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedTranscriptId = normalizeObjectId(transcriptId, 'Identifiant de transcription');
  const completedAt = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();

  const update = { $set: { status: 'completed', completedAt, errorMessage: '' } };
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    try {
      const serialized = JSON.stringify(metadata);
      if (serialized.length <= 20000) update.$set.metadata = JSON.parse(serialized);
    } catch (_) {
      // Ignore invalid metadata, keep existing value.
    }
  }

  const updated = await MeetingTranscript.findOneAndUpdate(
    { _id: normalizedTranscriptId, companyId: normalizedCompanyId, status: { $in: EDITABLE_STATUSES } },
    update,
    { new: true }
  );
  if (!updated) {
    throw invalidTranscript('Transcription introuvable ou déjà finalisée.', 404, 'MEETING_TRANSCRIPT_NOT_FOUND');
  }
  return updated;
}

async function failTranscript({ companyId, transcriptId, error = '', now = new Date() } = {}) {
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedTranscriptId = normalizeObjectId(transcriptId, 'Identifiant de transcription');
  const failedAt = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const message = String(error?.message || error || 'Transcription échouée.').slice(0, 500);

  const updated = await MeetingTranscript.findOneAndUpdate(
    { _id: normalizedTranscriptId, companyId: normalizedCompanyId, status: { $in: EDITABLE_STATUSES } },
    { $set: { status: 'failed', errorMessage: message, failedAt } },
    { new: true }
  );
  if (!updated) {
    throw invalidTranscript('Transcription introuvable ou déjà finalisée.', 404, 'MEETING_TRANSCRIPT_NOT_FOUND');
  }
  return updated;
}

async function getTranscript({ companyId, transcriptId } = {}) {
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedTranscriptId = normalizeObjectId(transcriptId, 'Identifiant de transcription');
  return MeetingTranscript.findOne({ _id: normalizedTranscriptId, companyId: normalizedCompanyId }).lean();
}

module.exports = {
  EDITABLE_STATUSES,
  TRANSCRIPT_STATUSES,
  appendSegment,
  completeTranscript,
  createTranscript,
  failTranscript,
  getTranscript,
  normalizeSegment,
  normalizeTranscriptInput,
};
