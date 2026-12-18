const crypto = require('crypto');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const STOPWORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'au', 'aux', 'et', 'ou', 'mais', 'donc', 'or', 'ni', 'car',
  'que', 'qui', 'quoi', 'dont', 'où', 'quand', 'comment', 'pourquoi', 'ce', 'cet', 'cette', 'ces', 'son', 'sa', 'ses',
  'leur', 'leurs', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'notre', 'nos', 'votre', 'vos', 'je', 'tu', 'il', 'elle',
  'on', 'nous', 'vous', 'ils', 'elles', 'me', 'te', 'se', 'lui', 'leur', 'y', 'en', 'à', 'dans', 'sur', 'sous', 'avec',
  'sans', 'pour', 'par', 'plus', 'moins', 'très', 'bien', 'tout', 'tous', 'toute', 'toutes', 'aussi', 'alors', 'ici',
  'là', 'cela', 'ça', 'être', 'avoir', 'fait', 'faire', 'dit', 'comme', 'mais', 'est', 'sont', 'été', 'sera', 'seront',
  'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'without', 'from', 'by', 'is',
  'are', 'was', 'were', 'be', 'been', 'this', 'that', 'these', 'those', 'it', 'its', 'we', 'you', 'they', 'he', 'she',
  'i', 'not', 'no', 'yes', 'as', 'if', 'then', 'so', 'very', 'more', 'less', 'will', 'would', 'can', 'could', 'should',
]);

function intelligenceError(message, status = 400, code = 'INVALID_MEETING_INTELLIGENCE') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function isValidObjectId(value) {
  return OBJECT_ID_PATTERN.test(String(value || '').trim());
}

function normalizeObjectId(value, label, { optional = false } = {}) {
  if (optional && (value === undefined || value === null || value === '')) return null;
  const text = String(value || '').trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw intelligenceError(`${label} est invalide.`);
  return text;
}

function normalizeNow(value) {
  const date = value instanceof Date ? value : (value ? new Date(value) : new Date());
  if (!Number.isFinite(date.getTime())) throw intelligenceError('La date est invalide.');
  return date;
}

function clampUnit(value, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(1, Math.max(0, Math.round(number * 1000) / 1000));
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
}

function safeText(value, maxLength = 10000) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function hashId(prefix, value) {
  const digest = crypto.createHash('sha1').update(String(value || ''), 'utf8').digest('hex').slice(0, 16);
  return `${prefix}_${digest}`;
}

function wordList(text) {
  return String(text || '').toLowerCase().match(/[a-zàâçéèêëîïôûùüÿñæœ0-9'-]{2,}/gi) || [];
}

function countWords(text) {
  return wordList(text).length;
}

function extractKeywords(text, limit = 5) {
  const counts = new Map();
  for (const word of wordList(text)) {
    if (STOPWORDS.has(word) || word.length < 3) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => (b[1] === a[1] ? a[0].localeCompare(b[0]) : b[1] - a[1]))
    .slice(0, limit)
    .map(([word]) => word);
}

function splitSentences(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+|\s*[•·]\s*/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 1);
}

function normalizeArray(value) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null) return [];
  return [value];
}

function parseJsonValue(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'object') {
    if (typeof raw.text === 'string' && Object.keys(raw).length === 1) return parseJsonValue(raw.text);
    if (typeof raw.content === 'string' && Object.keys(raw).length === 1) return parseJsonValue(raw.content);
    return raw;
  }
  const text = String(raw).trim();
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  try {
    return JSON.parse(candidate);
  } catch (_) {
    const start = candidate.search(/[[{]/);
    const end = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch (__) {
        return null;
      }
    }
    return null;
  }
}

function normalizeSummaryText(value, maxLength = 12000) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.trim().slice(0, maxLength);
  if (typeof value === 'object') {
    if (typeof value.text === 'string') return value.text.trim().slice(0, maxLength);
    if (typeof value.content === 'string') return value.content.trim().slice(0, maxLength);
    if (typeof value.summary === 'string') return value.summary.trim().slice(0, maxLength);
    try {
      return JSON.stringify(value).slice(0, maxLength);
    } catch (_) {
      return '';
    }
  }
  return String(value).slice(0, maxLength);
}

function normalizeActiveSpeakerBuckets() {
  return new Map();
}

module.exports = {
  OBJECT_ID_PATTERN,
  STOPWORDS,
  clampUnit,
  countWords,
  extractKeywords,
  hashId,
  intelligenceError,
  isValidObjectId,
  normalizeActiveSpeakerBuckets,
  normalizeArray,
  normalizeNow,
  normalizeObjectId,
  normalizeSummaryText,
  parseJsonValue,
  round,
  safeText,
  splitSentences,
  wordList,
};
