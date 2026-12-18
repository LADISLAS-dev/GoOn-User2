const DailyBrief = require('../models/DailyBrief');
const { buildDashboardFromSnapshot, buildHomeDashboard } = require('./aiHomeService');
const {
  asArray,
  dayBounds,
  dayKey,
  findClientsToContact,
  invalidInput,
  isValidObjectId,
  loadExecutiveSnapshot,
  normalizeNow,
  parseTimezoneOffsetMinutes,
  resolveModels,
  safeFindLean,
  toPlain,
} = require('./aiExperience/experienceCore');
const meetingTransactionService = require('./meetingTransactionService');

const BRIEF_HISTORY_LIMIT = 60;
const BRIEF_TTL_DAYS = 365;

function addDays(date, days) {
  return new Date(new Date(date).getTime() + days * 86400000);
}

function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toISOString().slice(11, 16);
}

function buildBriefRecommendations({ dashboard, clientsToContact, now }) {
  const recommendations = [];
  const add = (type, priority, text, action = '') => {
    if (recommendations.length >= 8) return;
    recommendations.push({
      id: `rec-${recommendations.length + 1}`,
      type,
      priority,
      text,
      action,
      source: 'goon_rules',
      requiresValidation: true,
      disclaimer: 'Recommandation automatique calculée à partir des données disponibles, à valider par votre jugement.',
    });
  };
  const at = normalizeNow(now);
  const nextMeeting = (dashboard.nextMeetings || [])[0];
  if (nextMeeting) {
    add('prepare_meeting', 'high', `Préparer la réunion « ${nextMeeting.title} »${nextMeeting.scheduledAt ? ` prévue le ${new Date(nextMeeting.scheduledAt).toISOString().slice(0, 10)} à ${formatTime(nextMeeting.scheduledAt)}` : ''}.`, 'premeeting');
  }
  const urgent = dashboard.urgentTasks || [];
  if (urgent.length) {
    add('urgent_task', 'high', `Traiter en priorité : ${urgent.slice(0, 3).map((task) => `« ${task.title} »`).join(', ')}.`, 'tasks');
  }
  const followUps = dashboard.promises || [];
  if (followUps.length) {
    add('follow_up', 'normal', `${followUps.length} engagement(s) de réunion restent à suivre, dont « ${followUps[0].task} »${followUps[0].owner ? ` (${followUps[0].owner})` : ''}.`, 'followup');
  }
  if (clientsToContact.length) {
    add('contact_client', 'normal', `Reprendre contact avec ${clientsToContact.slice(0, 3).map((client) => client.name).join(', ')} : aucun échange récent détecté.`, 'crm');
  }
  const highRisks = (dashboard.risks || []).filter((risk) => ['critical', 'high'].includes(risk.severity));
  if (highRisks.length) {
    add('risk', 'high', `Surveiller le risque « ${highRisks[0].description.slice(0, 140)} » détecté dans une réunion récente.`, 'risks');
  }
  if ((dashboard.opportunities || []).length) {
    add('opportunity', 'normal', `Explorer l’opportunité « ${dashboard.opportunities[0].description.slice(0, 140)} ».`, 'opportunities');
  }
  if (!recommendations.length) {
    add('organize_day', 'low', 'Aucune urgence détectée. Utilisez ce temps pour préparer vos prochaines réunions ou interroger votre historique.', 'brain');
  }
  const bounded = recommendations.slice(0, 8);
  return bounded.map((item) => ({ ...item, generatedAt: at.toISOString() }));
}

function buildAgendaItems(dashboard = {}, now = new Date()) {
  const items = [];
  for (const meeting of asArray(dashboard.meetings)) {
    items.push({
      id: `meeting:${meeting.id}`,
      type: 'meeting',
      title: meeting.title,
      at: meeting.scheduledAt || meeting.startedAt || null,
      time: formatTime(meeting.scheduledAt || meeting.startedAt),
      durationSec: meeting.durationSec || 0,
      status: meeting.status,
      customerId: meeting.customerId || null,
    });
  }
  for (const task of asArray(dashboard.urgentTasks).slice(0, 5)) {
    items.push({
      id: `task:${task.id}`,
      type: 'task',
      title: task.title,
      at: task.dueAt || null,
      time: formatTime(task.dueAt),
      priority: task.priority,
      status: task.status,
    });
  }
  return items.sort((left, right) => new Date(left.at || 0) - new Date(right.at || 0)).slice(0, 20);
}

async function buildDailyBrief({
  companyId,
  userId,
  now = new Date(),
  timezoneOffsetMinutes = 0,
  models = {},
  trigger = 'api',
} = {}) {
  const M = resolveModels(models);
  const offset = parseTimezoneOffsetMinutes(timezoneOffsetMinutes);
  const at = normalizeNow(now);
  const bounds = dayBounds(at, offset);
  const snapshot = await loadExecutiveSnapshot({
    companyId,
    userId,
    now: at,
    timezoneOffsetMinutes: offset,
    models: M,
  });
  const dashboard = buildDashboardFromSnapshot(snapshot, { userId });
  const clientsToContact = findClientsToContact(snapshot.customers, snapshot.sessions, at);
  const criticalTasks = (dashboard.urgentTasks || []).filter((task) => task.overdue || ['urgent', 'high'].includes(task.priority) || task.dueAt);
  const followUps = (dashboard.promises || []).map((action) => ({
    id: action.id,
    type: 'promise',
    title: action.task,
    owner: action.owner || '',
    deadline: action.deadline || '',
    dueAt: action.dueAt || null,
    meetingId: action.meetingId,
    meetingTitle: action.meetingTitle,
    status: action.status,
  }));
  const recommendations = buildBriefRecommendations({ dashboard, clientsToContact, now: at });
  const missing = [...(dashboard.dataCompleteness?.missing || [])];
  if (!asArray(dashboard.opportunities).length) missing.push('opportunities');
  if (!asArray(dashboard.risks).length) missing.push('risks');
  const completeness = {
    complete: missing.length === 0,
    missing: [...new Set(missing)],
    note: missing.length
      ? 'Le briefing est basé sur les données actuellement disponibles dans GoOn. Certaines sections peuvent être incomplètes.'
      : 'Toutes les sources principales disponibles ont été utilisées.',
  };
  const summary = [
    `Briefing du ${bounds.dateKey}.`,
    dashboard.daySummary?.text || '',
    followUps.length ? `${followUps.length} engagement(s) à suivre.` : '',
    clientsToContact.length ? `${clientsToContact.length} client(s) à recontacter.` : '',
  ].filter(Boolean).join(' ').slice(0, 2000);

  return {
    companyId: String(companyId),
    userId: userId ? String(userId) : null,
    dateKey: bounds.dateKey,
    timezoneOffsetMinutes: offset,
    status: completeness.complete ? 'ready' : 'partial',
    trigger,
    summary,
    sections: {
      agenda: buildAgendaItems(dashboard, at),
      meetings: dashboard.nextMeetings || [],
      clientsToContact,
      criticalTasks,
      followUps,
      opportunities: dashboard.opportunities || [],
      risks: dashboard.risks || [],
      usefulDocuments: dashboard.recentDocuments || [],
      recommendations,
    },
    metrics: {
      ...(dashboard.metrics || {}),
      clientsToContact: clientsToContact.length,
      criticalTasks: criticalTasks.length,
      followUps: followUps.length,
      recommendations: recommendations.length,
    },
    productivityScore: dashboard.productivityScore?.score ?? 0,
    completeness,
    generatedAt: at.toISOString(),
    expiresAt: addDays(at, BRIEF_TTL_DAYS),
  };
}

async function createWithSession(Model, data, session) {
  if (session) {
    const [created] = await Model.create([data], { session });
    return created;
  }
  return Model.create(data);
}

async function findExistingBrief(Model, { companyId, userId, dateKey: key }) {
  if (!Model || typeof Model.findOne !== 'function') return null;
  let query = Model.findOne({ companyId: String(companyId), userId: String(userId), dateKey: key });
  if (query && typeof query.lean === 'function') query = query.lean();
  return (await query) || null;
}

async function generateDailyBrief({
  companyId,
  userId,
  now = new Date(),
  timezoneOffsetMinutes = 0,
  models = {},
  trigger = 'api',
  force = false,
  session = null,
  idempotencyKey = '',
} = {}) {
  if (!isValidObjectId(companyId) || !isValidObjectId(userId)) {
    throw invalidInput('Identifiants entreprise/utilisateur invalides pour le briefing.');
  }
  const M = resolveModels(models);
  const Model = M.DailyBrief;
  const offset = parseTimezoneOffsetMinutes(timezoneOffsetMinutes);
  const at = normalizeNow(now);
  const key = dayKey(at, offset);
  const existing = await findExistingBrief(Model, { companyId, userId, dateKey: key });
  if (existing && !force) {
    return { brief: existing, reused: true, dateKey: key };
  }
  const data = await buildDailyBrief({ companyId, userId, now: at, timezoneOffsetMinutes: offset, models: M, trigger });
  data.idempotencyKey = String(idempotencyKey || `${companyId}:${userId}:${key}`).slice(0, 180);
  if (existing) {
    const options = { new: true };
    if (session) options.session = session;
    const updated = await Model.findOneAndUpdate(
      { companyId: String(companyId), userId: String(userId), dateKey: key },
      { $set: data },
      options
    );
    return { brief: updated || { ...existing, ...data }, reused: false, regenerated: true, dateKey: key };
  }
  const created = await createWithSession(Model, data, session);
  return { brief: created, reused: false, dateKey: key };
}

async function getOrGenerateDailyBrief(input = {}) {
  return generateDailyBrief(input);
}

async function getDailyBriefForDate({
  companyId,
  userId,
  date = new Date(),
  timezoneOffsetMinutes = 0,
  models = {},
  generateIfMissing = true,
  trigger = 'api',
} = {}) {
  if (!isValidObjectId(companyId) || !isValidObjectId(userId)) {
    throw invalidInput('Identifiants entreprise/utilisateur invalides pour le briefing.');
  }
  const M = resolveModels(models);
  const offset = parseTimezoneOffsetMinutes(timezoneOffsetMinutes);
  const key = dayKey(date, offset);
  const existing = await findExistingBrief(M.DailyBrief, { companyId, userId, dateKey: key });
  if (existing) return { brief: existing, reused: true, dateKey: key };
  if (!generateIfMissing) return { brief: null, reused: false, dateKey: key };
  return generateDailyBrief({ companyId, userId, now: date, timezoneOffsetMinutes: offset, models: M, trigger });
}

async function listDailyBriefs({
  companyId,
  userId,
  limit = 30,
  models = {},
} = {}) {
  if (!isValidObjectId(companyId) || !isValidObjectId(userId)) {
    throw invalidInput('Identifiants entreprise/utilisateur invalides pour l’historique des briefings.');
  }
  const M = resolveModels(models);
  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), BRIEF_HISTORY_LIMIT);
  const rows = await safeFindLean(M.DailyBrief, {
    companyId: String(companyId),
    userId: String(userId),
  }, { sort: { dateKey: -1, createdAt: -1 }, limit: safeLimit });
  return rows.map(toPlain);
}

async function runMorningBriefSweep({
  now = new Date(),
  models = {},
  limit = 200,
  trigger = 'scheduled',
} = {}) {
  const M = resolveModels(models);
  const Company = models.Company || require('../models/company');
  const Employee = models.Employee || require('../models/Employee');
  const at = normalizeNow(now);
  const companies = await safeFindLean(Company, {}, { limit: Math.min(Math.max(Number(limit) || 200, 1), 500) });
  const generated = [];
  const skipped = [];
  for (const company of companies) {
    const companyPlain = toPlain(company) || {};
    const companyId = String(companyPlain._id || companyPlain.id || '');
    if (!isValidObjectId(companyId)) continue;
    const userIds = new Set();
    if (isValidObjectId(companyPlain.ownerId)) userIds.add(String(companyPlain.ownerId));
    const employees = await safeFindLean(Employee, { companyId, status: 'active' }, { limit: 200 });
    for (const employee of employees) {
      const plain = toPlain(employee) || {};
      if (isValidObjectId(plain.userId)) userIds.add(String(plain.userId));
    }
    for (const userId of userIds) {
      try {
        const brief = await meetingTransactionService.executeMeetingAction({
          action: 'ai.daily_brief.generate',
          work: async (txSession) => {
            const result = await generateDailyBrief({
              companyId,
              userId,
              now: at,
              models: M,
              trigger,
              session: txSession,
            });
            return result;
          },
          event: (result) => (result?.reused ? null : {
            eventType: 'ai.brief.generated',
            aggregateType: 'daily_brief',
            aggregateId: String(result?.brief?._id || `${companyId}:${userId}:${result?.dateKey || dayKey(at)}`),
            payload: {
              companyId,
              meetingId: null,
              actorId: userId,
              data: { dateKey: result?.dateKey || dayKey(at), reused: Boolean(result?.reused), trigger },
            },
          }),
        });
        if (brief?.result?.reused) skipped.push({ companyId, userId, reason: 'ALREADY_GENERATED' });
        else generated.push({ companyId, userId, dateKey: brief?.result?.dateKey || dayKey(at), briefId: String(brief?.result?.brief?._id || '') });
      } catch (error) {
        skipped.push({ companyId, userId, reason: String(error?.code || error?.message || 'FAILED').slice(0, 100) });
      }
    }
  }
  return { generatedCount: generated.length, skippedCount: skipped.length, generated, skipped, date: dayKey(at) };
}

module.exports = {
  BRIEF_HISTORY_LIMIT,
  buildAgendaItems,
  buildBriefRecommendations,
  buildDailyBrief,
  dailyBriefService: {
    generateDailyBrief,
    getOrGenerateDailyBrief,
    getDailyBriefForDate,
    listDailyBriefs,
    runMorningBriefSweep,
  },
  generateDailyBrief,
  getDailyBriefForDate,
  getOrGenerateDailyBrief,
  listDailyBriefs,
  runMorningBriefSweep,
};
