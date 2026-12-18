const {
  countWords,
  extractKeywords,
  intelligenceError,
  normalizeArray,
  round,
  safeText,
  splitSentences,
  wordList,
} = require('./utils');

const FILLER_PATTERNS = [
  /\b(?:euh+|heu+|hum+|hmm+|ben+|bah+|ah+|oh+|mm+|mouais)\b[,.]?/gi,
  /\b(?:tu vois|vous voyez|enfin bref|bref|voilà quoi|quoi qu'il en soit)\b[,.]?/gi,
];

const LANGUAGE_HINTS = {
  fr: ['le', 'la', 'les', 'des', 'nous', 'vous', 'avec', 'pour', 'dans', 'est', 'sont', 'réunion', 'client', 'projet', 'décision', 'merci'],
  en: ['the', 'and', 'with', 'for', 'this', 'that', 'we', 'you', 'meeting', 'client', 'project', 'decision', 'thanks', 'will'],
  es: ['el', 'la', 'los', 'las', 'con', 'para', 'reunión', 'cliente', 'proyecto', 'decisión', 'gracias', 'vamos'],
  de: ['der', 'die', 'das', 'mit', 'für', 'besprechung', 'kunde', 'projekt', 'entscheidung', 'danke', 'wir'],
  pt: ['reunião', 'cliente', 'projeto', 'decisão', 'obrigado', 'vamos', 'com', 'para'],
  it: ['riunione', 'cliente', 'progetto', 'decisione', 'grazie', 'con', 'per', 'siamo'],
};

function cleanSegmentText(raw) {
  let text = String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let removed = 0;
  for (const pattern of FILLER_PATTERNS) {
    text = text.replace(pattern, () => {
      removed += 1;
      return ' ';
    });
  }
  text = text
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,.;:!?])(?=[^\s,.;:!?])/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return { text: '', removed };
  // Basic punctuation normalization: uppercase sentence starts and add a final period.
  text = text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => {
      const trimmed = sentence.trim();
      if (!trimmed) return '';
      const upper = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
      return /[.!?…]$/.test(upper) ? upper : `${upper}.`;
    })
    .filter(Boolean)
    .join(' ');
  return { text, removed };
}

function detectLanguageFromText(text, fallback = 'fr') {
  const tokens = wordList(text);
  if (!tokens.length) return fallback;
  const scores = {};
  for (const [language, hints] of Object.entries(LANGUAGE_HINTS)) {
    scores[language] = 0;
  }
  for (const token of tokens) {
    for (const [language, hints] of Object.entries(LANGUAGE_HINTS)) {
      if (hints.includes(token)) scores[language] += 1;
    }
  }
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (!sorted[0] || sorted[0][1] === 0) return fallback || 'fr';
  return sorted[0][0];
}

function buildSpeakerNames({ speakers = [], participants = [] } = {}) {
  const byParticipantKey = new Map();
  for (const participant of normalizeArray(participants)) {
    const key = String(participant?.participantKey || '').trim();
    const name = safeText(participant?.name || participant?.displayName || '', 120);
    if (key && name) byParticipantKey.set(key, name);
  }
  const mapping = {};
  const isAnonymousLabel = (value) => !value || /^(?:speaker|intervenant)[\s_-]?\d+$/i.test(String(value).trim());
  for (const speaker of normalizeArray(speakers)) {
    if (!speaker || !speaker.speakerId) continue;
    const speakerId = String(speaker.speakerId).trim();
    let name = safeText(speaker.displayName || '', 120);
    if (isAnonymousLabel(name) && speaker.participantKey) {
      name = byParticipantKey.get(String(speaker.participantKey).trim()) || name;
    }
    if (isAnonymousLabel(name) && speaker.metadata?.displayName) {
      name = safeText(speaker.metadata.displayName, 120);
    }
    if (isAnonymousLabel(name) && speaker.participantId) {
      const participant = normalizeArray(participants).find((item) => String(item?._id || '') === String(speaker.participantId));
      if (participant?.name) name = safeText(participant.name, 120);
    }
    if (!isAnonymousLabel(name)) mapping[speakerId] = name;
  }
  // Known participant names can be used to resolve anonymous speaker labels in text.
  const participantNames = [...new Set([...byParticipantKey.values()])].slice(0, 50);
  return { speakerNames: mapping, participantNames };
}

function applySpeakerCorrections(text, speakerName, participantNames) {
  let result = text;
  if (speakerName && /^speaker_\d+$/i.test(speakerName)) {
    result = result.replace(new RegExp(`\\b${speakerName}\\b`, 'gi'), 'Intervenant');
  }
  // Normalize participant names written in lowercase ("jean" -> "Jean") when unambiguous.
  for (const name of participantNames) {
    if (!name || name.length < 2) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), name);
  }
  return result;
}

function normalizeRawSegments(rawSegments = []) {
  const segments = [];
  for (const segment of normalizeArray(rawSegments)) {
    if (!segment || typeof segment !== 'object') continue;
    const startTime = Number(segment.startTime);
    const endTime = segment.endTime === undefined || segment.endTime === null ? startTime : Number(segment.endTime);
    if (!Number.isFinite(startTime) || startTime < 0) continue;
    const safeStart = round(startTime, 3);
    const safeEnd = Number.isFinite(endTime) && endTime >= safeStart ? round(endTime, 3) : safeStart;
    const { text, removed } = cleanSegmentText(segment.text);
    segments.push({
      speakerId: safeText(segment.speakerId || '', 80),
      startTime: safeStart,
      endTime: safeEnd,
      text,
      confidence: segment.confidence === undefined || segment.confidence === null ? null : Number(segment.confidence),
      removed,
      originalIndex: segments.length,
    });
  }
  return segments;
}

// Merges adjacent segments from the same speaker when the gap is small and the text stays bounded.
function mergeAdjacentSegments(segments, { maxGapSec = 1.5, maxChars = 600, maxDurationSec = 45 } = {}) {
  const merged = [];
  let mergedCount = 0;
  for (const segment of segments) {
    if (!segment.text) continue;
    const target = merged[merged.length - 1];
    const gap = target ? segment.startTime - target.endTime : Infinity;
    const combinedLength = target ? target.text.length + segment.text.length + 1 : Infinity;
    const combinedDuration = target ? segment.endTime - target.startTime : Infinity;
    if (
      target
      && target.speakerId === segment.speakerId
      && gap <= maxGapSec
      && gap >= -0.05
      && combinedLength <= maxChars
      && combinedDuration <= maxDurationSec
    ) {
      target.text = `${target.text} ${segment.text}`.replace(/\s+/g, ' ').trim();
      target.endTime = Math.max(target.endTime, segment.endTime);
      target.confidence = target.confidence === null
        ? segment.confidence
        : (segment.confidence === null ? target.confidence : round((target.confidence + segment.confidence) / 2, 3));
      mergedCount += 1;
    } else {
      merged.push({ ...segment });
    }
  }
  return {
    segments: merged.map((segment, index) => ({
      index,
      speakerId: segment.speakerId,
      speakerName: segment.speakerName || segment.speakerId || 'Intervenant',
      startTime: segment.startTime,
      endTime: segment.endTime,
      text: segment.text,
      confidence: segment.confidence,
    })),
    segmentsMerged: mergedCount,
  };
}

// Splits the cleaned transcript into topic windows using silence gaps and keyword shifts.
function detectTopics(segments, { maxWindowSec = 120, keywordLimit = 6 } = {}) {
  if (!segments.length) return [];
  const windows = [];
  let current = [];
  let currentStart = segments[0].startTime;
  let lastEnd = segments[0].endTime;
  for (const segment of segments) {
    const gap = segment.startTime - lastEnd;
    const tooLong = segment.endTime - currentStart > maxWindowSec;
    if (current.length && (gap > 30 || tooLong)) {
      windows.push(current);
      current = [];
      currentStart = segment.startTime;
    }
    if (!current.length) currentStart = segment.startTime;
    current.push(segment);
    lastEnd = Math.max(lastEnd, segment.endTime);
  }
  if (current.length) windows.push(current);

  return windows.map((window, index) => {
    const text = window.map((segment) => segment.text).join(' ');
    const keywords = extractKeywords(text, keywordLimit);
    const firstSentence = splitSentences(text)[0] || text;
    const title = keywords.length
      ? keywords.slice(0, 3).join(', ')
      : safeText(firstSentence, 60) || `Sujet ${index + 1}`;
    return {
      topicId: `topic_${index + 1}`,
      title,
      keywords,
      startTime: window[0]?.startTime ?? 0,
      endTime: window[window.length - 1]?.endTime ?? 0,
      segmentCount: window.length,
      text: safeText(text, 2000),
    };
  });
}

// Builds an enriched transcript view. The original MeetingTranscript is never modified.
function preprocessTranscript(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw intelligenceError('Les données de transcription sont invalides.');
  }
  const rawSegments = normalizeArray(input.segments);
  const speakerInfo = buildSpeakerNames({
    speakers: input.speakers || [],
    participants: input.participants || [],
  });
  const cleanedSegments = normalizeRawSegments(rawSegments).map((segment) => {
    const speakerName = speakerInfo.speakerNames[segment.speakerId]
      || (segment.speakerId ? segment.speakerId : 'Intervenant');
    return {
      ...segment,
      speakerName,
      text: applySpeakerCorrections(segment.text, segment.speakerId, speakerInfo.participantNames),
    };
  });
  const noiseRemoved = cleanedSegments.reduce((sum, segment) => sum + segment.removed, 0);
  const { segments, segmentsMerged } = mergeAdjacentSegments(
    cleanedSegments.map(({ removed, originalIndex, ...rest }) => rest),
    {
      maxGapSec: Number(input.maxGapSec) || 1.5,
      maxChars: Number(input.maxChars) || 600,
      maxDurationSec: Number(input.maxDurationSec) || 45,
    }
  );
  const cleanedText = segments.map((segment) => segment.text).join(' ').trim();
  const defaultLanguage = safeText(input.language || input.fallbackLanguage || 'fr', 8).toLowerCase() || 'fr';
  const language = detectLanguageFromText(cleanedText, defaultLanguage);
  const languages = [...new Set([defaultLanguage, language].filter(Boolean))];
  const topics = detectTopics(segments);

  return {
    language,
    languages,
    cleanedText: safeText(cleanedText, 200000),
    segments,
    topics,
    speakerNames: speakerInfo.speakerNames,
    participantNames: speakerInfo.participantNames,
    originalSegmentCount: rawSegments.length,
    segmentsMerged,
    noiseRemoved,
    wordCount: countWords(cleanedText),
    processedAt: (input.now instanceof Date ? input.now : new Date()).toISOString(),
  };
}

module.exports = {
  cleanSegmentText,
  detectLanguageFromText,
  detectTopics,
  mergeAdjacentSegments,
  preprocessTranscript,
  buildSpeakerNames,
};
