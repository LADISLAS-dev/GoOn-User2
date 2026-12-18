const personalAssistantService = require('./personalAssistantService');
const personalMemoryService = require('./personalMemoryService');
const {
  asArray,
  dayKey,
  findMany,
  findOneLean,
  invalid,
  normalizeText,
  requireUserId,
  resolveModels,
  serializeEntity,
  toPlain,
  truncate,
  upsertOne,
} = require('./personalAssistant/personalCore');

function dateOf(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizePersonalAppointment(raw) {
  const item = toPlain(raw) || {};
  const startAt = dateOf(item.startAt || item.date);
  return {
    id: String(item._id || item.id || ''),
    source: 'personal',
    title: truncate(item.title || item.serviceName || 'Rendez-vous', 160),
    startAt: startAt ? startAt.toISOString() : null,
    location: truncate(item.location || '', 200),
    videoLink: truncate(item.videoLink || '', 500),
    status: String(item.status || 'planned').toLowerCase(),
    reminderMinutesBefore: Number(item.reminderMinutesBefore) || 0,
    durationMinutes: Number(item.durationMinutes) || 60,
  };
}

function normalizeGoonAppointment(raw) {
  const item = toPlain(raw) || {};
  const startAt = dateOf(item.date || item.startAt);
  const selections = asArray(item.serviceSelections).map((selection) => selection?.name).filter(Boolean);
  return {
    id: String(item._id || item.id || ''),
    source: 'goon',
    title: truncate(selections.join(', ') || item.title || item.message || 'Rendez-vous GoOn', 160),
    startAt: startAt ? startAt.toISOString() : null,
    location: truncate(item.location || '', 200),
    videoLink: '',
    status: String(item.status || 'pending').toLowerCase(),
    employerName: truncate(item.companyName || '', 160),
  };
}

async function collectPersonalContext({ userId, companyId = null, models = {}, now = new Date() } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const at = now instanceof Date ? now : new Date(now);
  const safeFind = async (Model, filter, options) => {
    try {
      if (!Model || typeof Model.find !== 'function') return [];
      return await findMany(Model, filter, options);
    } catch (_) {
      return [];
    }
  };
  const [personalRows, goonSentRows, taskRows, reportRows] = await Promise.all([
    safeFind(M.PersonalAppointment, { userId: uid }, { limit: 200 }),
    safeFind(M.Appointment, { senderId: uid }, { limit: 200 }),
    safeFind(M.BusinessTask, companyId ? { companyId } : { createdBy: uid }, { limit: 200 }),
    safeFind(M.DailyPersonalBrief, { userId: uid, kind: 'meeting_report' }, { limit: 30 }),
  ]);
  const personalAppointments = personalRows
    .filter((row) => String(row.userId) === uid)
    .map(normalizePersonalAppointment)
    .filter((item) => item.startAt);
  const goonAppointments = goonSentRows
    .filter((row) => String(row.senderId) === uid)
    .map(normalizeGoonAppointment)
    .filter((item) => item.startAt);
  const appointments = [...personalAppointments, ...goonAppointments]
    .filter((item) => !['cancelled', 'rejected', 'no_show'].includes(item.status))
    .sort((left, right) => new Date(left.startAt) - new Date(right.startAt));
  const todayKey = dayKey(at);
  const todayAppointments = appointments.filter((item) => dayKey(new Date(item.startAt)) === todayKey);
  const upcomingAppointments = appointments.filter((item) => new Date(item.startAt).getTime() >= at.getTime() - 3600000).slice(0, 20);
  const tasks = taskRows
    .filter((row) => !companyId || String(row.companyId) === String(companyId))
    .map((row) => {
      const plain = toPlain(row) || {};
      return {
        id: String(plain._id || plain.id || ''),
        title: truncate(plain.title || 'Tâche', 160),
        status: String(plain.status || 'todo').toLowerCase(),
        priority: String(plain.priority || 'normal').toLowerCase(),
        dueAt: plain.dueAt ? new Date(plain.dueAt).toISOString() : null,
      };
    });
  const openTasks = tasks.filter((task) => ['todo', 'in_progress', 'blocked'].includes(task.status));
  const reports = reportRows
    .filter((row) => String(row.userId) === uid)
    .sort((left, right) => new Date(right.generatedAt || 0) - new Date(left.generatedAt || 0));
  return {
    userId: uid,
    companyId: companyId || null,
    now: at,
    appointments,
    todayAppointments,
    upcomingAppointments,
    tasks,
    openTasks,
    reports,
  };
}

function serializeBrief(doc) {
  const entity = serializeEntity(doc);
  const data = entity.data && typeof entity.data === 'object' ? entity.data : {};
  return { ...entity, ...data, data };
}

async function generateDailyPersonalBrief({
  userId,
  companyId = null,
  userName = '',
  appointments = [],
  tasks = [],
  followUps = [],
  opportunities = [],
  models = {},
  now = new Date(),
} = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const at = now instanceof Date ? now : new Date(now);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now: at });
  personalAssistantService.assertAssistantActive(assistant);
  const isFrench = String(assistant.language || 'fr').toLowerCase().startsWith('fr');
  const normalizedAppointments = asArray(appointments).map((item) => {
    const plain = toPlain(item) || {};
    const start = dateOf(plain.startAt || plain.date);
    return {
      id: String(plain.id || plain._id || plain.appointmentId || ''),
      source: plain.source || 'personal',
      title: truncate(plain.title || plain.serviceName || 'Rendez-vous', 160),
      startAt: start ? start.toISOString() : null,
      location: truncate(plain.location || '', 200),
      videoLink: truncate(plain.videoLink || '', 400),
      status: String(plain.status || 'planned').toLowerCase(),
    };
  }).filter((item) => item.startAt);
  const normalizedTasks = asArray(tasks).map((item) => {
    const plain = toPlain(item) || {};
    return {
      id: String(plain.id || plain._id || ''),
      title: truncate(plain.title || 'Tâche', 160),
      status: String(plain.status || 'todo').toLowerCase(),
      priority: String(plain.priority || 'normal').toLowerCase(),
      dueAt: plain.dueAt ? new Date(plain.dueAt).toISOString() : null,
    };
  });
  const openTasks = normalizedTasks.filter((task) => ['todo', 'in_progress', 'blocked'].includes(task.status));
  const priorities = buildPriorities({ appointments: normalizedAppointments, openTasks, followUps, at, isFrench });
  const counts = {
    appointments: normalizedAppointments.length,
    tasks: openTasks.length,
    followUps: asArray(followUps).length,
    opportunities: asArray(opportunities).length,
  };
  const safeName = truncate(userName || assistant.userName || '', 60);
  const greeting = isFrench
    ? `${safeName ? `Bonjour ${safeName}` : 'Bonjour'}.`
    : `${safeName ? `Hello ${safeName}` : 'Hello'}.`;
  const summary = isFrench
    ? `Aujourd’hui : ${counts.appointments} rendez-vous, ${counts.tasks} tâche${counts.tasks > 1 ? 's' : ''} importante${counts.tasks > 1 ? 's' : ''}, ${counts.followUps} suivi${counts.followUps > 1 ? 's' : ''} client${counts.followUps > 1 ? 's' : ''}, ${counts.opportunities} opportunité${counts.opportunities > 1 ? 's' : ''} détectée${counts.opportunities > 1 ? 's' : ''}.`
    : `Today: ${counts.appointments} appointment${counts.appointments === 1 ? '' : 's'}, ${counts.tasks} important task${counts.tasks === 1 ? '' : 's'}, ${counts.followUps} client follow-up${counts.followUps === 1 ? '' : 's'}, ${counts.opportunities} detected opportunit${counts.opportunities === 1 ? 'y' : 'ies'}.`;
  const key = dayKey(at);
  const data = {
    userId: uid,
    companyId: companyId || assistant.companyId || null,
    kind: 'morning_brief',
    referenceId: key,
    dateKey: key,
    title: isFrench ? 'Brief personnel du jour' : 'Daily personal brief',
    summary,
    greeting,
    appointments: normalizedAppointments.slice(0, 12),
    tasks: openTasks.slice(0, 12),
    followUps: asArray(followUps).slice(0, 8).map((item) => (typeof item === 'string' ? { label: truncate(item, 200) } : item)),
    opportunities: asArray(opportunities).slice(0, 8).map((item) => (typeof item === 'string' ? { label: truncate(item, 200) } : item)),
    priorities,
    counts,
    assistantName: assistant.name,
    generatedAt: at,
  };
  const saved = await upsertOne(M.DailyPersonalBrief, { userId: uid, kind: 'morning_brief', referenceId: key }, {
    ...data,
    data,
  }, { now: at });
  return serializeBrief(saved || data);
}

function buildPriorities({ appointments = [], openTasks = [], followUps = [], at = new Date(), isFrench = true } = {}) {
  const items = [];
  const upcoming = asArray(appointments)
    .filter((item) => item.startAt && new Date(item.startAt).getTime() >= at.getTime() - 3600000)
    .sort((left, right) => new Date(left.startAt) - new Date(right.startAt));
  if (upcoming[0]) {
    items.push({ kind: 'appointment', title: upcoming[0].title, at: upcoming[0].startAt, label: isFrench ? `Préparer : ${upcoming[0].title}` : `Prepare: ${upcoming[0].title}` });
  }
  const sortedTasks = [...asArray(openTasks)].sort((left, right) => {
    const leftOverdue = left.dueAt && new Date(left.dueAt).getTime() < at.getTime();
    const rightOverdue = right.dueAt && new Date(right.dueAt).getTime() < at.getTime();
    if (leftOverdue !== rightOverdue) return leftOverdue ? -1 : 1;
    return new Date(left.dueAt || Number.MAX_SAFE_INTEGER) - new Date(right.dueAt || Number.MAX_SAFE_INTEGER);
  });
  for (const task of sortedTasks.slice(0, 3)) {
    items.push({
      kind: 'task',
      title: task.title,
      at: task.dueAt,
      overdue: Boolean(task.dueAt && new Date(task.dueAt).getTime() < at.getTime()),
      label: isFrench ? `Traiter : ${task.title}` : `Handle: ${task.title}`,
    });
  }
  for (const followUp of asArray(followUps).slice(0, 2)) {
    const label = typeof followUp === 'string' ? followUp : (followUp.title || followUp.label || followUp.message || '');
    if (!label) continue;
    items.push({ kind: 'follow_up', title: truncate(label, 160), label: isFrench ? `Relancer : ${truncate(label, 120)}` : `Follow up: ${truncate(label, 120)}` });
  }
  return items.slice(0, 5);
}

async function generateDailyReflection({
  userId,
  companyId = null,
  meetingsCompleted = [],
  goalsReached = [],
  tasksCompleted = [],
  blockers = [],
  recommendations = [],
  models = {},
  now = new Date(),
} = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const at = now instanceof Date ? now : new Date(now);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now: at });
  const isFrench = String(assistant.language || 'fr').toLowerCase().startsWith('fr');
  const completed = asArray(meetingsCompleted).map((item) => (typeof item === 'string' ? item : (item.title || item.label || JSON.stringify(item)))).filter(Boolean);
  const goals = asArray(goalsReached).map((item) => (typeof item === 'string' ? item : (item.title || item.label || JSON.stringify(item)))).filter(Boolean);
  const tasks = asArray(tasksCompleted).map((item) => (typeof item === 'string' ? item : (item.title || item.label || JSON.stringify(item)))).filter(Boolean);
  const blocked = asArray(blockers).map((item) => (typeof item === 'string' ? item : (item.title || item.label || JSON.stringify(item)))).filter(Boolean);
  const suggestions = asArray(recommendations).map((item) => truncate(item, 300)).filter(Boolean);
  const computedRecommendations = suggestions.length ? suggestions : [
    isFrench ? 'Préparez votre prochaine réunion dès ce soir.' : 'Prepare your next meeting tonight.',
    isFrench ? 'Relancez les suivis clients encore ouverts.' : 'Follow up on open client threads.',
  ];
  const summary = isFrench
    ? `${completed.length} réunion${completed.length > 1 ? 's' : ''} réalisée${completed.length > 1 ? 's' : ''}, ${goals.length} objectif${goals.length > 1 ? 's' : ''} atteint${goals.length > 1 ? 's' : ''}, ${tasks.length} tâche${tasks.length > 1 ? 's' : ''} terminée${tasks.length > 1 ? 's' : ''}, ${blocked.length} point${blocked.length > 1 ? 's' : ''} bloquant${blocked.length > 1 ? 's' : ''}.`
    : `${completed.length} meeting${completed.length === 1 ? '' : 's'} completed, ${goals.length} goal${goals.length === 1 ? '' : 's'} reached, ${tasks.length} task${tasks.length === 1 ? '' : 's'} done, ${blocked.length} blocker${blocked.length === 1 ? '' : 's'}.`;
  const key = dayKey(at);
  const data = {
    userId: uid,
    companyId: companyId || assistant.companyId || null,
    kind: 'evening_reflection',
    referenceId: key,
    dateKey: key,
    title: isFrench ? 'Réflexion du soir' : 'Daily reflection',
    summary,
    meetingsCompleted: completed,
    goalsReached: goals,
    tasksCompleted: tasks,
    blockers: blocked,
    recommendations: computedRecommendations,
    generatedAt: at,
  };
  const saved = await upsertOne(M.DailyPersonalBrief, { userId: uid, kind: 'evening_reflection', referenceId: key }, {
    ...data,
    data,
  }, { now: at });
  return serializeBrief(saved || data);
}

async function getPersonalDashboard({ userId, companyId = null, models = {}, now = new Date() } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const at = now instanceof Date ? now : new Date(now);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now: at });
  const [briefs, suggestionRows, memoryRows, coachRows, reports] = await Promise.all([
    findMany(M.DailyPersonalBrief, { userId: uid }, { sort: { generatedAt: -1 }, limit: 100 }),
    findMany(M.PersonalSuggestion, { userId: uid }, { sort: { createdAt: -1 }, limit: 100 }),
    findMany(M.PersonalMemory, { userId: uid }, { sort: { updatedAt: -1 }, limit: 100 }),
    findMany(M.PersonalCoachReport, { userId: uid }, { sort: { generatedAt: -1 }, limit: 10 }),
    findMany(M.DailyPersonalBrief, { userId: uid, kind: 'meeting_report' }, { sort: { generatedAt: -1 }, limit: 20 }),
  ]);
  const own = (row) => String(row.userId) === uid;
  const sortedBriefs = briefs.filter(own).sort((left, right) => new Date(right.generatedAt || 0) - new Date(left.generatedAt || 0));
  const latestMorning = sortedBriefs.find((row) => row.kind === 'morning_brief' && row.dateKey === dayKey(at)) || sortedBriefs.find((row) => row.kind === 'morning_brief') || null;
  const latestReflection = sortedBriefs.find((row) => row.kind === 'evening_reflection' && row.dateKey === dayKey(at)) || sortedBriefs.find((row) => row.kind === 'evening_reflection') || null;
  const suggestions = suggestionRows.filter(own).sort((left, right) => new Date(right.createdAt || 0) - new Date(left.createdAt || 0));
  const memories = memoryRows.filter(own).sort((left, right) => new Date(right.updatedAt || 0) - new Date(left.updatedAt || 0));
  const coachReports = coachRows.filter(own).sort((left, right) => new Date(right.generatedAt || 0) - new Date(left.generatedAt || 0));
  const reportList = reports.filter(own).map((row) => serializeBrief(row));
  return {
    assistant,
    today: {
      dateKey: dayKey(at),
      brief: latestMorning ? serializeBrief(latestMorning) : null,
      reflection: latestReflection ? serializeBrief(latestReflection) : null,
    },
    counts: {
      pendingSuggestions: suggestions.filter((row) => row.status === 'pending').length,
      suggestions: suggestions.length,
      memories: memories.length,
      reports: reportList.length,
      upcomingAppointments: asArray(latestMorning?.data?.appointments).filter((item) => item.startAt && new Date(item.startAt).getTime() >= at.getTime()).length,
    },
    suggestions: suggestions.slice(0, 20).map((row) => serializeEntity(row)),
    memories: memories.slice(0, 20).map((row) => serializeEntity(row)),
    reports: reportList.slice(0, 10),
    coach: coachReports[0] ? serializeEntity(coachReports[0]) : null,
    privacy: {
      mode: assistant.privacyMode,
      permissions: assistant.permissions,
      externalActionsRequireValidation: true,
    },
  };
}

module.exports = {
  collectPersonalContext,
  generateDailyPersonalBrief,
  generateDailyReflection,
  getPersonalDashboard,
  normalizeGoonAppointment,
  normalizePersonalAppointment,
  serializeBrief,
};
