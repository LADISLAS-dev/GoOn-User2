const AIConversation = require('../models/AIConversation');
const AIMessage = require('../models/AIMessage');
const enterpriseMemoryService = require('./enterpriseMemoryService');
const {
  applyRedactionIfNeeded,
  asArray,
  buildOpenActions,
  findLean,
  findOneLean,
  invalidInput,
  isValidObjectId,
  normalizeSearchText,
  normalizeNow,
  rankMemoriesByQuery,
  requireObjectId,
  resolveModels,
  resolveQueryEmbedding,
  runOptionalAiEnrichment,
  safeFindLean,
  textScore,
  toPlain,
} = require('./aiExperience/experienceCore');

const FRENCH_MONTHS = Object.freeze({
  janvier: 0, fevrier: 1, mars: 2, avril: 3, mai: 4, juin: 5,
  juillet: 6, aout: 7, septembre: 8, octobre: 9, novembre: 10, decembre: 11,
});

function normalizeQuestion(value) {
  const question = String(value || '').trim();
  if (!question) throw invalidInput('La question est obligatoire.');
  if (question.length > 1200) throw invalidInput('La question est trop longue (1200 caractères maximum).');
  return question;
}

function detectMonth(question, now = new Date()) {
  const normalized = normalizeSearchText(question);
  const monthEntry = Object.entries(FRENCH_MONTHS).find(([name]) => new RegExp(`\\b${name}\\b`).test(normalized));
  if (!monthEntry) return null;
  const monthIndex = monthEntry[1];
  const yearMatch = normalized.match(/\b(20\d{2})\b/);
  const currentYear = normalizeNow(now).getUTCFullYear();
  const year = yearMatch ? Number(yearMatch[1]) : currentYear;
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 1));
  return { monthIndex, year, label: monthEntry[0], start, end };
}

function detectCustomer(question, customers = []) {
  const normalized = normalizeSearchText(question);
  let best = null;
  for (const raw of asArray(customers)) {
    const customer = toPlain(raw) || {};
    const name = normalizeSearchText(customer.name || '');
    if (!name || name.length < 2) continue;
    if (normalized.includes(name)) {
      if (!best || name.length > best.matchLength) {
        best = { customer, matchLength: name.length };
      }
      continue;
    }
    const tokens = name.split(/[^a-z0-9]+/).filter((token) => token.length >= 4);
    if (tokens.length && tokens.every((token) => normalized.includes(token))) {
      if (!best || tokens.join(' ').length > best.matchLength) {
        best = { customer, matchLength: tokens.join(' ').length };
      }
    }
  }
  return best?.customer || null;
}

function resolveBrainIntent(question, { now = new Date(), customer = null, customerId = null } = {}) {
  const normalized = normalizeSearchText(question);
  if (/\b(qui|quel(?:le)?|qui devait|qui doit)\b/.test(normalized) && /\b(devis|proposition|offre|facture)\b/.test(normalized) && /\b(envoy|envoi|prepar|transm|faire|realis)/.test(normalized)) {
    return { intent: 'who_quote', month: detectMonth(question, now), customer, customerId };
  }
  if (/\b(projet|dossier|chantier)s?\b/.test(normalized) && /\b(bloqu|blocage|retard|coince|stagn)/.test(normalized)) {
    return { intent: 'blocked_projects', month: null, customer, customerId };
  }
  if (/\bdecision/.test(normalized) && /\b(prendre|prises?|validees?|novembre|decembre|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|mois|en)\b/.test(normalized)) {
    return { intent: 'decisions_by_period', month: detectMonth(question, now), customer, customerId };
  }
  if (/\b(resume|synthese|historique|recapitule)\b/.test(normalized) && /\b(reunion|reunions|entreprise|client|compte)\b/.test(normalized)) {
    return { intent: 'summarize_meetings', month: null, customer, customerId };
  }
  if (/\b(que savons|sait-on|connais|connaissance|informations? sur|dossier client|parle-moi de|parle moi de)\b/.test(normalized) || (customer && /\b(client|entreprise)\b/.test(normalized))) {
    return { intent: 'client_knowledge', month: null, customer, customerId };
  }
  return { intent: 'semantic_search', month: null, customer, customerId };
}

async function loadBrainContext({
  companyId,
  userId,
  teamId = '',
  teamIds = [],
  isManager = false,
  levels = [],
  customerId = null,
  models = {},
  policy = null,
} = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const [memories, sessions, intelligence, tasks, customers, documents] = await Promise.all([
    enterpriseMemoryService.listMemories({
      companyId: normalizedCompanyId,
      userId,
      teamId,
      teamIds,
      isManager,
      levels,
      limit: 250,
      models: M,
      includeEmbeddings: true,
      decrypt: true,
    }),
    safeFindLean(M.MeetingSession, { companyId: normalizedCompanyId }, { sort: { scheduledAt: -1, createdAt: -1 }, limit: 150 }),
    safeFindLean(M.MeetingIntelligence, { companyId: normalizedCompanyId }, { sort: { generatedAt: -1, createdAt: -1 }, limit: 120 }),
    safeFindLean(M.BusinessTask, { companyId: normalizedCompanyId, status: { $nin: ['cancelled'] } }, { sort: { updatedAt: -1 }, limit: 200 }),
    safeFindLean(M.Customer, { companyId: normalizedCompanyId }, { sort: { updatedAt: -1 }, limit: 150 }),
    safeFindLean(M.BusinessDocument, { companyId: normalizedCompanyId, archivedAt: null }, { sort: { updatedAt: -1 }, limit: 60 }),
  ]);
  const plainSessions = asArray(sessions).map(toPlain);
  const plainIntelligence = asArray(intelligence).map(toPlain);
  return {
    companyId: normalizedCompanyId,
    userId,
    policy,
    memories,
    sessions: plainSessions,
    sessionMap: new Map(plainSessions.map((session) => [String(session._id), session])),
    intelligence: plainIntelligence,
    actions: buildOpenActions(plainIntelligence, plainSessions),
    tasks: asArray(tasks).map(toPlain),
    customers: asArray(customers).map(toPlain),
    documents: asArray(documents).map(toPlain),
    customerId: customerId && isValidObjectId(customerId) ? String(customerId) : null,
  };
}

function memorySource(memory, score = null) {
  return {
    type: 'memory',
    id: String(memory._id || ''),
    memoryLevel: memory.memoryLevel || 'company',
    kind: memory.kind || 'summary',
    title: memory.title || 'Mémoire',
    excerpt: String(memory.content || '').slice(0, 260),
    date: memory.validFrom || memory.createdAt || null,
    encrypted: Boolean(memory.encrypted),
    score,
  };
}

function meetingSource(intelligence, sessionMap, score = null) {
  const plain = toPlain(intelligence) || {};
  const session = sessionMap?.get(String(plain.meetingId || '')) || {};
  return {
    type: 'meeting',
    id: String(plain.meetingId || plain._id || ''),
    intelligenceId: String(plain._id || ''),
    title: session.title || plain.understanding?.mainTopic || 'Réunion',
    excerpt: String(plain.summaries?.executive || plain.summaries?.quick || plain.understanding?.outcome || '').slice(0, 260),
    date: plain.generatedAt || plain.createdAt || null,
    customerId: plain.customerId || session.customerId || null,
    score,
  };
}

function filterByPeriod(items, dateAccessor, period) {
  if (!period) return items;
  const start = period.start.getTime();
  const end = period.end.getTime();
  return items.filter((item) => {
    const date = dateAccessor(item);
    if (!date) return false;
    const time = new Date(date).getTime();
    return Number.isFinite(time) && time >= start && time < end;
  });
}

function buildCompleteness({ question, sources, extraMissing = [], extraNote = '' }) {
  const missing = [...extraMissing];
  if (!sources.length) missing.push('donnees_pertinentes');
  const notes = [];
  if (!sources.length) notes.push('Aucune donnée accessible ne correspond à cette question dans le périmètre autorisé.');
  if (extraNote) notes.push(extraNote);
  if (sources.length) {
    notes.push(`Réponse basée sur ${sources.length} source(s) accessible(s) dans GoOn ; elle peut être incomplète si des échanges n’ont pas été enregistrés ou analysés.`);
  }
  return {
    complete: missing.length === 0,
    missing: [...new Set(missing)],
    note: notes.join(' '),
    sourcesCount: sources.length,
  };
}

function dedupeSources(sources = []) {
  const seen = new Set();
  const result = [];
  for (const source of asArray(sources)) {
    const key = `${source.type}:${source.id}:${String(source.excerpt || '').slice(0, 40)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(source);
  }
  return result.slice(0, 12);
}

function buildQuoteAnswer(context, sources) {
  const quotePattern = /\b(devis|proposition|offre|facture)\b/i;
  const sendPattern = /\b(envoy|envoi|prépar|prepar|transm|faire|réalis|realis)/i;
  const actionMatches = context.actions.filter((action) => quotePattern.test(`${action.title} ${action.evidence}`) && sendPattern.test(`${action.title} ${action.evidence}`));
  const taskMatches = context.tasks.filter((task) => task.status !== 'done' && quotePattern.test(`${task.title} ${task.description}`) && sendPattern.test(`${task.title} ${task.description}`));
  const memoryMatches = context.memories.filter((memory) => quotePattern.test(`${memory.title} ${memory.content}`) && sendPattern.test(`${memory.title} ${memory.content}`));
  const owners = [...new Set(actionMatches.map((action) => action.owner).filter(Boolean))];
  for (const action of actionMatches) {
    sources.push({
      type: 'action',
      id: action.id,
      title: action.title,
      excerpt: `${action.task}${action.owner ? ` — responsable : ${action.owner}` : ''}${action.deadline ? ` — échéance : ${action.deadline}` : ''}`.slice(0, 260),
      meetingId: action.meetingId,
      date: action.dueAt || null,
    });
  }
  for (const task of taskMatches.slice(0, 5)) {
    sources.push({
      type: 'task',
      id: String(task._id || ''),
      title: task.title,
      excerpt: `${task.title} — statut ${task.status}${task.priority ? `, priorité ${task.priority}` : ''}`.slice(0, 260),
      date: task.dueAt || task.createdAt || null,
    });
  }
  for (const memory of memoryMatches.slice(0, 5)) {
    sources.push(memorySource(memory));
  }
  const missing = [];
  let extraNote = '';
  if (owners.length) {
    return {
      answer: `D’après les engagements et éléments accessibles, ${owners.join(', ')} devait s’occuper du devis ou de la proposition commerciale. Vérifiez les sources ci-dessous pour le détail et l’échéance.`,
      sources: dedupeSources(sources),
      completeness: buildCompleteness({ sources, extraMissing: missing }),
      missing,
      extraNote,
    };
  }
  const firstMatch = actionMatches[0] || taskMatches[0] || memoryMatches[0];
  if (firstMatch) {
    missing.push('responsable');
    extraNote = 'Un engagement lié au devis est mentionné, mais le responsable n’est pas explicitement identifié dans les données accessibles.';
    return {
      answer: `Un engagement lié au devis existe (${firstMatch.task || firstMatch.title || firstMatch.content || 'élément trouvé'}), mais le responsable n’est pas explicitement identifié dans les données accessibles.`,
      sources: dedupeSources(sources),
      completeness: buildCompleteness({ sources, extraMissing: missing, extraNote }),
      missing,
      extraNote,
    };
  }
  return {
    answer: 'Aucun engagement ou mémoire accessible ne mentionne clairement qui devait envoyer le devis. Les données sont incomplètes pour répondre avec certitude.',
    sources: [],
    completeness: buildCompleteness({ sources: [], extraMissing: ['engagement_devis', 'responsable'], extraNote: 'Aucune trace de devis avec responsable trouvée.' }),
    missing: ['engagement_devis', 'responsable'],
    extraNote: 'Aucune trace de devis avec responsable trouvée.',
  };
}

function buildBlockedAnswer(context, sources) {
  const blockedTasks = context.tasks.filter((task) => task.status === 'blocked' || /\b(bloqu|blocage|retard|coincé|coince)\b/i.test(`${task.title} ${task.description}`));
  const blockedRisks = [];
  for (const intel of context.intelligence) {
    for (const risk of asArray(intel.risks)) {
      if (['blocage_technique', 'retard'].includes(risk.category) || /\b(bloqu|blocage|retard)\b/i.test(risk.description || '')) {
        blockedRisks.push({ risk, intel });
      }
    }
  }
  const blockedMemories = context.memories.filter((memory) => /\b(bloqu|blocage|projet bloqué|projet bloque|en attente de)\b/i.test(`${memory.title} ${memory.content}`));
  for (const task of blockedTasks.slice(0, 8)) {
    sources.push({
      type: 'task',
      id: String(task._id || ''),
      title: task.title,
      excerpt: `${task.title} — statut ${task.status}${task.priority ? `, priorité ${task.priority}` : ''}`.slice(0, 260),
      date: task.dueAt || task.updatedAt || null,
    });
  }
  for (const { risk, intel } of blockedRisks.slice(0, 8)) {
    sources.push(meetingSource(intel, context.sessionMap));
  }
  for (const memory of blockedMemories.slice(0, 6)) sources.push(memorySource(memory));

  const labels = [
    ...blockedTasks.slice(0, 4).map((task) => `tâche « ${task.title} » (${task.status})`),
    ...blockedRisks.slice(0, 3).map(({ risk }) => `risque « ${String(risk.description || '').slice(0, 120)} »`),
  ];
  if (!labels.length && !blockedMemories.length) {
    return {
      answer: 'Aucun projet ou dossier bloqué n’est identifié dans les données accessibles. Cela peut aussi signifier que le suivi n’est pas encore renseigné.',
      sources: [],
      completeness: buildCompleteness({ sources: [], extraMissing: ['suivi_blocages'], extraNote: 'Les blocages ne sont détectés que s’ils sont saisis dans les tâches, risques ou mémoires.' }),
      missing: ['suivi_blocages'],
      extraNote: 'Les blocages ne sont détectés que s’ils sont saisis dans les tâches, risques ou mémoires.',
    };
  }
  const memoryText = blockedMemories.slice(0, 3).map((memory) => `« ${String(memory.title || memory.content).slice(0, 120)} »`).join(', ');
  return {
    answer: `Éléments bloqués ou à risque identifiés : ${labels.join(' ; ')}${memoryText ? ` ; mémoires associées : ${memoryText}` : ''}.`,
    sources: dedupeSources(sources),
    completeness: buildCompleteness({ sources }),
    missing: [],
  };
}

function buildDecisionsByPeriodAnswer(context, period, sources) {
  if (!period) {
    return {
      answer: 'Précisez le mois souhaité (par exemple « Quelles décisions ont été prises en novembre ? ») pour filtrer les décisions.',
      sources: [],
      completeness: buildCompleteness({ sources: [], extraMissing: ['periode'], extraNote: 'Aucun mois détecté dans la question.' }),
      missing: ['periode'],
      extraNote: 'Aucun mois détecté dans la question.',
    };
  }
  const memoryDecisions = filterByPeriod(
    context.memories.filter((memory) => memory.kind === 'decision'),
    (memory) => memory.validFrom || memory.createdAt || memory.updatedAt,
    period
  ).map((memory) => ({ text: memory.title || memory.content, date: memory.validFrom || memory.createdAt, source: memorySource(memory) }));
  const intelligenceDecisions = [];
  for (const intel of context.intelligence) {
    for (const decision of asArray(intel.decisions)) {
      const date = decision.date || intel.generatedAt || intel.createdAt;
      if (!date) continue;
      const time = new Date(date).getTime();
      if (time >= period.start.getTime() && time < period.end.getTime()) {
        intelligenceDecisions.push({
          text: decision.decision,
          date,
          source: meetingSource(intel, context.sessionMap),
        });
      }
    }
  }
  const merged = [];
  const seen = new Set();
  for (const item of [...memoryDecisions, ...intelligenceDecisions]) {
    const key = normalizeSearchText(String(item.text || '').slice(0, 120));
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    sources.push(item.source);
  }
  if (!merged.length) {
    return {
      answer: `Aucune décision datée de ${period.label} ${period.year} n’est accessible dans les mémoires ou réunions analysées.`,
      sources: [],
      completeness: buildCompleteness({ sources: [], extraMissing: ['decisions_periode'], extraNote: `La recherche couvre les décisions extraites des réunions et les mémoires de type décision pour ${period.label} ${period.year}.` }),
      missing: ['decisions_periode'],
      extraNote: `La recherche couvre les décisions extraites des réunions et les mémoires de type décision pour ${period.label} ${period.year}.`,
    };
  }
  return {
    answer: `Décisions identifiées pour ${period.label} ${period.year} : ${merged.slice(0, 8).map((item, index) => `${index + 1}. ${item.text}`).join(' ')}`,
    sources: dedupeSources(sources),
    completeness: buildCompleteness({ sources }),
    missing: [],
  };
}

function findRelatedMeetings(context, customer, customerId) {
  const targetId = customerId || customer?._id || null;
  const targetName = normalizeSearchText(customer?.name || '');
  return context.intelligence.filter((intel) => {
    const intelCustomerId = String(intel.customerId || context.sessionMap.get(String(intel.meetingId || ''))?.customerId || '');
    if (targetId && intelCustomerId && intelCustomerId === String(targetId)) return true;
    if (targetId && String(intel.customerId || '') === String(targetId)) return true;
    if (targetName) {
      const session = context.sessionMap.get(String(intel.meetingId || '')) || {};
      const haystack = normalizeSearchText(`${session.title || ''} ${intel.understanding?.mainTopic || ''} ${intel.summaries?.executive || ''}`);
      if (haystack.includes(targetName)) return true;
    }
    return false;
  });
}

function buildMeetingSummaryAnswer(context, customer, customerId, sources) {
  const related = findRelatedMeetings(context, customer, customerId);
  const meetings = [];
  for (const intel of related) {
    const session = context.sessionMap.get(String(intel.meetingId || '')) || {};
    const summary = intel.summaries?.executive || intel.summaries?.quick || intel.understanding?.outcome || '';
    if (!summary) continue;
    meetings.push({
      title: session.title || intel.understanding?.mainTopic || 'Réunion',
      date: session.scheduledAt || session.startedAt || intel.generatedAt || intel.createdAt || null,
      summary,
      source: meetingSource(intel, context.sessionMap),
    });
  }
  meetings.sort((left, right) => new Date(right.date || 0) - new Date(left.date || 0));
  if (!meetings.length) {
    const namedCustomer = customer?.name || customerId || 'cette entreprise';
    return {
      answer: `Aucune réunion analysée avec un compte rendu accessible n’a été trouvée pour ${namedCustomer}. Les données sont incomplètes ou aucune réunion n’a encore été traitée par GoOn.`,
      sources: [],
      completeness: buildCompleteness({ sources: [], extraMissing: ['reunions_client'], extraNote: 'Seules les réunions analysées et autorisées sont incluses.' }),
      missing: ['reunions_client'],
      extraNote: 'Seules les réunions analysées et autorisées sont incluses.',
    };
  }
  meetings.slice(0, 8).forEach((meeting) => sources.push(meeting.source));
  return {
    answer: `Synthèse des réunions${customer?.name ? ` avec ${customer.name}` : ''} (${meetings.length}) : ${meetings.slice(0, 5).map((meeting) => `« ${meeting.title} » — ${String(meeting.summary).slice(0, 240)}`).join(' ')}`,
    sources: dedupeSources(sources),
    completeness: buildCompleteness({ sources }),
    missing: [],
  };
}

function buildClientKnowledgeAnswer(context, customer, customerId, sources) {
  const relatedMeetings = findRelatedMeetings(context, customer, customerId);
  const relatedMemories = context.memories.filter((memory) => {
    if (customerId && String(memory.customerId || '') === String(customerId)) return true;
    if (customer?._id && String(memory.customerId || '') === String(customer._id)) return true;
    if (customer?.name) {
      return normalizeSearchText(`${memory.title} ${memory.content}`).includes(normalizeSearchText(customer.name));
    }
    return false;
  });
  if (customer) {
    sources.push({
      type: 'customer',
      id: String(customer._id || ''),
      title: customer.name || 'Client',
      excerpt: `Statut ${customer.status || 'inconnu'}${customer.tags?.length ? `, tags : ${customer.tags.join(', ')}` : ''}${customer.notes ? ` — ${String(customer.notes).slice(0, 160)}` : ''}`,
      date: customer.updatedAt || customer.createdAt || null,
    });
  }
  relatedMemories.slice(0, 8).forEach((memory) => sources.push(memorySource(memory)));
  relatedMeetings.slice(0, 6).forEach((intel) => sources.push(meetingSource(intel, context.sessionMap)));
  if (!customer && !relatedMemories.length && !relatedMeetings.length) {
    return {
      answer: 'Aucune information client accessible ne correspond à cette demande. Précisez le nom du client ou sélectionnez-le pour interroger le Business Brain.',
      sources: [],
      completeness: buildCompleteness({ sources: [], extraMissing: ['client'], extraNote: 'Le client doit être identifié ou présent dans le CRM pour retrouver ses informations.' }),
      missing: ['client'],
      extraNote: 'Le client doit être identifié ou présent dans le CRM pour retrouver ses informations.',
    };
  }
  const points = [];
  if (customer) points.push(`Client ${customer.name} (${customer.status || 'statut inconnu'})${customer.notes ? ` : ${String(customer.notes).slice(0, 220)}` : ''}.`);
  if (relatedMemories.length) points.push(`Mémoires utiles : ${relatedMemories.slice(0, 3).map((memory) => `« ${String(memory.title || memory.content).slice(0, 140)} »`).join(', ')}.`);
  if (relatedMeetings.length) {
    const latest = relatedMeetings[0];
    const session = context.sessionMap.get(String(latest.meetingId || '')) || {};
    points.push(`Dernière réunion : « ${session.title || 'Réunion'} »${latest.summaries?.executive ? ` — ${String(latest.summaries.executive).slice(0, 240)}` : ''}.`);
  }
  const openTasks = context.tasks.filter((task) => task.status !== 'done' && customer && normalizeSearchText(`${task.title} ${task.description}`).includes(normalizeSearchText(customer.name || '')));
  if (openTasks.length) points.push(`${openTasks.length} tâche(s) ouverte(s) liée(s) mentionnent ce client.`);
  return {
    answer: points.join(' '),
    sources: dedupeSources(sources),
    completeness: buildCompleteness({ sources }),
    missing: [],
  };
}

async function persistBrainTurn({ companyId, userId, conversationId, question, answer, sources, models = {} }) {
  if (!conversationId) return null;
  const Conversation = models.AIConversation || AIConversation;
  const Message = models.AIMessage || AIMessage;
  try {
    const now = new Date();
    let conversation = await findOneLean(Conversation, { _id: String(conversationId), companyId: String(companyId), ownerId: String(userId) });
    if (!conversation) {
      if (typeof Conversation.create !== 'function') return null;
      conversation = await Conversation.create({
        companyId,
        ownerId: userId,
        title: `Business Brain — ${String(question).slice(0, 50)}`,
        lastMessagePreview: String(answer).slice(0, 180),
        retentionExpiresAt: new Date(now.getTime() + 30 * 86400000),
      });
    }
    if (typeof Message.create === 'function') {
      await Message.create([
        {
          companyId,
          conversationId: conversation._id,
          ownerId: userId,
          role: 'user',
          content: String(question).slice(0, 3000),
          retentionExpiresAt: new Date(now.getTime() + 30 * 86400000),
        },
        {
          companyId,
          conversationId: conversation._id,
          ownerId: userId,
          role: 'assistant',
          content: String(answer).slice(0, 3000),
          retentionExpiresAt: new Date(now.getTime() + 30 * 86400000),
        },
      ]);
    }
    return { conversationId: String(conversation._id || conversationId), messagesPersisted: true, sourcesCount: asArray(sources).length };
  } catch (_) {
    return { conversationId: String(conversationId), messagesPersisted: false };
  }
}

async function answerBusinessQuestion({
  companyId,
  userId,
  question,
  customerId = null,
  teamId = '',
  teamIds = [],
  isManager = false,
  levels = [],
  wake = null,
  models = {},
  policy = null,
  allowSemantic = true,
  queryEmbedding = null,
  useAi = false,
  aiOptions = {},
  conversationId = null,
  now = new Date(),
  maxSources = 10,
} = {}) {
  const normalizedQuestion = normalizeQuestion(question);
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const context = await loadBrainContext({
    companyId,
    userId,
    teamId,
    teamIds,
    isManager,
    levels,
    customerId,
    models: M,
    policy,
  });
  const explicitCustomer = customerId && isValidObjectId(customerId)
    ? context.customers.find((customer) => String(customer._id) === String(customerId)) || null
    : null;
  const customer = explicitCustomer || detectCustomer(normalizedQuestion, context.customers);
  const resolvedCustomerId = explicitCustomer?._id || customer?._id || null;
  const resolved = resolveBrainIntent(normalizedQuestion, { now: at, customer, customerId: resolvedCustomerId });
  const sources = [];

  let response;
  if (resolved.intent === 'who_quote') {
    response = buildQuoteAnswer(context, sources);
  } else if (resolved.intent === 'blocked_projects') {
    response = buildBlockedAnswer(context, sources);
  } else if (resolved.intent === 'decisions_by_period') {
    response = buildDecisionsByPeriodAnswer(context, resolved.month, sources);
  } else if (resolved.intent === 'summarize_meetings') {
    response = buildMeetingSummaryAnswer(context, customer, resolvedCustomerId, sources);
  } else if (resolved.intent === 'client_knowledge') {
    response = buildClientKnowledgeAnswer(context, customer, resolvedCustomerId, sources);
  } else {
    const embeddingResult = Array.isArray(queryEmbedding)
      ? { embedding: queryEmbedding, fallbackReason: '' }
      : await resolveQueryEmbedding(normalizedQuestion, context.memories, { allowSemantic, policy });
    const rankedMemories = rankMemoriesByQuery(context.memories, normalizedQuestion, { queryEmbedding: embeddingResult.embedding });
    const rankedIntelligence = context.intelligence
      .map((intel) => {
        const session = context.sessionMap.get(String(intel.meetingId || '')) || {};
        const score = textScore(normalizedQuestion, session.title, intel.summaries?.executive, intel.summaries?.quick, intel.understanding?.mainTopic, ...asArray(intel.decisions).map((decision) => decision.decision), ...asArray(intel.actions).map((action) => action.task));
        return { intel, session, score };
      })
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score);
    const rankedTasks = context.tasks
      .map((task) => ({ task, score: textScore(normalizedQuestion, task.title, task.description) }))
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score);
    const rankedDocuments = context.documents
      .map((doc) => ({ doc, score: textScore(normalizedQuestion, doc.title, doc.content) }))
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score);
    const topMemories = rankedMemories.slice(0, 6);
    topMemories.forEach((memory) => sources.push(memorySource(memory, memory.searchScore)));
    rankedIntelligence.slice(0, 4).forEach((item) => sources.push(meetingSource(item.intel, context.sessionMap, item.score)));
    rankedTasks.slice(0, 4).forEach((item) => sources.push({
      type: 'task',
      id: String(item.task._id || ''),
      title: item.task.title,
      excerpt: `${item.task.title} — ${String(item.task.description || '').slice(0, 180)}`.slice(0, 260),
      date: item.task.dueAt || item.task.updatedAt || item.task.createdAt || null,
      score: item.score,
    }));
    rankedDocuments.slice(0, 3).forEach((item) => sources.push({
      type: 'document',
      id: String(item.doc._id || ''),
      title: item.doc.title,
      excerpt: String(item.doc.content || '').slice(0, 260),
      date: item.doc.updatedAt || item.doc.createdAt || null,
      score: item.score,
    }));
    const snippets = [
      ...topMemories.map((memory) => `Mémoire : ${memory.title || ''} — ${String(memory.content || '').slice(0, 240)}`),
      ...rankedIntelligence.slice(0, 3).map(({ intel, session }) => `Réunion « ${session.title || 'Réunion'} » : ${String(intel.summaries?.executive || intel.summaries?.quick || '').slice(0, 240)}`),
      ...rankedTasks.slice(0, 3).map(({ task }) => `Tâche : ${task.title} (${task.status})`),
    ];
    const completeness = buildCompleteness({
      question: normalizedQuestion,
      sources,
      extraNote: rankedMemories.length === 0 && !Array.isArray(embeddingResult.embedding) && embeddingResult.fallbackReason
        ? `Recherche par mots-clés utilisée (${embeddingResult.fallbackReason}).`
        : '',
    });
    response = {
      answer: snippets.length
        ? `Voici ce que les données accessibles indiquent : ${snippets.join(' ')}`
        : 'Je n’ai pas trouvé d’information accessible correspondant à cette question. Les données sont peut-être incomplètes ou hors du périmètre autorisé.',
      sources: dedupeSources(sources),
      completeness,
      searchMode: Array.isArray(embeddingResult.embedding) ? 'semantic' : 'keyword',
      fallbackReason: embeddingResult.fallbackReason || '',
      missing: completeness.missing,
      extraNote: completeness.note,
    };
  }

  let answer = applyRedactionIfNeeded(response.answer, policy);
  let aiEnrichment = { used: false, data: null };
  if (useAi === true && response.sources.length) {
    const promptContext = response.sources.slice(0, 8).map((source) => `${source.type}: ${source.title || ''} — ${String(source.excerpt || '').slice(0, 300)}`).join('\n');
    aiEnrichment = await runOptionalAiEnrichment({
      task: 'analysis',
      input: {
        kind: 'business_brain',
        question: normalizedQuestion,
        context: promptContext,
        instruction: 'Réponds en français, brièvement, uniquement à partir du contexte fourni. Signale les informations manquantes. Ne prétends pas avoir envoyé de message.',
      },
      companyId: context.companyId,
      userId,
      plan: 'pro',
      options: { useAi: true, privacy: { audit: true }, aiOptions },
      now: at,
    });
    if (aiEnrichment.used) {
      const value = aiEnrichment.data;
      const aiAnswer = typeof value === 'string' ? value : (value?.answer || value?.summary || value?.text || '');
      if (aiAnswer) answer = applyRedactionIfNeeded(String(aiAnswer), policy);
    }
  }

  const finalSources = dedupeSources(response.sources).slice(0, maxSources);
  const completeness = response.completeness || buildCompleteness({ question: normalizedQuestion, sources: finalSources });
  const result = {
    question: normalizedQuestion,
    answer,
    intent: resolved.intent,
    customerId: resolvedCustomerId ? String(resolvedCustomerId) : null,
    sources: finalSources,
    sourceIds: finalSources.map((source) => `${source.type}:${source.id}`),
    completeness,
    searchMode: response.searchMode || 'keyword',
    fallbackReason: response.fallbackReason || '',
    aiUsed: Boolean(aiEnrichment.used),
    aiProvider: aiEnrichment.used ? aiEnrichment.provider : '',
    aiModel: aiEnrichment.used ? aiEnrichment.model : '',
    aiDisclosure: aiEnrichment.used
      ? 'Réponse reformulée par un fournisseur IA à partir des sources citées. Recommandation à valider.'
      : 'Réponse construite à partir des données GoOn accessibles, sans fournisseur IA externe.',
    generatedAt: at.toISOString(),
    conversation: null,
  };
  if (conversationId) {
    result.conversation = await persistBrainTurn({
      companyId: context.companyId,
      userId,
      conversationId,
      question: normalizedQuestion,
      answer,
      sources: finalSources,
      models: M,
    });
  }
  return result;
}

module.exports = {
  FRENCH_MONTHS,
  answerBusinessQuestion,
  askBusinessBrain: answerBusinessQuestion,
  buildBrainContextLoader: loadBrainContext,
  detectCustomer,
  detectMonth,
  loadBrainContext,
  normalizeQuestion,
  resolveBrainIntent,
  persistBrainTurn,
};
