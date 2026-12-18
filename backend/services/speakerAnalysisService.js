const MeetingSpeaker = require('../models/MeetingSpeaker');
const MeetingParticipant = require('../models/MeetingParticipant');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const MAX_SEGMENTS = 5000;

function invalidSpeakerAnalysis(message, status = 400, code = 'INVALID_SPEAKER_ANALYSIS') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function requireObject(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidSpeakerAnalysis('Les données d’analyse des locuteurs sont invalides.');
  }
}

function normalizeObjectId(value, label) {
  const text = String(value || '').trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw invalidSpeakerAnalysis(`${label} est invalide.`);
  return text;
}

function normalizeSegments(segments = []) {
  if (!Array.isArray(segments)) throw invalidSpeakerAnalysis('Les segments doivent être une liste.');
  if (segments.length > MAX_SEGMENTS) throw invalidSpeakerAnalysis('Trop de segments pour l’analyse des locuteurs.');
  return segments
    .filter((segment) => segment && typeof segment === 'object')
    .map((segment) => ({
      speakerId: String(segment.speakerId ?? '').trim().slice(0, 80),
      startTime: Number.isFinite(Number(segment.startTime)) ? Number(segment.startTime) : 0,
      endTime: Number.isFinite(Number(segment.endTime)) ? Number(segment.endTime) : 0,
      text: String(segment.text ?? '').trim().slice(0, 10000),
      confidence: segment.confidence === undefined || segment.confidence === null || !Number.isFinite(Number(segment.confidence))
        ? null
        : Math.min(1, Math.max(0, Number(segment.confidence))),
    }));
}

// Detect distinct speakers from STT segments and upsert MeetingSpeaker entries (tenant scoped).
async function detectSpeakers(input = {}) {
  requireObject(input);
  const { companyId, meetingId, segments = [], session = null } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedMeetingId = normalizeObjectId(meetingId, 'Identifiant de réunion');
  const normalizedSegments = normalizeSegments(segments);

  const stats = new Map();
  for (const segment of normalizedSegments) {
    if (!segment.speakerId) continue;
    const current = stats.get(segment.speakerId) || { speakerId: segment.speakerId, segmentCount: 0, confidenceSum: 0, confidenceCount: 0 };
    current.segmentCount += 1;
    if (segment.confidence !== null) {
      current.confidenceSum += segment.confidence;
      current.confidenceCount += 1;
    }
    stats.set(segment.speakerId, current);
  }

  const speakers = [];
  for (const stat of stats.values()) {
    const confidence = stat.confidenceCount > 0
      ? Math.round((stat.confidenceSum / stat.confidenceCount) * 1000) / 1000
      : null;
    const options = { upsert: true, new: true, setDefaultsOnInsert: true };
    if (session) options.session = session;
    const speaker = await MeetingSpeaker.findOneAndUpdate(
      { companyId: normalizedCompanyId, meetingId: normalizedMeetingId, speakerId: stat.speakerId },
      {
        $set: {
          confidence,
          'metadata.source': 'stt',
          'metadata.segmentCount': stat.segmentCount,
        },
        $setOnInsert: {
          companyId: normalizedCompanyId,
          meetingId: normalizedMeetingId,
          speakerId: stat.speakerId,
          displayName: stat.speakerId,
          type: 'unknown',
        },
      },
      options
    );
    speakers.push(speaker);
  }
  return speakers;
}

// Replace speaker labels with participant keys using a speakerMapping (no biometric recognition).
function assignSegments({ segments = [], speakerMapping = {} } = {}) {
  const normalizedSegments = normalizeSegments(segments);
  const mapping = speakerMapping && typeof speakerMapping === 'object' && !Array.isArray(speakerMapping)
    ? speakerMapping
    : {};
  return normalizedSegments.map((segment) => {
    const mapped = segment.speakerId ? mapping[segment.speakerId] : null;
    let speakerId = segment.speakerId;
    if (typeof mapped === 'string' && mapped.trim()) speakerId = mapped.trim().slice(0, 80);
    else if (mapped && typeof mapped === 'object' && typeof mapped.participantKey === 'string' && mapped.participantKey.trim()) {
      speakerId = mapped.participantKey.trim().slice(0, 80);
    }
    return { ...segment, speakerId };
  });
}

// Map detected speakers to MeetingParticipant entries by explicit key or display name.
async function mapParticipants(input = {}) {
  requireObject(input);
  const { companyId, meetingId, speakers = null, participants = null, apply = true } = input;
  const normalizedCompanyId = normalizeObjectId(companyId, 'Identifiant d’entreprise');
  const normalizedMeetingId = normalizeObjectId(meetingId, 'Identifiant de réunion');

  const speakerList = Array.isArray(speakers)
    ? speakers
    : await MeetingSpeaker.find({ companyId: normalizedCompanyId, meetingId: normalizedMeetingId }).lean();
  const participantList = Array.isArray(participants)
    ? participants
    : await MeetingParticipant.find({ companyId: normalizedCompanyId, meetingId: normalizedMeetingId, isActive: { $ne: false } }).lean();

  const byKey = new Map();
  const byName = new Map();
  for (const participant of participantList || []) {
    if (!participant) continue;
    const key = String(participant.participantKey || '').trim();
    const name = String(participant.name || '').trim().toLowerCase();
    if (key) byKey.set(key, participant);
    if (name) byName.set(name, participant);
  }

  const speakerMapping = {};
  const assigned = [];
  for (const speaker of speakerList || []) {
    if (!speaker) continue;
    const speakerId = String(speaker.speakerId || '').trim();
    if (!speakerId) continue;
    const displayName = String(speaker.displayName || '').trim().toLowerCase();
    let participant = speaker.participantKey ? byKey.get(String(speaker.participantKey).trim()) : null;
    if (!participant && speaker.participantId) {
      participant = (participantList || []).find((item) => String(item._id || '') === String(speaker.participantId)) || null;
    }
    if (!participant && displayName) participant = byName.get(displayName) || null;
    if (!participant) continue;
    const participantKey = String(participant.participantKey || '').trim();
    if (!participantKey) continue;
    speakerMapping[speakerId] = participantKey;
    assigned.push({ speakerId, participantKey });
    if (apply && typeof MeetingSpeaker.updateOne === 'function') {
      await MeetingSpeaker.updateOne(
        { companyId: normalizedCompanyId, meetingId: normalizedMeetingId, speakerId },
        {
          $set: {
            participantKey,
            participantId: participant._id || null,
            displayName: String(participant.name || speaker.displayName || speakerId).slice(0, 160),
            type: speaker.type && speaker.type !== 'unknown' ? speaker.type : 'participant',
          },
        }
      );
    }
  }

  return { speakerMapping, assigned };
}

module.exports = {
  assignSegments,
  detectSpeakers,
  mapParticipants,
  normalizeSegments,
};
