const MeetingSession = require('../models/MeetingSession');
const MeetingIntelligence = require('../models/MeetingIntelligence');
const Customer = require('../models/Customer');
const BusinessTask = require('../models/BusinessTask');
const BusinessDocument = require('../models/BusinessDocument');
const enterpriseMemoryService = require('./enterpriseMemoryService');
const {
  asArray,
  buildDecisions,
  buildOpenActions,
  buildOpportunities,
  buildRisks,
  findOneLean,
  invalidInput,
  isValidObjectId,
  normalizeNow,
  normalizeSearchText,
  requireObjectId,
  resolveModels,
  safeFindLean,
  toPlain,
} = require('./aiExperience/experienceCore');

function relatedLabel(session = {}, customer = null) {
  return customer?.name || session.title || 'cette réunion';
}

async function prepareMeeting({
  companyId,
  userId,
  meetingId = null,
  customerId = null,
  teamId = '',
  teamIds = [],
  isManager = false,
  levels = [],
  models = {},
  policy = null,
  now = new Date(),
} = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const at = normalizeNow(now);
  let session = null;

  if (meetingId) {
    if (!isValidObjectId(meetingId)) throw invalidInput('Identifiant de réunion invalide.');
    session = await findOneLean(M.MeetingSession, { _id: String(meetingId), companyId: normalizedCompanyId });
    if (!session) {
      const error = new Error('Séance introuvable.');
      error.status = 404;
      error.code = 'MEETING_NOT_FOUND';
      throw error;
    }
  } else if (customerId && isValidObjectId(customerId)) {
    const sessions = await safeFindLean(M.MeetingSession, {
      companyId: normalizedCompanyId,
      customerId: String(customerId),
      status: { $nin: ['cancelled', 'deleted', 'expired'] },
    }, { sort: { scheduledAt: 1, createdAt: -1 }, limit: 20 });
    const upcoming = sessions.find((item) => {
      const date = item.scheduledAt || item.startedAt;
      return date && new Date(date).getTime() >= at.getTime() - 3600000;
    });
    session = upcoming || sessions[0] || null;
  }

  const resolvedCustomerId = customerId && isValidObjectId(customerId)
    ? String(customerId)
    : (session?.customerId ? String(session.customerId) : null);
  const customer = resolvedCustomerId
    ? await findOneLean(M.Customer, { _id: resolvedCustomerId, companyId: normalizedCompanyId })
    : null;

  if (!session && customer) {
    const sessions = await safeFindLean(M.MeetingSession, { companyId: normalizedCompanyId, customerId: resolvedCustomerId }, { sort: { scheduledAt: -1, createdAt: -1 }, limit: 20 });
    session = sessions.find((item) => item.scheduledAt && new Date(item.scheduledAt) >= at) || sessions[0] || null;
  }

  const customerName = customer?.name || session?.title || '';
  const sessionFilter = { companyId: normalizedCompanyId };
  if (resolveCustomerId(resolvedCustomerId, session)) sessionFilter.customerId = resolveCustomerId(resolvedCustomerId, session);
  const [allCustomerSessions, memories, allDocuments, allTasks] = await Promise.all([
    resolvedCustomerId || session?._id
      ? safeFindLean(M.MeetingSession, sessionFilter, { sort: { scheduledAt: -1, startedAt: -1 }, limit: 40 })
      : Promise.resolve([]),
    enterpriseMemoryService.listMemories({
      companyId: normalizedCompanyId,
      userId,
      teamId,
      teamIds,
      isManager,
      levels,
      customerId: resolvedCustomerId,
      limit: 120,
      models: M,
    }),
    safeFindLean(M.BusinessDocument, { companyId: normalizedCompanyId, archivedAt: null }, { sort: { updatedAt: -1 }, limit: 80 }),
    safeFindLean(M.BusinessTask, { companyId: normalizedCompanyId, status: { $in: ['todo', 'in_progress', 'blocked'] } }, { sort: { dueAt: 1, updatedAt: -1 }, limit: 150 }),
  ]);

  const relatedSessions = [...new Map(
    [session, ...asArray(allCustomerSessions)].filter(Boolean).map((item) => [String(item._id), toPlain(item)])
  ).values()];
  const sessionIds = relatedSessions.map((item) => String(item._id));
  const intelligence = sessionIds.length
    ? await safeFindLean(M.MeetingIntelligence, { companyId: normalizedCompanyId, meetingId: { $in: sessionIds } }, { sort: { generatedAt: -1, createdAt: -1 }, limit: 80 })
    : [];

  const plainIntelligence = asArray(intelligence).map(toPlain);
  const decisions = buildDecisions(plainIntelligence, relatedSessions);
  const risks = buildRisks(plainIntelligence, relatedSessions);
  const opportunities = buildOpportunities(plainIntelligence, relatedSessions);
  const meetingActions = buildOpenActions(plainIntelligence, relatedSessions);
  const nameTokens = normalizeSearchText(customerName).split(/[^a-z0-9]+/).filter((token) => token.length >= 4);
  const relatedTasks = asArray(allTasks).map(toPlain).filter((task) => {
    if (!nameTokens.length) return false;
    const haystack = normalizeSearchText(`${task.title} ${task.description}`);
    return nameTokens.some((token) => haystack.includes(token));
  }).slice(0, 15);

  const openTasks = [
    ...meetingActions.map((action) => ({
      id: action.id,
      title: action.task,
      owner: action.owner || '',
      deadline: action.deadline || '',
      dueAt: action.dueAt || null,
      priority: action.priority || 'normal',
      status: action.status || 'todo',
      source: 'meeting',
      meetingId: action.meetingId,
    })),
    ...relatedTasks.map((task) => ({
      id: String(task._id || ''),
      title: task.title,
      description: task.description || '',
      owner: task.assigneeId ? String(task.assigneeId) : '',
      dueAt: task.dueAt || null,
      priority: task.priority || 'normal',
      status: task.status || 'todo',
      source: 'task',
    })),
  ];

  const customerMemories = asArray(memories).filter((memory) => {
    if (!resolvedCustomerId) return memory.memoryLevel !== 'client' || nameTokens.length === 0;
    if (String(memory.customerId || '') === resolvedCustomerId) return true;
    if (nameTokens.length && normalizeSearchText(`${memory.title} ${memory.content}`).includes(normalizeSearchText(customerName))) return true;
    return false;
  });
  const previousNotes = customerMemories.slice(0, 12).map((memory) => ({
    id: String(memory._id || ''),
    kind: memory.kind || 'summary',
    title: memory.title || 'Note',
    content: String(memory.content || '').slice(0, 700),
    memoryLevel: memory.memoryLevel || 'company',
    encrypted: Boolean(memory.encrypted),
    date: memory.validFrom || memory.createdAt || null,
  }));

  const documents = asArray(allDocuments).map(toPlain).map((doc) => {
    const haystack = normalizeSearchText(`${doc.title} ${doc.content}`);
    const relevant = nameTokens.some((token) => haystack.includes(token))
      || (session?.title && normalizeSearchText(session.title).split(/[^a-z0-9]+/).some((token) => token.length >= 4 && haystack.includes(token)));
    return relevant ? {
      id: String(doc._id || ''),
      title: doc.title,
      category: doc.category || 'note',
      excerpt: String(doc.content || '').slice(0, 240),
      updatedAt: doc.updatedAt || doc.createdAt || null,
      relevance: 'mots-clés client ou réunion',
    } : null;
  }).filter(Boolean).slice(0, 10);

  const history = relatedSessions.map((item) => {
    const intel = plainIntelligence.find((entry) => String(entry.meetingId) === String(item._id)) || null;
    return {
      meetingId: String(item._id || ''),
      title: item.title || intel?.understanding?.mainTopic || 'Réunion',
      date: item.scheduledAt || item.startedAt || item.endedAt || intel?.generatedAt || null,
      status: item.status || 'scheduled',
      summary: intel?.summaries?.executive || intel?.summaries?.quick || '',
    };
  }).sort((left, right) => new Date(right.date || 0) - new Date(left.date || 0));

  const recommendedAgenda = [];
  if (decisions.length) recommendedAgenda.push('Retour sur les dernières décisions');
  if (openTasks.length) recommendedAgenda.push('Avancement des actions et engagements ouverts');
  if (risks.length) recommendedAgenda.push('Points de vigilance et risques');
  if (opportunities.length) recommendedAgenda.push('Opportunités à explorer');
  if (customer?.notes) recommendedAgenda.push('Contexte et attentes du client');
  recommendedAgenda.push('Prochaines étapes et responsabilités');

  const questionsToAsk = [
    ...risks.slice(0, 3).map((risk) => `Comment traiter le risque : ${risk.description.slice(0, 140)} ?`),
    ...openTasks.slice(0, 3).map((task) => `Où en est l’engagement « ${task.title.slice(0, 120)} » ?`),
    ...(opportunities.length ? [opportunities[0].description.slice(0, 140) + ' : quelles sont les prochaines étapes ?'] : []),
  ].slice(0, 8);
  if (!questionsToAsk.length) questionsToAsk.push('Quel est l’objectif prioritaire de cette réunion ?');

  const lastDecisions = decisions.slice(0, 8);
  const completenessMissing = [];
  if (!session) completenessMissing.push('meeting');
  if (!customer) completenessMissing.push('customer');
  if (!plainIntelligence.length) completenessMissing.push('meeting_intelligence');
  if (!customerMemories.length) completenessMissing.push('memory');

  const summaryText = customer
    ? `Client ${customer.name} (${customer.status || 'statut inconnu'})${customer.notes ? ` : ${String(customer.notes).slice(0, 240)}` : ''}. ${relatedSessions.length} réunion(s), ${lastDecisions.length} décision(s) et ${openTasks.length} tâche(s) ouverte(s) accessible(s).`
    : session
      ? `Réunion « ${session.title || 'Réunion'} »${session.scheduledAt ? ` prévue le ${new Date(session.scheduledAt).toISOString().slice(0, 10)}` : ''}. Aucun client associé ou disponible.`
      : 'Aucune réunion ou client sélectionné dans les données accessibles.';

  return {
    generatedAt: at.toISOString(),
    meeting: session ? {
      id: String(session._id || ''),
      title: session.title || 'Réunion',
      status: session.status || 'scheduled',
      scheduledAt: session.scheduledAt || null,
      startedAt: session.startedAt || null,
      objectives: session.objectives || '',
      customerId: session.customerId || resolvedCustomerId || null,
    } : null,
    customer: customer ? {
      id: String(customer._id || ''),
      name: customer.name || 'Client',
      email: customer.email || '',
      phone: customer.phone || '',
      status: customer.status || 'active',
      tags: asArray(customer.tags),
      notes: customer.notes || '',
    } : null,
    customerSummary: summaryText,
    history,
    lastDecisions,
    openTasks,
    opportunities: opportunities.slice(0, 8),
    risks: risks.slice(0, 8),
    documents,
    previousNotes,
    recommendedAgenda,
    questionsToAsk,
    reminders: [
      ...openTasks.filter((task) => task.dueAt || task.deadline).slice(0, 5).map((task) => `Suivre l’engagement : ${task.title}${task.owner ? ` (${task.owner})` : ''}`),
      ...risks.filter((risk) => ['critical', 'high'].includes(risk.severity)).slice(0, 3).map((risk) => `Point de vigilance : ${risk.description.slice(0, 160)}`),
    ],
    privacyNotice: 'Préparation générée uniquement à partir des données accessibles selon vos droits. Les mémoires sensibles restent chiffrées et les suggestions sont indicatives.',
    completeness: {
      complete: completenessMissing.length === 0,
      missing: completenessMissing,
      note: completenessMissing.length
        ? 'Certaines données manquent (client, réunion, analyse ou mémoire). La préparation peut être partielle.'
        : 'Toutes les sources principales accessibles ont été utilisées.',
    },
  };
}

function resolveCustomerId(customerId, session) {
  if (customerId && isValidObjectId(customerId)) return String(customerId);
  if (session?.customerId && isValidObjectId(session.customerId)) return String(session.customerId);
  return null;
}

module.exports = {
  prepareMeeting,
  preparePreMeetingAssistant: prepareMeeting,
};
