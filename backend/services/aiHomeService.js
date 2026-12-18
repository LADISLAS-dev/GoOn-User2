const {
  WIDGET_KEYS,
  asArray,
  buildDecisions,
  buildOpenActions,
  buildOpportunities,
  buildPriorityCustomers,
  buildRisks,
  computeProductivityScore,
  dayKey,
  findClientsToContact,
  invalidInput,
  loadExecutiveSnapshot,
  normalizeMeeting,
  normalizeNow,
  normalizeTask,
  parseTimezoneOffsetMinutes,
  round,
  toPlain,
} = require('./aiExperience/experienceCore');
const AIExperiencePreference = require('../models/AIExperiencePreference');

const DEFAULT_WIDGETS = Object.freeze(WIDGET_KEYS.map((key, index) => ({
  key,
  enabled: true,
  order: index,
  size: ['productivityScore', 'daySummary'].includes(key) ? 'small' : 'medium',
})));

function normalizeWidgetPreferences(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const rawWidgets = Array.isArray(source.widgets)
    ? source.widgets
    : (Array.isArray(input) ? input : null);
  if (!rawWidgets) throw invalidInput('La liste des widgets est obligatoire.');
  if (rawWidgets.length > WIDGET_KEYS.length + 5) throw invalidInput('Trop de widgets fournis.');
  const byKey = new Map();
  rawWidgets.forEach((item, index) => {
    const raw = typeof item === 'string' ? { key: item } : (item && typeof item === 'object' ? item : null);
    if (!raw) throw invalidInput('Widget invalide.');
    const key = String(raw.key || '').trim();
    if (!WIDGET_KEYS.includes(key)) throw invalidInput(`Widget inconnu : ${key || '(vide)'}`);
    if (byKey.has(key)) return;
    byKey.set(key, {
      key,
      enabled: raw.enabled !== false,
      order: Number.isFinite(Number(raw.order)) ? Math.max(0, Math.min(100, Math.round(Number(raw.order)))) : index,
      size: ['small', 'medium', 'large'].includes(raw.size) ? raw.size : 'medium',
    });
  });
  const missing = WIDGET_KEYS.filter((key) => !byKey.has(key)).map((key, index) => ({
    key,
    enabled: false,
    order: rawWidgets.length + index,
    size: 'medium',
  }));
  return [...byKey.values(), ...missing]
    .sort((left, right) => left.order - right.order)
    .map((widget, index) => ({ ...widget, order: index }));
}

async function getWidgetPreferences({ companyId, userId, models = {} } = {}) {
  const Model = models.AIExperiencePreference || AIExperiencePreference;
  try {
    let query = Model.findOne({ companyId, userId });
    if (query && typeof query.lean === 'function') query = query.lean();
    const existing = await query;
    if (existing && Array.isArray(existing.widgets) && existing.widgets.length) {
      return {
        widgets: normalizeWidgetPreferences({ widgets: existing.widgets }),
        source: 'user',
        updatedAt: existing.updatedAt || null,
        version: existing.version || 1,
      };
    }
  } catch (_) {}
  return { widgets: normalizeWidgetPreferences({ widgets: DEFAULT_WIDGETS }), source: 'default', updatedAt: null, version: 1 };
}

async function saveWidgetPreferences({ companyId, userId, widgets, models = {}, actorId = null, session = null } = {}) {
  const Model = models.AIExperiencePreference || AIExperiencePreference;
  const normalized = normalizeWidgetPreferences({ widgets });
  const update = {
    $set: { widgets: normalized, updatedBy: actorId || userId || null },
    $setOnInsert: { companyId, userId },
    $inc: { version: 1 },
  };
  const options = { upsert: true, new: true, setDefaultsOnInsert: true };
  if (session) options.session = session;
  if (typeof Model.findOneAndUpdate !== 'function') {
    const created = await Model.create({ companyId, userId, widgets: normalized, updatedBy: actorId || userId || null });
    return { widgets: normalized, source: 'user', updatedAt: created?.updatedAt || new Date(), version: 1 };
  }
  const saved = await Model.findOneAndUpdate({ companyId, userId }, update, options);
  return {
    widgets: normalized,
    source: 'user',
    updatedAt: saved?.updatedAt || new Date(),
    version: saved?.version || 1,
  };
}

function buildDashboardFromSnapshot(snapshot = {}, { userId = null } = {}) {
  const {
    now,
    sessions = [],
    todaySessions = [],
    intelligence = [],
    tasks = [],
    customers = [],
    documents = [],
    notifications = [],
    appointments = [],
    intelligenceByMeeting = new Map(),
    bounds,
    timezoneOffsetMinutes = 0,
  } = snapshot;
  const at = normalizeNow(now);
  const normalizedMeetings = asArray(sessions).map((session) => normalizeMeeting(session, intelligenceByMeeting.get(String(session._id || '')) || null));
  const upcoming = normalizedMeetings
    .filter((meeting) => {
      const date = meeting.scheduledAt || meeting.startedAt;
      return date && new Date(date).getTime() >= at.getTime() - 3600000 && !['completed', 'ready', 'archived', 'cancelled'].includes(meeting.status);
    })
    .sort((left, right) => new Date(left.scheduledAt || left.startedAt || 0) - new Date(right.scheduledAt || right.startedAt || 0))
    .slice(0, 8);
  const todayMeetings = normalizedMeetings.filter((meeting) => {
    const date = meeting.scheduledAt || meeting.startedAt;
    return date && new Date(date) >= bounds.start && new Date(date) <= bounds.end;
  });

  const normalizedTasks = asArray(tasks).map((task) => {
    const plain = normalizeTask(task);
    if (plain.dueAt) {
      plain.overdue = new Date(plain.dueAt).getTime() < at.getTime() && !['done', 'cancelled'].includes(plain.status);
    }
    return plain;
  });
  const openTasks = normalizedTasks.filter((task) => ['todo', 'in_progress', 'blocked'].includes(task.status));
  const urgentTasks = openTasks
    .filter((task) => task.overdue || ['urgent', 'high'].includes(task.priority) || (task.dueAt && new Date(task.dueAt).getTime() <= at.getTime() + 2 * 86400000))
    .sort((left, right) => {
      const leftDue = left.dueAt ? new Date(left.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
      const rightDue = right.dueAt ? new Date(right.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
      return leftDue - rightDue;
    })
    .slice(0, 12);

  const openActions = buildOpenActions(intelligence, sessions);
  const promises = openActions.slice(0, 12);
  const decisions = buildDecisions(intelligence, sessions);
  const pendingDecisions = decisions.slice(0, 8);
  const priorityCustomers = buildPriorityCustomers(customers, sessions, intelligence);
  const opportunities = buildOpportunities(intelligence, sessions).slice(0, 8);
  const risks = buildRisks(intelligence, sessions).slice(0, 10);
  const clientsToContact = findClientsToContact(customers, sessions, at).slice(0, 8);

  const reminders = [
    ...asArray(notifications).map((notification) => {
      const plain = toPlain(notification) || {};
      return {
        id: String(plain._id || ''),
        source: 'notification',
        title: plain.title || 'Rappel',
        message: plain.message || '',
        priority: plain.priority || 'normal',
        date: plain.createdAt || null,
        read: Boolean(plain.read),
      };
    }),
    ...openTasks.filter((task) => task.dueAt && new Date(task.dueAt).getTime() <= at.getTime() + 3 * 86400000).map((task) => ({
      id: task.id,
      source: 'task',
      title: 'Échéance tâche',
      message: task.title,
      priority: task.priority,
      date: task.dueAt,
      read: false,
    })),
    ...upcoming.slice(0, 5).map((meeting) => ({
      id: meeting.id,
      source: 'meeting',
      title: 'Réunion à venir',
      message: meeting.title,
      priority: 'normal',
      date: meeting.scheduledAt,
      read: false,
    })),
    ...asArray(appointments).slice(0, 5).map((appointment) => {
      const plain = toPlain(appointment) || {};
      return {
        id: String(plain._id || ''),
        source: 'appointment',
        title: 'Rendez-vous',
        message: plain.message || 'Rendez-vous planifié',
        priority: 'normal',
        date: plain.date || plain.createdAt || null,
        read: false,
      };
    }),
  ].sort((left, right) => new Date(left.date || 0) - new Date(right.date || 0)).slice(0, 15);

  const recentDocuments = asArray(documents).map((raw) => {
    const doc = toPlain(raw) || {};
    return {
      id: String(doc._id || ''),
      title: doc.title || 'Document',
      category: doc.category || 'note',
      updatedAt: doc.updatedAt || doc.createdAt || null,
      excerpt: String(doc.content || '').slice(0, 180),
    };
  }).slice(0, 8);

  const productivityScore = computeProductivityScore({
    tasks: normalizedTasks,
    intelligence,
    meetings: normalizedMeetings,
    actions: openActions,
    now: at,
  });

  const totalTodayMeetings = todayMeetings.length;
  const daySummaryCounts = {
    meetingsToday: totalTodayMeetings,
    upcomingMeetings: upcoming.length,
    openTasks: openTasks.length,
    urgentTasks: urgentTasks.length,
    promises: promises.length,
    pendingDecisions: pendingDecisions.length,
    priorityCustomers: priorityCustomers.length,
    opportunities: opportunities.length,
    risks: risks.length,
    reminders: reminders.length,
    recentDocuments: recentDocuments.length,
    openActions: openActions.length,
    memoryCount: Number(snapshot.memoryCount || 0),
  };
  const missing = [];
  if (!asArray(sessions).length) missing.push('meetings');
  if (!normalizedTasks.length) missing.push('tasks');
  if (!asArray(customers).length) missing.push('customers');
  if (!asArray(intelligence).length) missing.push('meeting_intelligence');
  if (!asArray(documents).length) missing.push('documents');
  if (!Number(snapshot.memoryCount || 0)) missing.push('memory');

  const daySummaryText = totalTodayMeetings || openTasks.length || pendingDecisions.length
    ? `Aujourd’hui : ${totalTodayMeetings} réunion(s) planifiée(s), ${openTasks.length} tâche(s) ouverte(s) dont ${urgentTasks.length} prioritaire(s), ${promises.length} engagement(s) à suivre et ${risks.length} risque(s) ouvert(s).`
    : 'Aucune activité planifiée aujourd’hui dans les données disponibles. Vous pouvez préparer vos prochaines réunions ou interroger votre historique.';

  const daySummary = {
    date: bounds.dateKey,
    text: daySummaryText,
    counts: daySummaryCounts,
    hasData: Boolean(asArray(sessions).length || normalizedTasks.length || asArray(intelligence).length || asArray(customers).length),
  };

  const dataCompleteness = {
    complete: missing.length === 0,
    missing,
    note: missing.length
      ? 'Certaines données ne sont pas encore disponibles dans GoOn ; le tableau de bord peut être partiel.'
      : 'Toutes les sources principales sont disponibles.',
  };

  const widgetData = {
    daySummary,
    nextMeetings: upcoming,
    urgentTasks,
    promises,
    pendingDecisions,
    priorityCustomers,
    opportunities,
    risks,
    reminders,
    recentDocuments,
    productivityScore,
  };
  const defaultWidgets = normalizeWidgetPreferences({ widgets: DEFAULT_WIDGETS });

  const sections = {
    daySummary,
    nextMeetings: upcoming,
    meetings: todayMeetings.length ? todayMeetings : upcoming,
    urgentTasks,
    promises,
    pendingDecisions,
    priorityCustomers,
    opportunities,
    risks,
    reminders,
    recentDocuments,
    productivityScore,
    clientsToContact,
  };

  return {
    date: bounds.dateKey,
    generatedAt: at.toISOString(),
    timezoneOffsetMinutes,
    userId: userId ? String(userId) : null,
    ...sections,
    widgets: defaultWidgets,
    widgetData,
    metrics: daySummaryCounts,
    dataCompleteness,
  };
}

async function buildHomeDashboard({
  companyId,
  userId,
  now = new Date(),
  timezoneOffsetMinutes = 0,
  models = {},
} = {}) {
  const offset = parseTimezoneOffsetMinutes(timezoneOffsetMinutes);
  const snapshot = await loadExecutiveSnapshot({
    companyId,
    userId,
    now: normalizeNow(now),
    timezoneOffsetMinutes: offset,
    models,
  });
  const dashboard = buildDashboardFromSnapshot(snapshot, { userId });
  const preferences = await getWidgetPreferences({ companyId, userId, models });
  const widgetConfig = preferences.widgets;
  return {
    ...dashboard,
    widgets: widgetConfig.map((widget) => ({
      ...widget,
      label: widget.key,
      data: dashboard.widgetData[widget.key] ?? null,
    })),
    preferencesSource: preferences.source,
  };
}

module.exports = {
  DEFAULT_WIDGETS,
  WIDGET_KEYS,
  buildDashboardFromSnapshot,
  buildHomeDashboard,
  getWidgetPreferences,
  normalizeWidgetPreferences,
  saveWidgetPreferences,
};
