const { clampUnit, hashId, normalizeArray, normalizeNow, safeText, splitSentences } = require('./utils');

const ACTION_VERBS = [
  'envoyer', 'transmettre', 'préparer', 'faire', 'appeler', 'relancer', 'valider', 'corriger', 'livrer',
  'planifier', 'organiser', 'créer', 'rédiger', 'vérifier', 'finaliser', 'contacter', 'partager', 'confirmer',
  'payer', 'signer', 'tester', 'déployer', 'revoir', 'discuter', 'mettre à jour', 'mettre en place', 'établir',
  'proposer', 'présenter', 'boucler', 'réserver', 'commander', 'former', 'documenter', 'analyser',
];

const DEADLINE_PATTERNS = [
  { regex: /\baujourd['’]?hui\b/i, label: 'aujourd’hui', offsetDays: 0 },
  { regex: /\bdemain\b/i, label: 'demain', offsetDays: 1 },
  { regex: /\bapr[eè]s[- ]demain\b/i, label: 'après-demain', offsetDays: 2 },
  { regex: /\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i, weekday: true },
  { regex: /\bsemaine prochaine\b/i, label: 'semaine prochaine', offsetDays: 7 },
  { regex: /\b(?:avant|d['’]ici|pour)\s+(?:la\s+)?fin\s+(?:de\s+)?(?:la\s+)?semaine\b/i, label: 'fin de semaine', offsetDays: 4 },
  { regex: /\bd['’]ici\s+(\d{1,2})\s+jours?\b/i, offsetDaysFromMatch: true },
  { regex: /\b(?:avant|d['’]ici|pour)\s+le\s+(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/i, dateMatch: true },
  { regex: /\b(?:avant|d['’]ici|pour)\s+(\d{1,2})\s+(janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)\b/i, dateMatch: true },
];

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

function startOfDay(date) {
  const copy = new Date(date);
  copy.setHours(18, 0, 0, 0);
  return copy;
}

function resolveDeadline(sentence, now) {
  for (const pattern of DEADLINE_PATTERNS) {
    const match = sentence.match(pattern.regex);
    if (!match) continue;
    if (pattern.label) {
      const dueAt = new Date(new Date(now).getTime() + (pattern.offsetDays || 0) * 86400000);
      return { deadline: pattern.label, dueAt: startOfDay(dueAt), matched: true };
    }
    if (pattern.weekday) {
      const dayName = match[0].toLowerCase();
      const targetDay = WEEKDAYS.indexOf(dayName);
      const base = new Date(now);
      let diff = (targetDay - base.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      const dueAt = new Date(base.getTime() + diff * 86400000);
      return { deadline: dayName, dueAt: startOfDay(dueAt), matched: true };
    }
    if (pattern.offsetDaysFromMatch) {
      const days = Math.max(0, Number(match[1]) || 0);
      const dueAt = new Date(new Date(now).getTime() + days * 86400000);
      return { deadline: match[0], dueAt: startOfDay(dueAt), matched: true };
    }
    if (pattern.dateMatch) {
      const yearMatch = match[3];
      const month = match[2];
      if (month && /^[a-zà-ÿ]+$/i.test(month)) {
        const monthIndex = MONTHS.indexOf(month.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
        const day = Number(match[1]);
        if (monthIndex >= 0 && day >= 1 && day <= 31) {
          const year = new Date(now).getFullYear();
          const dueAt = new Date(year, monthIndex, day, 18, 0, 0, 0);
          if (dueAt.getTime() < new Date(now).getTime()) dueAt.setFullYear(year + 1);
          return { deadline: `${match[1]} ${month}`, dueAt, matched: true };
        }
      }
      const day = Number(match[1]);
      const monthNumber = Number(match[2]);
      const rawYear = yearMatch ? Number(yearMatch) : new Date(now).getFullYear();
      const year = rawYear < 100 ? 2000 + rawYear : rawYear;
      if (day >= 1 && day <= 31 && monthNumber >= 1 && monthNumber <= 12) {
        return { deadline: match[0].replace(/^(?:avant|d['’]ici|pour)\s+le\s+/i, ''), dueAt: new Date(year, monthNumber - 1, day, 18, 0, 0, 0), matched: true };
      }
    }
  }
  return { deadline: '', dueAt: null, matched: false };
}

function extractOwner(sentence, { speakers = [], participants = [] } = {}) {
  const names = new Set();
  for (const name of normalizeArray(participants)) if (name) names.add(safeText(name, 120));
  for (const name of normalizeArray(speakers)) if (name) names.add(safeText(name, 120));
  for (const name of names) {
    if (!name || name.length < 2) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(sentence)) return { owner: name, explicit: true };
  }
  const leading = sentence.match(/^\s*([A-ZÀ-Ý][\p{L}'-]{1,30})\s+(?:va|doit|devra|prévoit|envoie|enverra|prépare|préparera|appelle|contactera|relance|relancera|valide|corrige|livre|planifie|organise|crée|rédige|vérifie|finalise|partage|confirme|paie|signe|teste|déploie)\b/u);
  if (leading && !['Nous', 'On', 'Je', 'Vous', 'Tu', 'Il', 'Elle', 'Demain', 'Vendredi', 'Lundi'].includes(leading[1])) {
    return { owner: leading[1], explicit: true };
  }
  return { owner: '', explicit: false };
}

function normalizeActionVerbPhrase(sentence, owner) {
  let text = sentence.trim().replace(/[.!?]+$/, '');
  if (owner) {
    const escaped = owner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`^\\s*${escaped}\\s+`, 'i'), '');
  }
  text = text.replace(/^(?:il faut|on doit|nous devons|vous devez|tu dois|je vais|nous allons|on va)\s+/i, '');
  text = text.replace(/^(?:de|d['’])\s+/i, '');
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function detectPriority(sentence) {
  const lower = sentence.toLowerCase();
  if (/\b(urgent|urgence|critique|asap|immédiatement|bloquant)\b/.test(lower)) return 'urgent';
  if (/\b(important|priorité|rapidement|vite|au plus vite|avant tout)\b/.test(lower)) return 'high';
  if (/\b(pas pressé|plus tard|si possible|facultatif|quand possible)\b/.test(lower)) return 'low';
  return 'normal';
}

function detectStatus(sentence) {
  const lower = sentence.toLowerCase();
  if (/\b(fait|terminé|réalisé|envoyé|validé|livré|clôturé)\b/.test(lower)) return 'done';
  if (/\b(en cours|en attente|bloqué|à relancer)\b/.test(lower)) return 'in_progress';
  return 'todo';
}

function extractActions({ preprocessing = {}, session = {}, speakers = [], participants = [], now = new Date() } = {}) {
  const text = String(preprocessing.cleanedText || '');
  const sentences = splitSentences(text);
  const knownPlayers = [
    ...normalizeArray(participants).map((p) => (typeof p === 'string' ? { name: p } : p)),
    ...normalizeArray(speakers).map((s) => (typeof s === 'string' ? { name: s } : s)),
  ].map((item) => safeText(item?.name || item?.displayName || '', 120)).filter(Boolean);
  // Include generated speaker labels used in enriched segments.
  for (const segment of normalizeArray(preprocessing.segments)) {
    if (segment.speakerName && !/^speaker_\d+$/i.test(segment.speakerName)) knownPlayers.push(segment.speakerName);
  }
  const playerNames = [...new Set(knownPlayers)].filter((name) => !/^Intervenant$/i.test(name));

  const actions = [];
  const seen = new Set();
  for (const sentence of sentences) {
    if (sentence.length < 8 || sentence.length > 360) continue;
    const lower = sentence.toLowerCase();
    const hasVerb = ACTION_VERBS.some((verb) => new RegExp(`\\b${verb}\\b`, 'i').test(lower));
    const explicitRequest = /\b(doit|devra|il faut|peux-tu|pouvez-vous|merci de|action|à faire|d'accord pour|prévoir de)\b/i.test(sentence);
    const leadingNameVerb = /^\s*[A-ZÀ-Ý][\p{L}'-]{1,30}\s+(?:va|doit|envoie|enverra|prépare|appelle|relance|valide|corrige|livre|planifie|organise|crée|rédige|vérifie|finalise|partage|confirme|paie|signe|teste|déploie)\b/u.test(sentence);
    if (!hasVerb && !explicitRequest && !leadingNameVerb) continue;
    if (/^(?:oui|non|merci|d'accord|ok)\b/i.test(sentence) && !hasVerb) continue;

    const { owner, explicit: ownerExplicit } = extractOwner(sentence, { speakers: playerNames, participants: knownPlayers });
    const task = normalizeActionVerbPhrase(sentence, owner);
    if (!task || task.length < 5) continue;
    const deadlineInfo = resolveDeadline(sentence, now);
    const key = task.toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, ' ').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const hasSelf = /\b(je vais|je m'engage|je le fais|je m'en occupe|je m’occupe)\b/i.test(sentence);
    let finalOwner = owner;
    if (!finalOwner && hasSelf) finalOwner = 'Moi';
    const confidence = clampUnit(
      0.56
      + (hasVerb ? 0.12 : 0)
      + (ownerExplicit || hasSelf ? 0.12 : 0)
      + (deadlineInfo.matched ? 0.1 : 0)
      + (explicitRequest ? 0.06 : 0)
      - (sentence.length > 260 ? 0.08 : 0)
    );
    actions.push({
      actionId: hashId('act', key),
      task: safeText(task, 300),
      owner: safeText(finalOwner || '', 120),
      deadline: deadlineInfo.deadline || '',
      dueAt: deadlineInfo.dueAt || null,
      priority: detectPriority(sentence),
      status: detectStatus(sentence),
      confidence,
      evidence: safeText(sentence, 500),
    });
    if (actions.length >= 30) break;
  }
  return actions;
}

function normalizeActions(aiValue = [], fallback = [], { now = new Date() } = {}) {
  const source = Array.isArray(aiValue) ? aiValue : (Array.isArray(aiValue?.actions) ? aiValue.actions : []);
  const items = source.length ? source : fallback;
  const byText = new Map();
  for (const entry of items) {
    const raw = entry && typeof entry === 'object' ? entry : { task: String(entry || '') };
    const task = safeText(raw.task || raw.action || raw.title || '', 300);
    if (!task) continue;
    const key = task.toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, ' ').trim();
    if (!key || byText.has(key)) continue;
    const deadline = safeText(raw.deadline || '', 120);
    let dueAt = raw.dueAt ? new Date(raw.dueAt) : null;
    if (!dueAt || !Number.isFinite(dueAt.getTime())) {
      dueAt = deadline ? resolveDeadline(deadline, now).dueAt : null;
    }
    const priority = ['low', 'normal', 'high', 'urgent'].includes(String(raw.priority || '').toLowerCase())
      ? String(raw.priority).toLowerCase()
      : 'normal';
    const status = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'].includes(String(raw.status || '').toLowerCase())
      ? String(raw.status).toLowerCase()
      : 'todo';
    byText.set(key, {
      actionId: safeText(raw.actionId, 80) || hashId('act', key),
      task,
      owner: safeText(raw.owner || raw.assignee || raw.responsible || '', 120),
      deadline,
      dueAt,
      priority,
      status,
      confidence: clampUnit(raw.confidence, 0.6),
      evidence: safeText(raw.evidence || raw.source || '', 500),
    });
  }
  return [...byText.values()].slice(0, 40);
}

module.exports = {
  ACTION_VERBS,
  detectPriority,
  detectStatus,
  extractActions,
  normalizeActions,
  resolveDeadline,
};
