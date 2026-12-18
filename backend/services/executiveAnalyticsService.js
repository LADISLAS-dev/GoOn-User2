const enterpriseMemoryService = require('./enterpriseMemoryService');
const {
  asArray,
  buildOpenActions,
  dayKey,
  invalidInput,
  isValidObjectId,
  normalizeNow,
  parseTimezoneOffsetMinutes,
  requireObjectId,
  resolveModels,
  safeFindLean,
  toPlain,
} = require('./aiExperience/experienceCore');

const SCOPES = Object.freeze(['user', 'team', 'company']);
const PERIOD_DAYS = Object.freeze({ week: 7, month: 30, quarter: 90 });
const MAX_TREND_DAYS = 30;

function normalizePeriod({ periodDays, period, from, to, now = new Date() } = {}) {
  const at = normalizeNow(now);
  let end = to ? new Date(to) : at;
  if (!Number.isFinite(end.getTime())) throw invalidInput('Date de fin invalide.');
  let days = Number(periodDays);
  if (!Number.isFinite(days) || days <= 0) {
    const key = String(period || 'month').toLowerCase();
    days = PERIOD_DAYS[key] || 30;
  }
  days = Math.min(Math.max(Math.round(days), 1), 365);
  let start = from ? new Date(from) : new Date(end.getTime() - days * 86400000);
  if (!Number.isFinite(start.getTime())) throw invalidInput('Date de début invalide.');
  if (start.getTime() > end.getTime()) throw invalidInput('La période est invalide : la date de début dépasse la date de fin.');
  return { start, end, days: Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000)) };
}

function normalizeScope(scope) {
  const value = String(scope || 'company').trim().toLowerCase();
  if (!SCOPES.includes(value)) throw invalidInput('Portée analytique invalide. Valeurs acceptées : user, team, company.');
  return value;
}

function average(values = []) {
  const numbers = values.map(Number).filter(Number.isFinite);
  if (!numbers.length) return null;
  return Math.round((numbers.reduce((sum, item) => sum + item, 0) / numbers.length) * 100) / 100;
}

function withinPeriod(date, period) {
  if (!date) return false;
  const time = new Date(date).getTime();
  return Number.isFinite(time) && time >= period.start.getTime() && time <= period.end.getTime();
}

function buildTrends({ sessions, intelligence, tasks, period, timezoneOffsetMinutes = 0 }) {
  const days = Math.min(period.days, MAX_TREND_DAYS);
  const buckets = new Map();
  const endKey = dayKey(period.end, timezoneOffsetMinutes);
  for (let index = days - 1; index >= 0; index -= 1) {
    const date = new Date(period.end.getTime() - index * 86400000);
    const key = dayKey(date, timezoneOffsetMinutes);
    if (key > endKey) continue;
    buckets.set(key, { date: key, meetings: 0, analyzedMeetings: 0, completedTasks: 0, decisions: 0, actions: 0 });
  }
  for (const session of sessions) {
    const key = dayKey(session.scheduledAt || session.startedAt || session.createdAt, timezoneOffsetMinutes);
    if (buckets.has(key)) buckets.get(key).meetings += 1;
  }
  const analyzedIds = new Set(intelligence.map((intel) => String(intel.meetingId || '')));
  for (const session of sessions) {
    const key = dayKey(session.scheduledAt || session.startedAt || session.createdAt, timezoneOffsetMinutes);
    if (buckets.has(key) && analyzedIds.has(String(session._id))) buckets.get(key).analyzedMeetings += 1;
  }
  for (const intel of intelligence) {
    const key = dayKey(intel.generatedAt || intel.completedAt || intel.createdAt, timezoneOffsetMinutes);
    if (!buckets.has(key)) continue;
    buckets.get(key).decisions += asArray(intel.decisions).length;
    buckets.get(key).actions += asArray(intel.actions).length;
  }
  for (const task of tasks) {
    if (task.status !== 'done') continue;
    const key = dayKey(task.completedAt || task.updatedAt || task.createdAt, timezoneOffsetMinutes);
    if (buckets.has(key)) buckets.get(key).completedTasks += 1;
  }
  return [...buckets.values()];
}

async function buildExecutiveAnalytics({
  companyId,
  userId = null,
  scope = 'company',
  periodDays,
  period,
  from,
  to,
  teamMemberIds = [],
  teamId = '',
  models = {},
  timezoneOffsetMinutes = 0,
  isManager = false,
  isOwner = false,
  access = null,
  now = new Date(),
} = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedScope = normalizeScope(scope);
  const resolvedAccess = access || null;
  const owner = Boolean(isOwner || resolvedAccess?.isOwner);
  const manager = Boolean(isManager || owner || resolvedAccess?.role?.key === 'manager' || asArray(resolvedAccess?.role?.permissions).includes('ai:analytics:read'));
  if (normalizedScope === 'company' && !manager) {
    const error = new Error('La vue entreprise des analyses exécutives est réservée aux rôles autorisés.');
    error.status = 403;
    error.code = 'ANALYTICS_SCOPE_DENIED';
    throw error;
  }
  const at = normalizeNow(now);
  const resolvedPeriod = normalizePeriod({ periodDays, period, from, to, now: at });
  const normalizedUserId = userId && isValidObjectId(userId) ? String(userId) : null;
  const teamMembers = [...new Set(
    [teamId ? null : null, ...asArray(teamMemberIds)]
      .map((id) => String(id || '').trim())
      .filter((id) => isValidObjectId(id))
  )];
  if (normalizedScope === 'team' && !teamMembers.length && normalizedUserId) teamMembers.push(normalizedUserId);

  const sessionFilter = { companyId: normalizedCompanyId };
  const taskFilter = { companyId: normalizedCompanyId };
  if (normalizedScope === 'user' && normalizedUserId) {
    sessionFilter.ownerId = normalizedUserId;
    taskFilter.$or = [{ createdBy: normalizedUserId }, { assigneeId: normalizedUserId }];
  } else if (normalizedScope === 'team') {
    sessionFilter.ownerId = { $in: teamMembers };
    taskFilter.$or = [{ createdBy: { $in: teamMembers } }, { assigneeId: { $in: teamMembers } }];
  }

  const [sessionsRaw, tasksRaw, memories, customers] = await Promise.all([
    safeFindLean(M.MeetingSession, {
      ...sessionFilter,
      status: { $nin: ['cancelled', 'deleted', 'expired'] },
      $or: [
        { scheduledAt: { $gte: resolvedPeriod.start, $lte: resolvedPeriod.end } },
        { startedAt: { $gte: resolvedPeriod.start, $lte: resolvedPeriod.end } },
        { createdAt: { $gte: resolvedPeriod.start, $lte: resolvedPeriod.end } },
      ],
    }, { sort: { scheduledAt: -1, createdAt: -1 }, limit: 500 }),
    safeFindLean(M.BusinessTask, taskFilter, { sort: { updatedAt: -1 }, limit: 500 }),
    enterpriseMemoryService.listMemories({
      companyId: normalizedCompanyId,
      userId: normalizedUserId,
      teamId,
      teamIds: teamMembers,
      isManager: manager,
      limit: 300,
      models: M,
      decrypt: false,
    }),
    safeFindLean(M.Customer, { companyId: normalizedCompanyId }, { limit: 300 }),
  ]);

  const sessions = asArray(sessionsRaw).map(toPlain).filter((session) => {
    const date = session.scheduledAt || session.startedAt || session.createdAt;
    return !date || withinPeriod(date, resolvedPeriod);
  });
  const sessionIds = sessions.map((session) => String(session._id || ''));
  const intelligenceRaw = sessionIds.length
    ? await safeFindLean(M.MeetingIntelligence, {
      companyId: normalizedCompanyId,
      meetingId: { $in: sessionIds },
    }, { sort: { generatedAt: -1, createdAt: -1 }, limit: 500 })
    : [];
  const intelligence = asArray(intelligenceRaw).map(toPlain);
  const tasks = asArray(tasksRaw).map(toPlain);
  const actions = buildOpenActions(intelligence, sessions);
  const customerList = asArray(customers).map(toPlain);

  const completedMeetings = sessions.filter((session) => ['completed', 'ready', 'archived'].includes(session.status));
  const totalMeetingSeconds = sessions.reduce((sum, session) => sum + (Number(session.durationSec) || 0), 0);
  const tasksDone = tasks.filter((task) => task.status === 'done');
  const tasksOpen = tasks.filter((task) => ['todo', 'in_progress', 'blocked'].includes(task.status));
  const opportunities = intelligence.flatMap((intel) => asArray(intel.opportunities));
  const risks = intelligence.flatMap((intel) => asArray(intel.risks));
  const decisions = intelligence.flatMap((intel) => asArray(intel.decisions));
  const allActions = intelligence.flatMap((intel) => asArray(intel.actions));
  const overdueActions = allActions.filter((action) => action.dueAt && new Date(action.dueAt).getTime() < at.getTime() && !['done', 'cancelled'].includes(action.status));
  const ownedActions = allActions.filter((action) => action.owner).length;
  const scores = intelligence.map((intel) => Number(intel.insights?.meetingScore)).filter(Number.isFinite);
  const confidences = intelligence.map((intel) => Number(intel.confidence)).filter(Number.isFinite);
  const commercialMeetings = intelligence.filter((intel) => ['commercial', 'vente', 'support', 'projet'].includes(String(intel.understanding?.meetingType || '').toLowerCase())).length;
  const highRisks = risks.filter((risk) => ['critical', 'high'].includes(risk.severity)).length;
  const completionRate = tasks.length ? Math.round((tasksDone.length / tasks.length) * 100) / 100 : null;
  const commitmentCompletionRate = allActions.length
    ? Math.round((allActions.filter((action) => ['done', 'cancelled'].includes(action.status)).length / allActions.length) * 100) / 100
    : null;
  const priorityCustomers = customerList.filter((customer) => customer.isFavorite || asArray(customer.tags).some((tag) => ['vip', 'prioritaire', 'priority'].includes(String(tag).toLowerCase()))).length;
  const activeCustomers = customerList.filter((customer) => customer.status === 'active').length;

  const trends = buildTrends({
    sessions,
    intelligence,
    tasks,
    period: resolvedPeriod,
    timezoneOffsetMinutes: parseTimezoneOffsetMinutes(timezoneOffsetMinutes),
  });

  const dashes = {
    user: { activity: { meetings: sessions.length, tasks: tasks.length, memories: memories.length }, scopeNote: 'Activité de l’utilisateur connecté.' },
    team: {
      activity: { meetings: sessions.length, tasks: tasks.length, memories: memories.length },
      teamMemberIds: teamMembers,
      scopeNote: teamMembers.length
        ? 'Activité agrégée des membres d’équipe fournis ou identifiés.'
        : 'Aucun membre d’équipe spécifique fourni ; seule l’activité de l’utilisateur connecté est incluse.',
    },
    company: {
      activity: { meetings: sessions.length, tasks: tasks.length, memories: memories.length },
      scopeNote: 'Activité agrégée sur l’ensemble des données accessibles de l’entreprise.',
    },
  };

  return {
    scope: normalizedScope,
    availableScopes: [...SCOPES],
    period: {
      days: resolvedPeriod.days,
      from: resolvedPeriod.start.toISOString(),
      to: resolvedPeriod.end.toISOString(),
    },
    generatedAt: at.toISOString(),
    activity: {
      meetingsTotal: sessions.length,
      meetingsCompleted: completedMeetings.length,
      meetingsAnalyzed: intelligence.filter((intel) => intel.status === 'ready').length,
      meetingHours: Math.round((totalMeetingSeconds / 3600) * 10) / 10,
      tasksTotal: tasks.length,
      tasksDone: tasksDone.length,
      tasksOpen: tasksOpen.length,
      openActions: actions.length,
      decisions: decisions.length,
      memoryCount: memories.length,
      customersTotal: customerList.length,
      activeCustomers,
      activityByScope: dashes,
    },
    salesPerformance: {
      opportunitiesDetected: opportunities.length,
      commercialMeetings,
      priorityCustomers,
      activeCustomers,
      followUpsOpen: actions.length,
      potentialValueLabels: opportunities.map((item) => item.potentialValue).filter(Boolean).slice(0, 10),
    },
    meetingQuality: {
      averageMeetingScore: average(scores),
      sampleSize: scores.length,
      averageExtractionConfidence: average(confidences),
      participationInsight: 'La qualité est estimée par le pipeline d’intelligence (décisions, actions, participation, risques).',
      highRisks,
    },
    commitments: {
      actionsTotal: allActions.length,
      actionsOwned: ownedActions,
      actionsOverdue: overdueActions.length,
      actionsCompletionRate: commitmentCompletionRate,
      tasksCompletionRate: completionRate,
      openFollowUps: actions.length,
    },
    trends,
    explanations: {
      activity: {
        definition: 'Volume de réunions, tâches et mémoires sur la période sélectionnée.',
        calculation: 'Comptage des enregistrements accessibles sur la période ; les heures de réunion utilisent durationSec.',
        limits: 'Ne mesure pas le temps de travail réel hors GoOn ni la valeur produite.',
      },
      salesPerformance: {
        definition: 'Indicateurs commerciaux dérivés des réunions analysées et du CRM.',
        calculation: 'Comptage des opportunités, réunions commerciales, clients prioritaires et suivis ouverts.',
        limits: 'Les montants ne sont pas additionnés car les valeurs sont souvent textuelles ; aucun chiffre d’affaires n’est déduit.',
      },
      meetingQuality: {
        definition: 'Qualité estimée des réunions analysées.',
        calculation: 'Moyenne des scores meetingScore et des confidences d’extraction renseignés par le pipeline IA.',
        limits: 'Score indicatif et approximatif ; dépend des transcriptions et de l’extraction IA.',
      },
      commitments: {
        definition: 'Suivi des actions et tâches engagées.',
        calculation: 'Ratio d’actions terminées/annulées et de tâches terminées ; comptage des retards via dueAt.',
        limits: 'Seules les actions extraites et les tâches saisies dans GoOn sont comptées.',
      },
      trends: {
        definition: 'Évolution quotidienne sur les 30 derniers jours maximum de la période.',
        calculation: 'Regroupement par jour des réunions, analyses, décisions, actions et tâches terminées.',
        limits: 'Les dates manquantes ne sont pas imputées ; les jours sans donnée restent à zéro.',
      },
    },
    limits: [
      'Les analyses reposent uniquement sur les données accessibles dans GoOn pour votre rôle et votre entreprise.',
      'Les indicateurs IA sont approximatifs et ne remplacent pas une analyse financière ou juridique.',
      'La portée équipe dépend des identifiants de membres fournis ou disponibles.',
      'Aucune comparaison inter-entreprises n’est effectuée afin de respecter l’isolation multi-tenant.',
    ],
    dataCompleteness: {
      complete: Boolean(sessions.length || tasks.length || memories.length),
      note: sessions.length || tasks.length || memories.length
        ? 'Analyse calculée à partir des données disponibles sur la période.'
        : 'Aucune donnée sur la période : les indicateurs sont à zéro ou nuls.',
    },
    disclaimer: 'Tableaux de bord indicatifs destinés au pilotage ; vérifiez les sources avant toute décision importante.',
  };
}

module.exports = {
  PERIOD_DAYS,
  SCOPES,
  buildExecutiveAnalytics,
  buildTrends,
  normalizePeriod,
  normalizeScope,
};
