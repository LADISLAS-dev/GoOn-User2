const MeetingSpeaker = require('../models/MeetingSpeaker');

const SPEAKER_TYPES = ['unknown', 'participant', 'customer', 'employee', 'assistant'];
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function invalidSpeaker(message, status = 400, code = 'INVALID_MEETING_SPEAKER') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function requireObject(input, message = 'Les informations du locuteur sont invalides.') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalidSpeaker(message);
}

function hasOwn(input, key) {
  return Object.prototype.hasOwnProperty.call(input || {}, key);
}

function normalizeObjectId(value, label) {
  const text = String(value || '').trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw invalidSpeaker(`${label} est invalide.`);
  return text;
}

function normalizeOptionalObjectId(value, label) {
  if (value === undefined || value === null || value === '') return null;
  return normalizeObjectId(value, label);
}

function normalizeSpeakerId(value) {
  const speakerId = String(value || '').trim();
  if (!speakerId) throw invalidSpeaker('L’identifiant du locuteur est obligatoire.');
  if (speakerId.length > 80) throw invalidSpeaker('L’identifiant du locuteur est trop long.');
  return speakerId;
}

function normalizeSpeakerType(value, fallback = 'unknown') {
  if (value === undefined || value === null || value === '') return fallback;
  const type = String(value).trim().toLowerCase();
  if (!SPEAKER_TYPES.includes(type)) throw invalidSpeaker('Le type de locuteur est invalide.');
  return type;
}

function normalizeConfidence(value, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1) {
    throw invalidSpeaker('La confiance du locuteur doit être comprise entre 0 et 1.');
  }
  return number;
}

function normalizeDisplayName(value, fallback = '') {
  if (value === undefined || value === null) return fallback;
  return String(value).trim().slice(0, 160);
}

function normalizeMetadata(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw invalidSpeaker('Les métadonnées du locuteur sont invalides.');
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length > 20000) return {};
    return JSON.parse(serialized);
  } catch (_) {
    throw invalidSpeaker('Les métadonnées du locuteur sont invalides.');
  }
}

function normalizeParticipantKey(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, 40);
}

async function createSpeaker(input = {}) {
  requireObject(input);
  const companyId = normalizeObjectId(input.companyId, 'Identifiant d’entreprise');
  const meetingId = normalizeObjectId(input.meetingId, 'Identifiant de réunion');
  const speakerId = normalizeSpeakerId(input.speakerId);

  return MeetingSpeaker.create({
    companyId,
    meetingId,
    speakerId,
    displayName: normalizeDisplayName(input.displayName, ''),
    type: normalizeSpeakerType(input.type, 'unknown'),
    confidence: normalizeConfidence(input.confidence, null),
    metadata: normalizeMetadata(input.metadata),
    participantKey: normalizeParticipantKey(input.participantKey),
    participantId: normalizeOptionalObjectId(input.participantId, 'Le participant'),
  });
}

async function updateSpeaker(input = {}) {
  requireObject(input);
  const companyId = normalizeObjectId(input.companyId, 'Identifiant d’entreprise');
  const meetingId = normalizeObjectId(input.meetingId, 'Identifiant de réunion');
  const speakerId = normalizeSpeakerId(input.speakerId);

  const set = {};
  if (hasOwn(input, 'displayName')) set.displayName = normalizeDisplayName(input.displayName, '');
  if (hasOwn(input, 'type')) set.type = normalizeSpeakerType(input.type, 'unknown');
  if (hasOwn(input, 'confidence')) set.confidence = normalizeConfidence(input.confidence, null);
  if (hasOwn(input, 'metadata')) set.metadata = normalizeMetadata(input.metadata);
  if (hasOwn(input, 'participantKey')) set.participantKey = normalizeParticipantKey(input.participantKey);
  if (hasOwn(input, 'participantId')) set.participantId = normalizeOptionalObjectId(input.participantId, 'Le participant');

  if (!Object.keys(set).length) throw invalidSpeaker('Aucune modification de locuteur fournie.');

  const updated = await MeetingSpeaker.findOneAndUpdate(
    { companyId, meetingId, speakerId },
    { $set: set },
    { new: true }
  );
  if (!updated) throw invalidSpeaker('Locuteur introuvable pour cette réunion.', 404, 'MEETING_SPEAKER_NOT_FOUND');
  return updated;
}

async function assignParticipant(input = {}) {
  requireObject(input);
  const companyId = normalizeObjectId(input.companyId, 'Identifiant d’entreprise');
  const meetingId = normalizeObjectId(input.meetingId, 'Identifiant de réunion');
  const speakerId = normalizeSpeakerId(input.speakerId);

  const participantKey = hasOwn(input, 'participantKey') ? normalizeParticipantKey(input.participantKey) : '';
  const participantId = normalizeOptionalObjectId(input.participantId, 'Le participant');
  if (!participantKey && !participantId) {
    throw invalidSpeaker('Un participant (participantKey ou participantId) est requis.');
  }

  const set = {
    type: normalizeSpeakerType(input.type, 'participant'),
    participantKey,
    participantId,
  };
  const displayName = hasOwn(input, 'displayName') ? input.displayName : input.participantName;
  if (displayName !== undefined) set.displayName = normalizeDisplayName(displayName, '');

  const updated = await MeetingSpeaker.findOneAndUpdate(
    { companyId, meetingId, speakerId },
    { $set: set },
    { new: true }
  );
  if (!updated) throw invalidSpeaker('Locuteur introuvable pour cette réunion.', 404, 'MEETING_SPEAKER_NOT_FOUND');
  return updated;
}

async function listSpeakers(input = {}) {
  requireObject(input);
  const companyId = normalizeObjectId(input.companyId, 'Identifiant d’entreprise');
  const meetingId = normalizeObjectId(input.meetingId, 'Identifiant de réunion');
  const filter = { companyId, meetingId };
  if (input.type !== undefined && input.type !== null && input.type !== '') {
    filter.type = normalizeSpeakerType(input.type);
  }
  const safeLimit = Math.min(Math.max(Number(input.limit) || 100, 1), 200);
  return MeetingSpeaker.find(filter).sort({ createdAt: 1 }).limit(safeLimit).lean();
}

module.exports = {
  SPEAKER_TYPES,
  assignParticipant,
  createSpeaker,
  listSpeakers,
  updateSpeaker,
};
