const MeetingMemory = require('../../models/MeetingMemory');
const meetingMemoryService = require('../meetingMemoryService');
const { loadEncryptionConfig } = require('../../config/encryption');
const {
  hashId,
  normalizeArray,
  normalizeNow,
  safeText,
  splitSentences,
} = require('./utils');

function uniqueEntries(entries) {
  const byKey = new Map();
  for (const entry of entries) {
    const content = safeText(entry.content, 4000);
    if (!content) continue;
    const key = `${entry.kind}:${content.toLowerCase()}`;
    if (byKey.has(key)) continue;
    byKey.set(key, { ...entry, content });
  }
  return [...byKey.values()].slice(0, 60);
}

// Builds memory entries derived from the meeting. The original transcript is never modified.
function buildMemoryEntries({
  companyId,
  meetingId,
  customerId = null,
  meeting = {},
  understanding = {},
  preprocessing = {},
  summaries = {},
  actions = [],
  decisions = [],
  risks = [],
  opportunities = [],
  participants = [],
  now = new Date(),
} = {}) {
  const at = normalizeNow(now);
  const title = safeText(meeting?.title || understanding.mainTopic || 'Réunion', 160);
  const entries = [];
  const base = {
    companyId,
    customerId: customerId || null,
    meetingId,
    validFrom: at,
  };

  const summaryText = safeText(summaries.executive || summaries.quick || onboardingSummary(understanding, preprocessing), 4000);
  if (summaryText) {
    entries.push({
      ...base,
      kind: 'summary',
      title: `Compte rendu — ${title}`,
      content: summaryText,
      tags: ['meeting_summary', 'historique', ...(understanding.meetingType ? [understanding.meetingType] : [])],
      confidence: understanding.confidence ?? 0.7,
      importance: 0.7,
    });
  }

  // History / client relation memory.
  const participantNames = [...new Set([
    ...normalizeArray(participants).map((p) => (typeof p === 'string' ? p : p?.name || p?.displayName || p?.email || '')),
    ...normalizeArray(preprocessing.segments).map((segment) => segment.speakerName || ''),
  ].map((name) => safeText(name, 100)).filter((name) => name && !/^speaker_\d+$/i.test(name)))].slice(0, 12);
  const historyContent = `${at.toISOString().slice(0, 10)} — Réunion « ${title} »${participantNames.length ? ` avec ${participantNames.join(', ')}` : ''}. Sujet : ${safeText(understanding.mainTopic || title, 180)}.`;
  entries.push({
    ...base,
    kind: 'relation',
    title: `Historique — ${title}`,
    content: historyContent,
    tags: ['historique', 'client'],
    confidence: 0.85,
    importance: 0.55,
  });

  // Decisions.
  for (const decision of normalizeArray(decisions)) {
    entries.push({
      ...base,
      kind: 'decision',
      title: `Décision — ${safeText(decision.decision.slice(0, 120), 120)}`,
      content: safeText(decision.decision, 4000),
      tags: ['decision', 'importante', ...(understanding.meetingType ? [understanding.meetingType] : [])],
      confidence: decision.confidence ?? 0.65,
      importance: 0.8,
    });
  }

  // Promises and tasks.
  for (const action of normalizeArray(actions)) {
    entries.push({
      ...base,
      kind: 'task',
      title: `Engagement — ${safeText(action.task.slice(0, 120), 120)}`,
      content: safeText(`${action.task}${action.owner ? ` — responsable : ${action.owner}` : ''}${action.deadline ? ` — échéance : ${action.deadline}` : ''}`, 4000),
      tags: ['promesse', 'action'],
      confidence: action.confidence ?? 0.6,
      importance: 0.65,
    });
  }

  const text = String(preprocessing.cleanedText || '');
  const sentences = splitSentences(text);

  // Preferences: "je préfère", "nous préférons", "aime", "souhaite que".
  const preferenceSentences = sentences.filter((sentence) => /\b(je pr[ée]f[èe]re|nous pr[ée]f[ée]rons|on pr[ée]f[èe]re|j['’]aime|nous aimons|souhaite(?:riez|z)? que|pr[ée]f[ée]rerait)\b/i.test(sentence));
  for (const sentence of preferenceSentences.slice(0, 8)) {
    entries.push({
      ...base,
      kind: 'preference',
      title: 'Préférence',
      content: safeText(sentence, 4000),
      tags: ['preference'],
      confidence: 0.75,
      importance: 0.7,
    });
  }

  // Constraints: obligations and interdictions.
  const constraintSentences = sentences.filter((sentence) => /\b(obligatoire|obligatoirement|oblig[ée]|doit [êe]tre|ne doit pas|ne pas|interdit|contrainte|impos[ée]|sous peine de|conformit[ée]|d[ée]lai maximal)\b/i.test(sentence));
  for (const sentence of constraintSentences.slice(0, 8)) {
    entries.push({
      ...base,
      kind: 'important_info',
      title: 'Contrainte',
      content: safeText(sentence, 4000),
      tags: ['contrainte'],
      confidence: 0.72,
      importance: 0.75,
    });
  }

  // Recurring topics from detected topic windows.
  for (const topic of normalizeArray(preprocessing.topics).slice(0, 8)) {
    entries.push({
      ...base,
      kind: 'important_info',
      title: `Sujet récurrent — ${safeText(topic.title, 100)}`,
      content: safeText(`Sujet abordé : ${topic.title}.${Array.isArray(topic.keywords) && topic.keywords.length ? ` Mots-clés : ${topic.keywords.join(', ')}.` : ''}`, 4000),
      tags: ['sujet_recurrent', 'sujet'],
      confidence: 0.62,
      importance: 0.45,
    });
  }

  // Risks and opportunities are kept as important info for future client memory.
  for (const risk of normalizeArray(risks).slice(0, 6)) {
    entries.push({
      ...base,
      kind: 'important_info',
      title: `Risque — ${safeText(risk.category, 80)}`,
      content: safeText(`${risk.description}${risk.impact ? ` Impact : ${risk.impact}` : ''}`, 4000),
      tags: ['risque', risk.category],
      confidence: risk.confidence ?? 0.55,
      importance: risk.severity === 'critical' || risk.severity === 'high' ? 0.8 : 0.55,
    });
  }
  for (const opportunity of normalizeArray(opportunities).slice(0, 6)) {
    entries.push({
      ...base,
      kind: 'important_info',
      title: `Opportunité — ${safeText(opportunity.type, 80)}`,
      content: safeText(opportunity.description, 4000),
      tags: ['opportunite', opportunity.type],
      confidence: opportunity.confidence ?? 0.55,
      importance: 0.6,
    });
  }

  return uniqueEntries(entries);
}

function onboardingSummary(understanding = {}, preprocessing = {}) {
  return safeText([
    understanding.mainTopic ? `Sujet : ${understanding.mainTopic}.` : '',
    understanding.objective ? `Objectif : ${understanding.objective}.` : '',
    understanding.outcome ? `Résultat : ${understanding.outcome}.` : '',
    preprocessing.topics?.length ? `Sujets abordés : ${preprocessing.topics.map((topic) => topic.title).join(', ')}.` : '',
  ].filter(Boolean).join(' '), 4000);
}

async function persistMemoryEntries({
  entries = [],
  companyId,
  meetingId = null,
  customerId = null,
  env = process.env,
  models = {},
} = {}) {
  const MemoryModel = models.MeetingMemory || MeetingMemory;
  const encryptionConfig = loadEncryptionConfig(env);
  const encryptedEnabled = Boolean(encryptionConfig.configured);
  const ids = [];
  const created = [];
  const existing = [];

  for (const entry of normalizeArray(entries)) {
    const normalized = meetingMemoryService.normalizeMeetingMemoryInput({
      ...entry,
      companyId,
      meetingId: entry.meetingId || meetingId,
      customerId: entry.customerId || customerId,
    });
    let record = await MemoryModel.findOne({
      companyId: normalized.companyId,
      meetingId: normalized.meetingId,
      contentHash: normalized.contentHash,
    });
    if (record) {
      existing.push(String(record._id));
      ids.push(String(record._id));
      continue;
    }
    if (encryptedEnabled) {
      const encryption = require('../encryptionService');
      record = await MemoryModel.create({
        ...normalized,
        content: encryption.encrypt(normalized.content, { env }),
        encrypted: true,
        encryptionVersion: encryptionConfig.version,
      });
    } else {
      record = await MemoryModel.create(normalized);
    }
    created.push(String(record._id));
    ids.push(String(record._id));
  }
  return {
    ids: [...new Set(ids)],
    created,
    existing,
    encrypted: encryptedEnabled,
  };
}

module.exports = {
  buildMemoryEntries,
  hashId,
  persistMemoryEntries,
  uniqueEntries,
};
