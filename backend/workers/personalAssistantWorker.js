const { createBaseWorker } = require('./workerRuntime');
const User = require('../models/User');
const { notificationEngine } = require('../services/notificationEngine');
const { extractPreferredPushTokens } = require('../utils/pushTokenSelection');
const { getUserNotificationLanguage } = require('../utils/notificationLocalization');
const personalAssistantService = require('../services/personalAssistantService');
const dailyCompanionService = require('../services/dailyCompanionService');
const meetingCompanionService = require('../services/meetingCompanionService');
const personalSuggestionService = require('../services/personalSuggestionService');
const { PERSONAL_REMINDER_OPTIONS } = require('../services/personalAppointmentService');
const {
  asArray,
  dayKey,
  findMany,
  findOneLean,
  normalizeLanguage,
  resolveModels,
  toPlain,
} = require('../services/personalAssistant/personalCore');

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

function copyFor(language, fr, en) {
  return normalizeLanguage(language) === 'fr' ? fr : en;
}

async function defaultNotifyUser({ userId, title, message, data = {}, idempotencyKey }) {
  const user = await User.findById(userId).select('_id language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations').lean();
  if (!user) return null;
  const tokens = extractPreferredPushTokens(user);
  return notificationEngine.notify({
    receiver: user,
    notification: {
      senderType: 'system',
      senderName: 'GoOn Assistant',
      title,
      message,
      type: 'personal_assistant',
      status: data.section || 'update',
      read: false,
      metadata: { ...data },
      idempotencyKey: idempotencyKey || `personal-assistant:${userId}:${data.section || 'update'}:${Date.now()}`,
    },
    data: { ...data, type: 'personal_assistant' },
    pushOptions: { tokens },
    skipDelivery: tokens.length === 0,
  });
}

async function runPersonalAssistantSweep({
  now = new Date(),
  models = {},
  limit = 200,
  notifyUser = defaultNotifyUser,
  generateMorningBrief = dailyCompanionService.generateDailyPersonalBrief,
  generateReflection = dailyCompanionService.generateDailyReflection,
  prepareBrief = meetingCompanionService.prepareMeetingBrief,
  buildContextSuggestions = personalSuggestionService.buildContextSuggestions,
  createSuggestion = personalSuggestionService.createPersonalSuggestion,
} = {}) {
  const at = now instanceof Date ? now : new Date(now);
  const M = resolveModels(models);
  const assistants = await findMany(M.PersonalAIAssistant, { active: true }, { limit });
  const summary = { checked: 0, briefs: 0, reflections: 0, preparations: 0, suggestions: 0, notifications: 0, errors: 0 };
  const tomorrow = new Date(at.getTime() + 24 * 3600000).toISOString().slice(0, 10);

  for (const rawAssistant of assistants) {
    const assistant = personalAssistantService.serializeAssistant(toPlain(rawAssistant) || {});
    if (!assistant.userId) continue;
    summary.checked += 1;
    try {
      if (assistant.active === false) continue;
      const context = await dailyCompanionService.collectPersonalContext({
        userId: assistant.userId,
        companyId: assistant.companyId || null,
        models: M,
        now: at,
      });
      const language = normalizeLanguage(assistant.language);
      const today = dayKey(at);
      const offset = Number(assistant.preferences?.timezoneOffsetMinutes);
      const hour = new Date(at.getTime() + (Number.isFinite(offset) ? offset * 60000 : 0)).getUTCHours();
      const morningRows = await findMany(M.DailyPersonalBrief, { userId: assistant.userId, kind: 'morning_brief' }, { limit: 10 });
      const hasMorning = morningRows.some((row) => String(row.userId) === String(assistant.userId) && row.dateKey === today);
      if (!hasMorning) {
        const brief = await generateMorningBrief({
          userId: assistant.userId,
          companyId: assistant.companyId || null,
          appointments: context.todayAppointments.length ? context.todayAppointments : context.upcomingAppointments.slice(0, 8),
          tasks: context.openTasks,
          followUps: [],
          opportunities: [],
          models: M,
          now: at,
        });
        summary.briefs += 1;
        await notifyUser({
          userId: assistant.userId,
          title: copyFor(language, 'Votre brief du jour est prêt', 'Your daily brief is ready'),
          message: copyFor(language, 'Ouvrez votre assistant personnel pour voir vos priorités.', 'Open your personal assistant to see your priorities.'),
          data: { section: 'today', personalBriefId: String(brief.id || brief._id || ''), personalSection: 'today' },
          idempotencyKey: `personal-brief:${assistant.userId}:${today}`,
        }).catch(() => null);
        summary.notifications += 1;
      }

      if (hour >= 18) {
        const reflectionRows = await findMany(M.DailyPersonalBrief, { userId: assistant.userId, kind: 'evening_reflection' }, { limit: 10 });
        const hasReflection = reflectionRows.some((row) => String(row.userId) === String(assistant.userId) && row.dateKey === today);
        if (!hasReflection) {
          await generateReflection({
            userId: assistant.userId,
            companyId: assistant.companyId || null,
            meetingsCompleted: context.todayAppointments.filter((item) => new Date(item.startAt).getTime() < at.getTime()).map((item) => item.title),
            tasksCompleted: context.tasks.filter((task) => task.status === 'done').map((task) => task.title),
            blockers: context.openTasks.filter((task) => task.status === 'blocked').map((task) => task.title),
            models: M,
            now: at,
          });
          summary.reflections += 1;
        }
      }

      const soonAppointments = context.upcomingAppointments.filter((item) => {
        const time = new Date(item.startAt).getTime();
        return time >= at.getTime() && time <= at.getTime() + 60 * 60000;
      });
      for (const appointment of soonAppointments.slice(0, 5)) {
        const key = appointment.id || `manual:${appointment.title}`;
        const existingBrief = await findOneLean(M.MeetingPreparationBrief, { userId: assistant.userId, referenceKey: key });
        if (existingBrief) continue;
        const brief = await prepareBrief({
          userId: assistant.userId,
          appointment: { ...appointment, startAt: appointment.startAt },
          appointmentId: appointment.source === 'personal' ? appointment.id : '',
          companyId: assistant.companyId || null,
          models: M,
          now: at,
        });
        summary.preparations += 1;
        await notifyUser({
          userId: assistant.userId,
          title: copyFor(language, 'Préparation disponible', 'Preparation available'),
          message: copyFor(language, `Votre réunion « ${appointment.title} » commence bientôt. Le brief est prêt.`, `Your meeting "${appointment.title}" starts soon. The brief is ready.`),
          data: { section: 'meetings', personalBriefId: String(brief.id || brief._id || ''), personalSection: 'meetings', appointmentId: appointment.id || '' },
          idempotencyKey: `personal-prep:${assistant.userId}:${key}:${appointment.startAt}`,
        }).catch(() => null);
        summary.notifications += 1;
      }

      const candidates = buildContextSuggestions({ appointments: context.upcomingAppointments, tasks: context.openTasks, reports: context.reports, now: at });
      const existingSuggestions = await findMany(M.PersonalSuggestion, { userId: assistant.userId }, { limit: 100 });
      for (const candidate of candidates) {
        const duplicate = existingSuggestions.some((item) => String(item.userId) === String(assistant.userId)
          && item.type === candidate.type
          && String(item.sourceId || '') === String(candidate.sourceId || '')
          && item.title === candidate.title);
        if (duplicate) continue;
        const created = await createSuggestion({
          userId: assistant.userId,
          input: candidate,
          companyId: assistant.companyId || null,
          models: M,
          now: at,
        });
        summary.suggestions += 1;
        if (summary.suggestions <= 20) {
          await notifyUser({
            userId: assistant.userId,
            title: copyFor(language, 'Suggestion à valider', 'Suggestion to validate'),
            message: created.title,
            data: { section: 'actions', personalSuggestionId: String(created.id || created._id || ''), personalSection: 'actions' },
            idempotencyKey: `personal-suggestion:${created.id || created._id || assistant.userId}:${today}`,
          }).catch(() => null);
          summary.notifications += 1;
        }
      }
    } catch (_) {
      summary.errors += 1;
    }
  }
  return summary;
}

function createPersonalAssistantWorker({
  intervalMs = Number(process.env.PERSONAL_ASSISTANT_WORKER_INTERVAL_MS) || DEFAULT_INTERVAL_MS,
  enabled = String(process.env.PERSONAL_ASSISTANT_WORKER_ENABLED || 'true').toLowerCase() !== 'false',
  persistHealth = true,
  healthModel = null,
  logger = console,
  now = () => new Date(),
  runSweep = runPersonalAssistantSweep,
} = {}) {
  return createBaseWorker({
    name: 'personalAssistant',
    intervalMs,
    enabled,
    persistHealth,
    healthModel,
    logger,
    now,
    tick: async ({ now: tickNow }) => runSweep({ now: tickNow }),
  });
}

module.exports = {
  DEFAULT_INTERVAL_MS,
  createPersonalAssistantWorker,
  defaultNotifyUser,
  runPersonalAssistantSweep,
};
