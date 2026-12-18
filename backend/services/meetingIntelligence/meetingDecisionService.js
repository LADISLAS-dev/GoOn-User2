const { clampUnit, hashId, normalizeArray, normalizeNow, safeText, splitSentences } = require('./utils');

const DECISION_PATTERNS = [
  { regex: /\b(?:nous avons|on a|nous a|on a bien)\s+d[ée]cid[ée]\s+(?:de\s+|d['’]\s*)?(.+)/i, strength: 0.95 },
  { regex: /\bd[ée]cision\s*(?:prise|est|:|-)\s*(?:de\s+|d['’]\s*)?(.+)/i, strength: 0.92 },
  { regex: /\b(?:nous allons|on va|on va donc|nous allons donc)\s+(.+)/i, strength: 0.82 },
  { regex: /\b(?:on part sur|nous partons sur|on retient|nous retenons)\s+(.+)/i, strength: 0.88 },
  { regex: /\b(?:on signe|nous signons|on valide|nous validons|on approuve|nous approuvons)\s+(.+)/i, strength: 0.86 },
  { regex: /\b(?:c['’]est d[ée]cid[ée]|c['’]est valid[ée]|accord final sur)\s*(?:[,:]\s*)?(.+)?/i, strength: 0.84 },
  { regex: /\b(?:il a [ée]t[ée] d[ée]cid[ée] de|la d[ée]cision est de)\s+(.+)/i, strength: 0.94 },
];

const CHECKLIST_WORDS = ['checklist', 'liste', 'étapes', 'plan'];

function extractDecisionText(sentence) {
  for (const pattern of DECISION_PATTERNS) {
    const match = sentence.match(pattern.regex);
    if (!match) continue;
    let captured = safeText(match[1] || '', 280);
    captured = captured.replace(/[.!?]+$/, '').trim();
    if (!captured) captured = sentence.replace(/[.!?]+$/, '').trim();
    if (captured.length < 4) continue;
    return {
      decision: captured.charAt(0).toUpperCase() + captured.slice(1),
      strength: pattern.strength,
    };
  }
  return null;
}

function extractParticipants(sentence, { speakers = [], participants = [], session = {} } = {}) {
  const found = [];
  const candidates = [
    ...normalizeArray(speakers).map((s) => (typeof s === 'string' ? s : s?.displayName || s?.name)),
    ...normalizeArray(participants).map((p) => (typeof p === 'string' ? p : p?.name || p?.displayName)),
    ...normalizeArray(session?.participants).map((p) => (typeof p === 'string' ? p : p?.name || p?.email)),
  ].map((name) => safeText(name || '', 120)).filter(Boolean);
  for (const name of [...new Set(candidates)]) {
    if (/^speaker_\d+$/i.test(name)) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(sentence)) found.push(name);
  }
  if (found.length) return [...new Set(found)].slice(0, 12);
  return [...new Set(candidates.filter((name) => !/^speaker_\d+$/i.test(name)))].slice(0, 8);
}

function extractDecisions({ preprocessing = {}, session = {}, speakers = [], participants = [], now = new Date() } = {}) {
  const sentences = splitSentences(preprocessing.cleanedText || '');
  const decisions = [];
  const seen = new Set();
  for (const sentence of sentences) {
    if (sentence.length < 5 || sentence.length > 500) continue;
    const extracted = extractDecisionText(sentence);
    if (!extracted) continue;
    const key = extracted.decision.toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, ' ').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const hasExplicitMarker = /\b(d[ée]cid[ée]|d[ée]cision|valid[ée]|accord|approuv[ée]|retenu|signer|signons)\b/i.test(sentence);
    const confidence = clampUnit(extracted.strength + (hasExplicitMarker ? 0.04 : 0) - (extracted.decision.length > 220 ? 0.08 : 0));
    const participantsFound = extractParticipants(sentence, { speakers, participants, session });
    decisions.push({
      decisionId: hashId('dec', key),
      decision: safeText(extracted.decision, 400),
      date: normalizeNow(now),
      confidence,
      participants: participantsFound,
      evidence: safeText(sentence, 500),
    });
    if (decisions.length >= 25) break;
  }
  return decisions;
}

function normalizeDecisions(aiValue = [], fallback = [], { now = new Date() } = {}) {
  const source = Array.isArray(aiValue) ? aiValue : (Array.isArray(aiValue?.decisions) ? aiValue.decisions : []);
  const items = source.length ? source : fallback;
  const byText = new Map();
  for (const entry of items) {
    const raw = entry && typeof entry === 'object' ? entry : { decision: String(entry || '') };
    const decision = safeText(raw.decision || raw.text || raw.title || '', 400);
    if (!decision) continue;
    const key = decision.toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, ' ').trim();
    if (!key || byText.has(key)) continue;
    const dateValue = raw.date ? new Date(raw.date) : normalizeNow(now);
    byText.set(key, {
      decisionId: safeText(raw.decisionId, 80) || hashId('dec', key),
      decision,
      date: Number.isFinite(dateValue.getTime()) ? dateValue : normalizeNow(now),
      confidence: clampUnit(raw.confidence, 0.6),
      participants: Array.isArray(raw.participants)
        ? raw.participants.map((name) => safeText(name, 120)).filter(Boolean).slice(0, 20)
        : [],
      evidence: safeText(raw.evidence || raw.source || '', 500),
    });
  }
  return [...byText.values()].slice(0, 30);
}

module.exports = {
  DECISION_PATTERNS,
  CHECKLIST_WORDS,
  extractDecisionText,
  extractDecisions,
  normalizeDecisions,
};
