const {
  answerBusinessQuestion,
  detectCustomer,
  loadBrainContext,
  normalizeQuestion,
} = require('./businessBrainService');
const {
  asArray,
  buildOpenActions,
  dayBounds,
  dayKey,
  findClientsToContact,
  invalidInput,
  isValidObjectId,
  normalizeSearchText,
  normalizeNow,
  parseTimezoneOffsetMinutes,
  resolveModels,
  safeFindLean,
  textScore,
  toPlain,
} = require('./aiExperience/experienceCore');

const WEEKDAYS = Object.freeze({
  dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6,
});

function parseWeekdayDate(question, now = new Date()) {
  const normalized = normalizeSearchText(question);
  if (/\baujourd'hui\b|\baujourdhui\b/.test(normalized)) return normalizeNow(now);
  if (/\bhier\b/.test(normalized)) return new Date(normalizeNow(now).getTime() - 86400000);
  if (/\bdemain\b/.test(normalized)) return new Date(normalizeNow(now).getTime() + 86400000);
  const weekdayEntry = Object.entries(WEEKDAYS).find(([name]) => new RegExp(`\\b${name}\\b`).test(normalized));
  if (!weekdayEntry) return null;
  const targetDay = weekdayEntry[1];
  const at = normalizeNow(now);
  const currentDay = at.getUTCDay();
  let diff = currentDay - targetDay;
  if (diff < 0) diff += 7;
  const next = /\bprochain\b/.test(normalized);
  if (next || diff === 0) diff = diff === 0 ? 7 : diff;
  return new Date(at.getTime() - diff * 86400000);
}

function parseNaturalLanguageQuery(question, { now = new Date(), timezoneOffsetMinutes = 0 } = {}) {
  const query = normalizeQuestion(question);
  const normalized = normalizeSearchText(query);
  const at = normalizeNow(now);
  const offset = parseTimezoneOffsetMinutes(timezoneOffsetMinutes);

  if (/\bclients?\b/.test(normalized) && /\b(pas repondu|pas répondu|sans reponse|sans réponse|sans nouvelles|silence|relanc|inactif)\b/.test(normalized)) {
    const weeksMatch = normalized.match(/(\d+)\s*semaines?/);
    const words = { une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 };
    const wordMatch = normalized.match(/\b(une|deux|trois|quatre|cinq|six)\s+semaines?\b/);
    const weeks = weeksMatch ? Number(weeksMatch[1]) : (wordMatch ? words[wordMatch[1]] : 2);
    return {
      query,
      intent: 'clients_no_response',
      thresholdDays: Math.max(1, Number(weeks) || 2) * 7,
      filters: { weeks: Math.max(1, Number(weeks) || 2) },
    };
  }
  if (/\b(qui|quelqu'un|quelle personne)\b/.test(normalized) && (/\b(promis|promesse|engage)\b/.test(normalized)) && /\b(rappel|rappeler|recontacter|relancer)\b/.test(normalized)) {
    return { query, intent: 'promise_callback', filters: { action: 'rappel' } };
  }
  if (/\b(dossiers?|taches?|tâches?|sujets?)\b/.test(normalized) && /\b(urgent|urgents|urgentes|prioritaire|critique|critiques)\b/.test(normalized)) {
    return { query, intent: 'urgent_items', filters: { priority: 'urgent' } };
  }
  if (/\b(reunion|réunion|reunions|réunions|rendez-vous|rdv)\b/.test(normalized) && (/\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|aujourd'hui|aujourdhui|hier|demain)\b/.test(normalized) || /\bcette semaine\b/.test(normalized))) {
    const date = parseWeekdayDate(query, at);
    if (/\bcette semaine\b/.test(normalized)) {
      const bounds = dayBounds(at, offset);
      const weekday = (at.getUTCDay() + 6) % 7;
      const start = new Date(bounds.start.getTime() - weekday * 86400000);
      const end = new Date(start.getTime() + 7 * 86400000 - 1);
      return { query, intent: 'meetings_by_date', date: at, range: { start, end }, filters: { period: 'this_week' } };
    }
    return { query, intent: 'meetings_by_date', date, bounds: dayBounds(date, offset), filters: { date: dayKey(date, offset) } };
  }
  return { query, intent: 'general_search', filters: {} };
}

function resultItem({ type, id, title, snippet, date = null, score = null, metadata = {} }) {
  return {
    type,
    id: String(id || ''),
    title: String(title || '').slice(0, 200),
    snippet: String(snippet || '').slice(0, 320),
    date: date || null,
    score: score === null ? null : Math.round(Number(score) * 1000) / 1000,
    metadata,
  };
}

async function searchMeetingsByDate(context, plan) {
  const bounds = plan.bounds || plan.range || dayBounds(plan.date || new Date());
  const matching = [];
  for (const session of context.sessions) {
    const date = session.scheduledAt || session.startedAt || session.endedAt;
    if (!date) continue;
    const time = new Date(date).getTime();
    if (time >= bounds.start.getTime() && time <= bounds.end.getTime()) {
      matching.push(session);
    }
  }
  const results = matching.map((session) => {
    const intel = context.intelligence.find((item) => String(item.meetingId) === String(session._id));
    return resultItem({
      type: 'meeting',
      id: session._id,
      title: session.title || intel?.understanding?.mainTopic || 'Réunion',
      snippet: intel?.summaries?.executive || intel?.summaries?.quick || session.objectives || `Statut : ${session.status || 'planifié'}`,
      date: session.scheduledAt || session.startedAt || null,
      metadata: {
        status: session.status || 'scheduled',
        customerId: session.customerId || null,
        intelligenceStatus: intel?.status || null,
        source: 'meeting',
      },
    });
  }).sort((left, right) => new Date(left.date || 0) - new Date(right.date || 0));

  const dayLabel = plan.range ? 'cette semaine' : (dayKey(plan.date || new Date()));
  return {
    answer: results.length
      ? `${results.length} réunion(s) trouvée(s) pour ${dayLabel} : ${results.slice(0, 6).map((item) => `« ${item.title} »`).join(', ')}.`
      : `Aucune réunion planifiée ou enregistrée n’est trouvée pour ${dayLabel} dans les données accessibles.`,
    results,
    completeness: {
      complete: context.sessions.length > 0,
      missing: results.length ? [] : ['reunions_periode'],
      note: results.length
        ? 'Résultat basé sur les réunions planifiées et analysées disponibles dans GoOn.'
        : 'Les réunions hors GoOn ou non synchronisées ne sont pas visibles.',
    },
  };
}

function searchPromiseCallback(context, plan) {
  const customer = detectCustomer(plan.query, context.customers);
  const customerId = plan.customerId || (customer ? String(customer._id) : null);
  const pattern = /\b(rappel|rappeler|recontacter|relancer)\b/i;
  const matches = [];
  for (const action of context.actions) {
    if (!pattern.test(`${action.title} ${action.evidence}`)) continue;
    if (customerId && String(action.customerId || '') !== String(customerId) && !normalizeSearchText(action.meetingTitle).includes(normalizeSearchText(customer?.name || ''))) continue;
    matches.push({
      owner: action.owner || '',
      text: action.task,
      source: resultItem({
        type: 'action',
        id: action.id,
        title: action.task,
        snippet: `${action.task}${action.owner ? ` — responsable : ${action.owner}` : ''}${action.deadline ? ` — échéance : ${action.deadline}` : ''}`,
        date: action.dueAt || null,
        metadata: { meetingId: action.meetingId, owner: action.owner || '', customerId: action.customerId || null },
      }),
    });
  }
  for (const memory of context.memories) {
    if (!pattern.test(`${memory.title} ${memory.content}`)) continue;
    if (customerId && String(memory.customerId || '') !== String(customerId) && !(customer?.name && normalizeSearchText(`${memory.title} ${memory.content}`).includes(normalizeSearchText(customer.name)))) continue;
    const ownerMatch = String(memory.content || '').match(/\b([A-ZÉÈÀ][a-zéèêëàâîïôöûüç-]{2,}(?:\s+[A-ZÉÈÀ][a-zéèêëàâîïôöûüç-]{2,})?)\s+(?:devait|doit|va|s'engage|s’engage|promet|a promis)/);
    matches.push({
      owner: ownerMatch ? ownerMatch[1] : '',
      text: memory.title || memory.content,
      source: resultItem({
        type: 'memory',
        id: memory._id,
        title: memory.title || 'Mémoire',
        snippet: String(memory.content || '').slice(0, 300),
        date: memory.validFrom || memory.createdAt || null,
        metadata: { memoryLevel: memory.memoryLevel || 'company', kind: memory.kind || 'other', encrypted: Boolean(memory.encrypted) },
      }),
    });
  }
  for (const task of context.tasks) {
    if (task.status === 'done' || task.status === 'cancelled') continue;
    if (!pattern.test(`${task.title} ${task.description}`)) continue;
    if (customerId && customer?.name && !normalizeSearchText(`${task.title} ${task.description}`).includes(normalizeSearchText(customer.name)) && String(task.customerId || '') !== String(customerId)) continue;
    matches.push({
      owner: task.assigneeId ? `assigné (${String(task.assigneeId).slice(-6)})` : '',
      text: task.title,
      source: resultItem({
        type: 'task',
        id: task._id,
        title: task.title,
        snippet: `${task.title} — statut ${task.status}`,
        date: task.dueAt || task.createdAt || null,
        metadata: { status: task.status, priority: task.priority },
      }),
    });
  }
  const owners = [...new Set(matches.map((match) => match.owner).filter(Boolean))];
  const results = matches.map((match) => match.source).slice(0, 20);
  if (owners.length) {
    return {
      answer: `${owners.join(', ')} s’est engagé à rappeler ou recontacter${customer?.name ? ` ${customer.name}` : ' ce client'}. ${results.length} élément(s) de suivi trouvé(s).`,
      results,
      completeness: {
        complete: true,
        missing: [],
        note: 'Réponse basée sur les engagements extraits des réunions, tâches et mémoires accessibles.',
      },
    };
  }
  if (results.length) {
    return {
      answer: `Un rappel est mentionné dans ${results.length} élément(s), mais le responsable n’est pas identifié explicitement. Les données sont incomplètes pour répondre avec certitude.`,
      results,
      completeness: {
        complete: false,
        missing: ['responsable'],
        note: 'Le responsable du rappel n’est pas renseigné dans les sources accessibles.',
      },
    };
  }
  return {
    answer: 'Aucun engagement de rappel n’a été trouvé dans les données accessibles. Le suivi peut être incomplet si l’échange n’a pas été analysé par GoOn.',
    results: [],
    completeness: {
      complete: false,
      missing: ['engagement_rappel'],
      note: 'Aucune promesse de rappel détectée dans les réunions, tâches ou mémoires accessibles.',
    },
  };
}

function searchUrgentItems(context) {
  const now = Date.now();
  const results = [];
  for (const task of context.tasks) {
    if (['done', 'cancelled'].includes(task.status)) continue;
    const overdue = task.dueAt && new Date(task.dueAt).getTime() < now;
    if (['urgent', 'high'].includes(task.priority) || task.status === 'blocked' || overdue) {
      results.push(resultItem({
        type: 'task',
        id: task._id,
        title: task.title,
        snippet: `${task.title} — ${task.status}${overdue ? ', en retard' : ''}${task.priority ? `, priorité ${task.priority}` : ''}`,
        date: task.dueAt || task.createdAt || null,
        score: overdue ? 1 : (task.priority === 'urgent' ? 0.95 : 0.8),
        metadata: { status: task.status, priority: task.priority, overdue },
      }));
    }
  }
  for (const intel of context.intelligence) {
    const session = context.sessionMap.get(String(intel.meetingId || '')) || {};
    for (const risk of asArray(intel.risks)) {
      if (!['critical', 'high'].includes(risk.severity)) continue;
      results.push(resultItem({
        type: 'risk',
        id: risk.riskId,
        title: `Risque — ${session.title || 'Réunion'}`,
        snippet: `${risk.category || 'risque'} : ${risk.description || ''}`.slice(0, 300),
        date: intel.generatedAt || intel.createdAt || null,
        score: risk.severity === 'critical' ? 0.95 : 0.85,
        metadata: { severity: risk.severity, category: risk.category, meetingId: session._id || null },
      }));
    }
  }
  for (const action of context.actions) {
    if (['urgent', 'high'].includes(action.priority)) {
      results.push(resultItem({
        type: 'action',
        id: action.id,
        title: action.task,
        snippet: `${action.task}${action.owner ? ` — ${action.owner}` : ''}${action.deadline ? ` — ${action.deadline}` : ''}`,
        date: action.dueAt || null,
        score: 0.75,
        metadata: { priority: action.priority, meetingId: action.meetingId, owner: action.owner || '' },
      }));
    }
  }
  results.sort((left, right) => Number(right.score || 0) - Number(left.score || 0));
  return {
    answer: results.length
      ? `${results.length} dossier(s) ou élément(s) urgent(s) détecté(s) : ${results.slice(0, 6).map((item) => `« ${item.title} »`).join(', ')}.`
      : 'Aucun dossier urgent détecté dans les tâches, risques et actions accessibles. Vérifiez que les priorités et échéances sont renseignées.',
    results: results.slice(0, 20),
    completeness: {
      complete: results.length > 0,
      missing: results.length ? [] : ['priorites_renseignees'],
      note: 'L’urgence est estimée à partir des priorités, échéances dépassées, blocages et risques élevés saisis dans GoOn.',
    },
  };
}

function searchClientsNoResponse(context, plan, now = new Date()) {
  const at = normalizeNow(now);
  const thresholdDays = Math.max(1, Number(plan.thresholdDays) || 14);
  const contacts = findClientsToContact(context.customers, context.sessions, at);
  const matches = [];
  for (const raw of context.customers) {
    const customer = toPlain(raw) || {};
    const sessionsForCustomer = context.sessions.filter((session) => String(session.customerId || '') === String(customer._id));
    const latestSession = sessionsForCustomer
      .map((session) => session.endedAt || session.scheduledAt || session.updatedAt || null)
      .filter(Boolean)
      .map((date) => new Date(date).getTime())
      .filter(Number.isFinite)
      .sort((left, right) => right - left)[0] || null;
    const updatedAt = customer.updatedAt || customer.createdAt ? new Date(customer.updatedAt || customer.createdAt).getTime() : null;
    const reference = latestSession || updatedAt;
    if (!reference) continue;
    const days = Math.floor((at.getTime() - reference) / 86400000);
    if (days < thresholdDays) continue;
    matches.push({
      customer,
      days,
      source: 'last_crm_or_meeting',
    });
  }
  const results = matches.sort((left, right) => right.days - left.days).map(({ customer, days }) => resultItem({
    type: 'customer',
    id: customer._id,
    title: customer.name || 'Client',
    snippet: `${customer.name || 'Client'} — aucun échange ou mise à jour détecté depuis ${days} jour(s). Statut : ${customer.status || 'inconnu'}.`,
    date: customer.updatedAt || customer.createdAt || null,
    score: Math.min(1, days / 60),
    metadata: {
      status: customer.status || 'active',
      email: customer.email || '',
      phone: customer.phone || '',
      daysSinceContact: days,
      detectionBasis: 'dernière mise à jour CRM ou dernière réunion GoOn',
    },
  }));
  return {
    answer: results.length
      ? `${results.length} client(s) semblent sans réponse ou sans échange depuis au moins ${Math.round(thresholdDays / 7)} semaine(s) : ${results.slice(0, 6).map((item) => item.title).join(', ')}.`
      : `Aucun client ne dépasse ${Math.round(thresholdDays / 7)} semaine(s) sans mise à jour ou réunion dans les données accessibles.`,
    results,
    completeness: {
      complete: false,
      missing: ['suivi_reponses_externes'],
      note: 'GoOn ne suit pas les réponses email, SMS ou appels externes. Cette réponse se base sur la dernière mise à jour CRM et la dernière réunion enregistrée dans GoOn ; elle peut donc être incomplète.',
    },
  };
}

async function executeNaturalLanguageSearch({
  companyId,
  userId,
  query,
  customerId = null,
  teamId = '',
  teamIds = [],
  isManager = false,
  levels = [],
  models = {},
  policy = null,
  allowSemantic = true,
  useAi = false,
  aiOptions = {},
  now = new Date(),
  timezoneOffsetMinutes = 0,
} = {}) {
  const M = resolveModels(models);
  const plan = parseNaturalLanguageQuery(query, { now, timezoneOffsetMinutes });
  plan.customerId = customerId && isValidObjectId(customerId) ? String(customerId) : null;

  if (plan.intent === 'general_search') {
    const brain = await answerBusinessQuestion({
      companyId,
      userId,
      question: plan.query,
      customerId,
      teamId,
      teamIds,
      isManager,
      levels,
      models: M,
      policy,
      allowSemantic,
      useAi,
      aiOptions,
      now,
    });
    const results = brain.sources.map((source) => resultItem({
      type: source.type,
      id: source.id,
      title: source.title,
      snippet: source.excerpt,
      date: source.date,
      score: source.score ?? null,
      metadata: { ...source },
    }));
    return {
      query: plan.query,
      intent: 'general_search',
      filters: plan.filters,
      answer: brain.answer,
      results,
      sources: brain.sources,
      completeness: brain.completeness,
      searchMode: brain.searchMode,
      fallbackReason: brain.fallbackReason,
      aiUsed: brain.aiUsed,
      aiDisclosure: brain.aiDisclosure,
      suggestions: [
        'Montre-moi les réunions de lundi',
        'Qui a promis de rappeler ce client ?',
        'Quels sont mes dossiers urgents ?',
        'Quels clients n’ont pas répondu depuis deux semaines ?',
      ],
      generatedAt: brain.generatedAt,
    };
  }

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

  let response;
  if (plan.intent === 'meetings_by_date') {
    response = await searchMeetingsByDate(context, plan);
  } else if (plan.intent === 'promise_callback') {
    response = searchPromiseCallback(context, plan);
  } else if (plan.intent === 'urgent_items') {
    response = searchUrgentItems(context);
  } else if (plan.intent === 'clients_no_response') {
    response = searchClientsNoResponse(context, plan, now);
  } else {
    response = {
      answer: 'Je n’ai pas compris la recherche demandée.',
      results: [],
      completeness: { complete: false, missing: ['intention'], note: 'Reformulez votre demande.' },
    };
  }

  return {
    query: plan.query,
    intent: plan.intent,
    filters: plan.filters,
    answer: response.answer,
    results: response.results,
    sources: response.results.map((item) => ({ type: item.type, id: item.id, title: item.title, excerpt: item.snippet, date: item.date })),
    completeness: response.completeness,
    searchMode: 'keyword',
    fallbackReason: '',
    aiUsed: false,
    aiDisclosure: 'Résultat construit à partir des données GoOn accessibles, sans fournisseur IA externe.',
    suggestions: [
      'Que savons-nous sur ce client ?',
      'Qui devait envoyer le devis ?',
      'Quels projets sont bloqués ?',
      'Quelles décisions ont été prises en novembre ?',
    ],
    generatedAt: normalizeNow(now).toISOString(),
  };
}

module.exports = {
  executeNaturalLanguageSearch,
  parseNaturalLanguageQuery,
  parseWeekdayDate,
  searchClientsNoResponse,
  searchMeetingsByDate,
  searchPromiseCallback,
  searchUrgentItems,
};
