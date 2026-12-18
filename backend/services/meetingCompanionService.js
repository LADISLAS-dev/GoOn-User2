const personalAssistantService = require('./personalAssistantService');
const personalMemoryService = require('./personalMemoryService');
const {
  asArray,
  dayKey,
  extractSentences,
  findMany,
  findOneLean,
  guardPersonalAICost,
  invalid,
  normalizeText,
  requireUserId,
  resolveModels,
  serializeEntity,
  toPlain,
  truncate,
  upsertOne,
} = require('./personalAssistant/personalCore');

const INSIGHT_CATEGORIES = ['topic', 'emotion', 'objection', 'decision', 'commitment', 'open_question', 'promised_task', 'opportunity', 'risk'];

function normalizeAppointmentInput(appointment = {}) {
  const plain = toPlain(appointment) || {};
  const title = truncate(plain.title || plain.serviceName || plain.subject || 'Rendez-vous', 200);
  const personName = truncate(plain.personName || plain.clientName || plain.customerName || plain.counterpartyName || plain.companyName || plain.senderName || title, 160);
  const startAt = plain.startAt || plain.date || plain.scheduledAt || null;
  const parsedDate = startAt ? new Date(startAt) : null;
  return {
    id: String(plain.id || plain._id || plain.appointmentId || '').trim(),
    title,
    personName,
    startAt: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : null,
    location: truncate(plain.location || plain.companyName || '', 200),
    videoLink: truncate(plain.videoLink || plain.meetingLink || '', 500),
    notes: truncate(plain.notes || plain.message || '', 1000),
    companyId: plain.companyId ? String(plain.companyId) : null,
  };
}

async function prepareMeetingBrief({
  userId,
  appointment = null,
  appointmentId = '',
  companyId = null,
  history = [],
  decisions = [],
  notes = '',
  memories = null,
  personName = '',
  title = '',
  durationMinutes = null,
  models = {},
  now = new Date(),
} = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now });
  personalAssistantService.assertAssistantPermission(assistant, 'allowAiAnalysis');
  const normalized = normalizeAppointmentInput({
    ...(appointment || {}),
    ...(appointmentId ? { id: appointmentId } : {}),
    ...(title ? { title } : {}),
    ...(personName ? { personName } : {}),
  });
  const cost = guardPersonalAICost({ operation: 'personal_meeting_prepare', textLength: `${normalized.title} ${normalized.notes}`.length });
  const referenceKey = normalized.id || `manual:${normalizeText(`${normalized.title}:${normalized.personName}`).slice(0, 100)}`;
  const historyList = asArray(history).map((item) => (typeof item === 'string' ? { summary: truncate(item, 500) } : item));
  const decisionList = asArray(decisions).map((item) => (typeof item === 'string' ? { decision: truncate(item, 400) } : item));

  let relevantMemories = asArray(memories);
  if (memories === null) {
    try {
      const retrieved = await personalMemoryService.retrieveRelevantMemories({
        userId: uid,
        query: `${normalized.title} ${normalized.personName}`,
        limit: 5,
        models: M,
        now,
      });
      relevantMemories = retrieved.memories || [];
    } catch (_) {
      relevantMemories = [];
    }
  }

  const keyPoints = [
    ...(normalized.notes ? [{ text: normalized.notes, source: 'appointment' }] : []),
    ...historyList.slice(0, 4).map((item) => ({ text: truncate(item.summary || item.title || item.note || JSON.stringify(item), 300), source: 'history' })),
    ...asArray(relevantMemories).slice(0, 4).map((item) => ({ text: truncate(item.title || item.content || '', 300), source: 'memory' })),
  ].filter((point) => point.text);
  const textCorpus = normalizeText([normalized.title, normalized.notes, ...keyPoints.map((point) => point.text), ...decisionList.map((item) => item.decision || '')].join(' '));
  const risks = [];
  const opportunities = [];
  if (/(retard|budget|hésit|hesit|problème|probleme|risque|plainte|annul)/.test(textCorpus)) {
    risks.push({ label: 'Point de vigilance détecté dans l’historique', level: 'medium' });
  }
  if (/(devis|contrat|proposition|opportunit|vente|nouveau projet|extension)/.test(textCorpus)) {
    opportunities.push({ label: 'Opportunité commerciale à confirmer pendant la réunion', level: 'medium' });
  }
  const objectives = [
    { label: `Clarifier les attentes de ${normalized.personName || 'l’interlocuteur'}`, priority: 'high' },
    ...(normalized.title ? [{ label: `Faire avancer : ${normalized.title}`, priority: 'high' }] : []),
    { label: 'Confirmer les prochaines étapes et les responsables', priority: 'medium' },
  ];
  const recommendedQuestions = [
    { question: 'Quel est le résultat attendu de cette réunion ?', reason: 'Cadrage' },
    { question: 'Quelles sont les contraintes ou échéances à prendre en compte ?', reason: 'Risques' },
    { question: 'Qui valide la prochaine étape et pour quand ?', reason: 'Engagements' },
    ...(riskOrOpportunity(risks) ? [{ question: 'Comment lever les points de vigilance évoqués précédemment ?', reason: 'Suivi' }] : []),
  ];

  const briefData = {
    userId: uid,
    companyId: companyId || assistant.companyId || null,
    appointmentId: normalized.id,
    referenceKey,
    meetingSessionId: truncate(appointment?.meetingSessionId || '', 120),
    title: normalized.title,
    personName: normalized.personName,
    personSummary: personSummaryFor({ personName: normalized.personName, historyList, decisionList, keyPoints }),
    exchangeHistory: historyList.slice(0, 10),
    previousAppointments: asArray(history).slice(0, 10),
    lastDecisions: decisionList.slice(0, 10),
    keyPoints,
    objectives,
    recommendedQuestions,
    risks,
    opportunities,
    completeness: {
      complete: Boolean(historyList.length || keyPoints.length || decisionList.length),
      note: historyList.length || keyPoints.length ? '' : 'Peu d’historique disponible : le brief est basé sur le rendez-vous actuel.',
    },
    generatedAt: now,
  };
  const saved = await upsertOne(M.MeetingPreparationBrief, { userId: uid, referenceKey }, briefData, { now });
  const brief = serializePreparationBrief(saved || briefData);
  const canUseMemory = assistant.permissions?.allowPersonalMemory === true;
  if (canUseMemory && (appointmentId || normalized.id)) {
    const aid = normalized.id || String(appointmentId);
    await upsertOne(M.PersonalMemory, { userId: uid, sourceType: 'meeting_preparation', sourceId: aid, title: `Préparation : ${normalized.title}` }, {
      userId: uid,
      companyId: briefData.companyId,
      level: 'short_term',
      category: 'meeting_preparation',
      title: `Préparation : ${normalized.title}`,
      content: brief.personSummary || brief.keyPoints.map((point) => point.text).join(' '),
      sourceType: 'meeting_preparation',
      sourceId: aid,
      importance: 0.6,
      confidence: 0.8,
      tags: ['préparation', 'réunion'],
    }, { now }).catch(() => null);
  }
  return { ...brief, cost };
}

function riskOrOpportunity(risks) {
  return asArray(risks).length > 0;
}

function personSummaryFor({ personName, historyList, decisionList, keyPoints }) {
  const parts = [];
  if (personName) parts.push(`Interlocuteur : ${personName}.`);
  if (historyList.length) parts.push(`${historyList.length} échange${historyList.length > 1 ? 's' : ''} précédent${historyList.length > 1 ? 's' : ''} retrouvé${historyList.length > 1 ? 's' : ''}.`);
  if (decisionList.length) parts.push(`${decisionList.length} décision${decisionList.length > 1 ? 's' : ''} récente${decisionList.length > 1 ? 's' : ''}.`);
  if (keyPoints.length) parts.push(`${keyPoints.length} point${keyPoints.length > 1 ? 's' : ''} clé${keyPoints.length > 1 ? 's' : ''} à garder en tête.`);
  return parts.join(' ') || 'Aucun historique disponible pour cet interlocuteur.';
}

function serializePreparationBrief(doc) {
  const entity = serializeEntity(doc);
  return {
    ...entity,
    kind: 'preparation_brief',
    referenceKey: entity.referenceKey || entity.referenceId || '',
    exchangeHistory: asArray(entity.exchangeHistory),
    previousAppointments: asArray(entity.previousAppointments),
    lastDecisions: asArray(entity.lastDecisions),
    keyPoints: asArray(entity.keyPoints),
    objectives: asArray(entity.objectives),
    recommendedQuestions: asArray(entity.recommendedQuestions),
    risks: asArray(entity.risks),
    opportunities: asArray(entity.opportunities),
  };
}

async function listPreparationBriefs({ userId, limit = 20, models = {} } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const rows = await findMany(M.MeetingPreparationBrief, { userId: uid }, { sort: { generatedAt: -1 }, limit: Math.min(100, Math.max(1, Number(limit) || 20)) });
  return rows.filter((row) => String(row.userId) === uid).map(serializePreparationBrief);
}

function classifyInsight(text) {
  const normalized = normalizeText(text);
  if (/(prix|tarif|cout|coût|budget|trop cher|cher|hésit|hesit)/.test(normalized)) {
    return { category: 'objection', importance: 'high', suggestion: 'Le client semble hésiter sur le prix. Préparez une justification de valeur ou une option progressive.' };
  }
  if (/(je vais|je t'envoie|je vous envoie|je vous transmets|je transmets|promis|envoi|envoyer|je m'engage|je m’engage)/.test(normalized)) {
    return { category: 'promised_task', importance: 'high', suggestion: 'Vous avez promis d’envoyer un document ou une action. Notez-le pour le suivi.' };
  }
  if (/(décid|decid|validé|valide|accord|on part|go pour)/.test(normalized)) {
    return { category: 'decision', importance: 'high', suggestion: 'Une décision doit être confirmée et tracée avec un responsable.' };
  }
  if (/(inquiet|inquiétude|déçu|decu|content|rassuré|rassure|frustr|préoccup|preoccup|hésit|hesit)/.test(normalized)) {
    return { category: 'emotion', importance: 'medium', suggestion: 'Prenez le temps de reformuler l’émotion perçue et posez une question ouverte.' };
  }
  if (/(opportunit|intéressé|interesse|devis|projet|extension|nouveau besoin|vente)/.test(normalized)) {
    return { category: 'opportunity', importance: 'medium', suggestion: 'Opportunité détectée : qualifiez le besoin et proposez une prochaine étape concrète.' };
  }
  if (/(problème|probleme|retard|risque|blocage|plainte|annul)/.test(normalized)) {
    return { category: 'risk', importance: 'high', suggestion: 'Risque détecté : clarifiez l’impact et proposez un plan d’action.' };
  }
  if (normalized.includes('?')) {
    return { category: 'open_question', importance: 'low', suggestion: 'Question ouverte : assurez-vous d’obtenir une réponse claire avant de conclure.' };
  }
  if (/(je vais|nous allons|on doit|engagement|je m'engage|je m’engage)/.test(normalized)) {
    return { category: 'commitment', importance: 'medium', suggestion: 'Engagement exprimé : reformulez pour confirmer le responsable et l’échéance.' };
  }
  return { category: 'topic', importance: 'medium', suggestion: '' };
}

function analyzeText(text, speaker = '') {
  const sentences = extractSentences(text);
  if (!sentences.length) {
    const clean = truncate(text, 2000);
    if (!clean) throw invalid('Le texte de l’insight est obligatoire.');
    return [{ text: clean, ...classifyInsight(clean) }];
  }
  return sentences.slice(0, 12).map((sentence) => ({ text: truncate(sentence, 2000), ...classifyInsight(sentence), speaker }));
}

async function createLiveInsights({
  userId,
  text,
  speaker = '',
  appointmentId = '',
  meetingSessionId = '',
  companyId = null,
  consentGranted = false,
  timestamp = null,
  models = {},
  now = new Date(),
} = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now });
  personalAssistantService.assertAssistantPermission(assistant, 'allowMeetingListening');
  if (consentGranted !== true) {
    throw invalid('Le consentement des participants est requis avant l’analyse de la réunion.', 403, 'PERSONAL_MEETING_CONSENT_REQUIRED');
  }
  personalAssistantService.assertAssistantPermission(assistant, 'allowAiAnalysis');
  const rawText = String(text || '').trim();
  if (!rawText) throw invalid('Le texte à analyser est obligatoire.');
  const at = timestamp ? new Date(timestamp) : now;
  if (Number.isNaN(at.getTime())) throw invalid('L’horodatage de l’insight est invalide.');
  const cost = guardPersonalAICost({ operation: 'personal_live_insight', textLength: rawText.length });
  const items = analyzeText(rawText, speaker);
  const created = [];
  for (const item of items) {
    const data = {
      userId: uid,
      companyId: companyId || assistant.companyId || null,
      appointmentId: String(appointmentId || '').trim(),
      meetingSessionId: String(meetingSessionId || '').trim(),
      timestamp: at,
      speaker: truncate(speaker, 80),
      category: INSIGHT_CATEGORIES.includes(item.category) ? item.category : 'topic',
      importance: item.importance,
      text: item.text,
      excerpt: truncate(item.text, 300),
      suggestion: item.suggestion,
      consentGranted: true,
      source: 'live',
      metadata: { analyzedWith: 'personal-companion-rules' },
    };
    const doc = await M.LiveMeetingInsight.create(data);
    created.push(serializeEntity(doc));
  }
  return {
    userId: uid,
    appointmentId: String(appointmentId || '').trim(),
    consentGranted: true,
    insights: created,
    count: created.length,
    cost,
    privacyNotice: 'Analyse locale basée sur le texte fourni. Aucune reconnaissance biométrique n’est utilisée.',
  };
}

async function listLiveInsights({ userId, appointmentId = '', limit = 50, models = {} } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const rows = await findMany(M.LiveMeetingInsight, { userId: uid }, { sort: { timestamp: -1 }, limit: 300 });
  const filtered = rows
    .filter((row) => String(row.userId) === uid)
    .filter((row) => !appointmentId || String(row.appointmentId || '') === String(appointmentId))
    .slice(0, Math.min(200, Math.max(1, Number(limit) || 50)));
  return filtered.map(serializeEntity);
}

function extractReportsFromText({ transcript = '', notes = '', decisions = [], actions = [] }) {
  const sentences = extractSentences(`${transcript || ''}\n${notes || ''}`);
  const decisionKeywords = /(décid|decid|validé|valide|accord|approuv|on retient)/;
  const ownerMe = /^(je |moi |j'|j’)/i;
  const actionKeywords = /(je vais|je t'envoie|je vous envoie|je dois|il faut|doit|doivent|devra|à faire|action|envoyer|transmettre|préparer|relancer|rappeler|valider|promis)/;
  const opportunityKeywords = /(opportunit|intéressé|interesse|devis|contrat|vente|extension|nouveau besoin)/;
  const riskKeywords = /(problème|probleme|retard|risque|blocage|plainte|budget|hésit|hesit|sensible)/;
  const parsedDecisions = [];
  const parsedMyActions = [];
  const parsedOthersActions = [];
  const opportunities = [];
  const risks = [];
  for (const sentence of sentences) {
    const normalized = normalizeText(sentence);
    if (decisionKeywords.test(normalized)) parsedDecisions.push({ decision: truncate(sentence, 400), owner: '', dueDate: '' });
    if (actionKeywords.test(normalized)) {
      const target = ownerMe.test(sentence) ? parsedMyActions : parsedOthersActions;
      target.push({ task: truncate(sentence, 400), owner: ownerMe.test(sentence) ? 'Moi' : 'Participant', dueDate: '' });
    }
    if (opportunityKeywords.test(normalized)) opportunities.push({ label: truncate(sentence, 300) });
    if (riskKeywords.test(normalized)) risks.push({ label: truncate(sentence, 300) });
  }
  for (const item of asArray(decisions)) {
    const decision = typeof item === 'string' ? { decision: truncate(item, 400) } : {
      decision: truncate(item.decision || item.title || item.text || '', 400),
      owner: truncate(item.owner || item.responsible || '', 120),
      dueDate: item.dueDate || item.deadline || '',
    };
    if (decision.decision) parsedDecisions.push(decision);
  }
  for (const item of asArray(actions)) {
    const action = typeof item === 'string' ? { task: truncate(item, 400) } : {
      task: truncate(item.task || item.title || item.text || '', 400),
      owner: truncate(item.owner || item.assignee || '', 120),
      dueDate: item.dueDate || item.deadline || '',
      mine: item.mine === true,
    };
    if (!action.task) continue;
    const isMine = action.mine || /^(moi|me|self|user)$/i.test(action.owner) || /^(je |j'|j’)/i.test(action.task);
    if (isMine) parsedMyActions.push({ task: action.task, owner: 'Moi', dueDate: action.dueDate || '' });
    else parsedOthersActions.push({ task: action.task, owner: action.owner || 'Participant', dueDate: action.dueDate || '' });
  }
  const dedupe = (list, key) => {
    const seen = new Set();
    return list.filter((item) => {
      const value = String(item[key] || '').trim();
      if (!value || seen.has(value)) return false;
      seen.add(value);
      return true;
    });
  };
  return {
    decisions: dedupe(parsedDecisions, 'decision'),
    myActions: dedupe(parsedMyActions, 'task'),
    othersActions: dedupe(parsedOthersActions, 'task'),
    opportunities: dedupe(opportunities, 'label'),
    risks: dedupe(risks, 'label'),
    keyPoints: sentences.slice(0, 5).map((sentence) => truncate(sentence, 260)),
  };
}

async function generateMeetingReport({
  userId,
  appointment = null,
  appointmentId = '',
  companyId = null,
  title = '',
  transcript = '',
  notes = '',
  decisions = [],
  actions = [],
  meetingSessionId = '',
  recordingId = '',
  source = 'manual',
  autoGenerated = false,
  models = {},
  now = new Date(),
} = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now });
  personalAssistantService.assertAssistantPermission(assistant, 'allowAiAnalysis');
  const normalized = normalizeAppointmentInput({ ...(appointment || {}), ...(appointmentId ? { id: appointmentId } : {}), ...(title ? { title } : {}) });
  const cost = guardPersonalAICost({ operation: 'personal_meeting_report', textLength: String(transcript || notes || '').length });
  const extracted = extractReportsFromText({ transcript, notes, decisions, actions });
  const referenceId = normalized.id || (meetingSessionId ? String(meetingSessionId) : `report:${dayKey(now)}:${normalizeText(normalized.title).slice(0, 60)}`);
  const data = {
    appointmentId: normalized.id,
    meetingSessionId: String(meetingSessionId || '').trim(),
    recordingId: String(recordingId || '').trim(),
    source: String(source || 'manual').trim().slice(0, 40),
    autoGenerated: autoGenerated === true,
    meetingTitle: normalized.title,
    personName: normalized.personName,
    summary: {
      whatHappened: extracted.keyPoints[0] || extractSentences(transcript || notes)[0] || 'Rapport généré à partir des notes disponibles.',
      keyPoints: extracted.keyPoints,
    },
    decisions: extracted.decisions,
    myActions: extracted.myActions,
    othersActions: extracted.othersActions,
    opportunities: extracted.opportunities,
    risks: extracted.risks,
    recommendations: buildReportRecommendations(extracted),
    privacyNotice: 'Rapport personnel basé uniquement sur les informations fournies. Aucune action externe automatique.',
  };
  const summaryText = `${data.summary.whatHappened} ${data.decisions.length} décision(s), ${data.myActions.length} action(s) personnelle(s), ${data.othersActions.length} action(s) des autres participants.`;
  const saved = await upsertOne(M.DailyPersonalBrief, { userId: uid, kind: 'meeting_report', referenceId }, {
    userId: uid,
    companyId: companyId || assistant.companyId || null,
    kind: 'meeting_report',
    referenceId,
    dateKey: dayKey(now),
    title: `Rapport — ${normalized.title}`,
    summary: truncate(summaryText, 4000),
    data,
    generatedAt: now,
  }, { now });
  return {
    ...serializeMeetingReport(saved || {
      userId: uid,
      companyId: companyId || assistant.companyId || null,
      kind: 'meeting_report',
      referenceId,
      dateKey: dayKey(now),
      title: `Rapport — ${normalized.title}`,
      summary: summaryText,
      data,
      generatedAt: now,
    }),
    cost,
  };
}

function buildReportRecommendations(extracted) {
  const recommendations = [];
  if (extracted.myActions.length) recommendations.push('Planifiez vos actions personnelles et fixez une échéance pour chacune.');
  if (extracted.decisions.length) recommendations.push('Confirmez chaque décision par écrit auprès des participants concernés.');
  if (extracted.risks.length) recommendations.push('Traitez en priorité les risques identifiés avec un plan d’action clair.');
  if (extracted.opportunities.length) recommendations.push('Proposez une prochaine étape commerciale pour concrétiser l’opportunité détectée.');
  if (!recommendations.length) recommendations.push('Enregistrez les points clés et relancez les participants si une information manque.');
  return recommendations;
}

function serializeMeetingReport(doc) {
  const entity = serializeEntity(doc);
  const data = entity.data && typeof entity.data === 'object' ? entity.data : {};
  return {
    ...entity,
    kind: 'meeting_report',
    appointmentId: data.appointmentId || entity.referenceId || '',
    meetingTitle: data.meetingTitle || entity.title || 'Rapport de réunion',
    summary: data.summary || { whatHappened: entity.summary || '', keyPoints: [] },
    decisions: asArray(data.decisions),
    myActions: asArray(data.myActions),
    othersActions: asArray(data.othersActions),
    opportunities: asArray(data.opportunities),
    risks: asArray(data.risks),
    recommendations: asArray(data.recommendations),
    meetingSessionId: data.meetingSessionId || '',
    recordingId: data.recordingId || '',
    source: data.source || 'manual',
    autoGenerated: data.autoGenerated === true,
    privacyNotice: data.privacyNotice || 'Aucune action externe automatique.',
  };
}

async function listMeetingReports({ userId, limit = 20, models = {} } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const rows = await findMany(M.DailyPersonalBrief, { userId: uid, kind: 'meeting_report' }, { sort: { generatedAt: -1 }, limit: 100 });
  return rows
    .filter((row) => String(row.userId) === uid)
    .sort((left, right) => new Date(right.generatedAt || 0) - new Date(left.generatedAt || 0))
    .slice(0, Math.min(100, Math.max(1, Number(limit) || 20)))
    .map(serializeMeetingReport);
}

async function getLatestPreparationForAppointment({ userId, appointmentId, models = {} } = {}) {
  const uid = requireUserId(userId);
  const aid = String(appointmentId || '').trim();
  if (!aid) return null;
  const M = resolveModels(models);
  const row = await findOneLean(M.MeetingPreparationBrief, { userId: uid, appointmentId: aid }, { sort: { generatedAt: -1 } });
  return row && String(row.userId) === uid ? serializePreparationBrief(row) : null;
}

module.exports = {
  INSIGHT_CATEGORIES,
  analyzeText,
  classifyInsight,
  createLiveInsights,
  generateMeetingReport,
  getLatestPreparationForAppointment,
  listLiveInsights,
  listMeetingReports,
  listPreparationBriefs,
  normalizeAppointmentInput,
  prepareMeetingBrief,
  serializeMeetingReport,
  serializePreparationBrief,
};
