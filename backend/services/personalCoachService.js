const personalAssistantService = require('./personalAssistantService');
const {
  asArray,
  findMany,
  findOneLean,
  guardPersonalAICost,
  invalid,
  periodKey,
  requireUserId,
  resolveModels,
  round,
  serializeEntity,
  toPlain,
  truncate,
  upsertOne,
} = require('./personalAssistant/personalCore');

function serializeCoachReport(doc) {
  const entity = serializeEntity(doc);
  return {
    ...entity,
    periodType: entity.periodType || 'month',
    metrics: entity.metrics && typeof entity.metrics === 'object' ? entity.metrics : {},
    strengths: asArray(entity.strengths),
    improvements: asArray(entity.improvements),
    recommendations: asArray(entity.recommendations),
    comparisons: entity.comparisons && typeof entity.comparisons === 'object' ? entity.comparisons : {},
  };
}

function computeCoachMetrics({ meetings = [], tasks = [], suggestions = [] } = {}) {
  const safeMeetings = asArray(meetings).map((item) => toPlain(item) || {});
  const safeTasks = asArray(tasks).map((item) => toPlain(item) || {});
  const safeSuggestions = asArray(suggestions).map((item) => toPlain(item) || {});
  const completedMeetings = safeMeetings.filter((meeting) => ['completed', 'done', 'finished'].includes(String(meeting.status || '').toLowerCase()));
  const withDuration = safeMeetings.filter((meeting) => Number(meeting.durationMinutes) > 0);
  const avgDurationMinutes = withDuration.length
    ? round(withDuration.reduce((sum, meeting) => sum + Number(meeting.durationMinutes), 0) / withDuration.length, 1)
    : 0;
  const followUpEligible = safeMeetings.filter((meeting) => ['completed', 'done', 'finished'].includes(String(meeting.status || '').toLowerCase()));
  const followUpDone = followUpEligible.filter((meeting) => meeting.followUpDone === true || meeting.followedUp === true);
  const followUpRate = followUpEligible.length ? round(followUpDone.length / followUpEligible.length, 2) : 0;
  const tasksDone = safeTasks.filter((task) => ['done', 'completed'].includes(String(task.status || '').toLowerCase()));
  const taskCompletionRate = safeTasks.length ? round(tasksDone.length / safeTasks.length, 2) : 0;
  const suggestionsApproved = safeSuggestions.filter((item) => ['approved', 'applied'].includes(String(item.status || '').toLowerCase()));
  const suggestionActionRate = safeSuggestions.length ? round(suggestionsApproved.length / safeSuggestions.length, 2) : 0;
  const productivityScore = Math.round(Math.min(100, Math.max(0,
    taskCompletionRate * 40 + followUpRate * 30 + suggestionActionRate * 15 + (completedMeetings.length ? 15 : 0),
  )));
  const communicationScore = Math.round(Math.min(100, Math.max(0, followUpRate * 60 + (safeMeetings.length ? 25 : 0) + suggestionActionRate * 15)));
  const organizationScore = Math.round(Math.min(100, Math.max(0, taskCompletionRate * 70 + (safeTasks.length ? 20 : 0) + (safeTasks.some((task) => task.dueAt) ? 10 : 0))));
  return {
    meetingsCount: safeMeetings.length,
    completedMeetings: completedMeetings.length,
    avgDurationMinutes,
    followUpRate,
    taskCompletionRate,
    tasksCompleted: tasksDone.length,
    tasksTotal: safeTasks.length,
    suggestionActionRate,
    suggestionsPending: safeSuggestions.filter((item) => item.status === 'pending').length,
    productivityScore,
    communicationScore,
    organizationScore,
  };
}

function buildCoachInsights(metrics, { isFrench = true } = {}) {
  const strengths = [];
  const improvements = [];
  const recommendations = [];
  if (metrics.taskCompletionRate >= 0.8 && metrics.tasksTotal > 0) {
    strengths.push(isFrench ? 'Bonne régularité sur les tâches planifiées.' : 'Good follow-through on planned tasks.');
  } else if (metrics.tasksTotal > 0) {
    improvements.push(isFrench ? 'Trop de tâches restent ouvertes ou en retard.' : 'Too many tasks stay open or overdue.');
    recommendations.push(isFrench ? 'Limitez-vous à 3 priorités par jour et terminez-les avant d’en ajouter.' : 'Limit yourself to 3 priorities per day and finish them before adding more.');
  }
  if (metrics.completedMeetings > 0 && metrics.followUpRate < 0.6) {
    improvements.push(isFrench ? 'Tu oublies souvent de relancer après les réunions.' : 'You often forget to follow up after meetings.');
    recommendations.push(isFrench ? 'Bloquez 10 minutes après chaque réunion pour envoyer votre suivi.' : 'Block 10 minutes after each meeting to send your follow-up.');
  } else if (metrics.completedMeetings > 0) {
    strengths.push(isFrench ? 'Vous suivez régulièrement vos réunions.' : 'You follow up on meetings consistently.');
  }
  if (metrics.avgDurationMinutes > 40 && metrics.completedMeetings > 0) {
    const percent = Math.round(((metrics.avgDurationMinutes - 40) / 40) * 100);
    improvements.push(isFrench
      ? `Tes réunions durent ${percent}% plus longtemps que la moyenne de 40 minutes.`
      : `Your meetings last ${percent}% longer than the 40-minute average.`);
    recommendations.push(isFrench ? 'Fixez un ordre du jour avec une durée cible et terminez à l’heure.' : 'Set an agenda with a target duration and end on time.');
  }
  if (metrics.suggestionsPending > 3) {
    improvements.push(isFrench ? 'Beaucoup de suggestions attendent votre validation.' : 'Many suggestions are waiting for your approval.');
    recommendations.push(isFrench ? 'Traitez vos suggestions en lot une fois par jour.' : 'Process your suggestions in one daily batch.');
  }
  if (!recommendations.length) {
    recommendations.push(isFrench ? 'Continuez avec un suivi court après chaque rendez-vous.' : 'Keep sending a short follow-up after each appointment.');
  }
  if (metrics.productivityScore >= 70) {
    strengths.push(isFrench ? 'Votre organisation globale progresse bien.' : 'Your overall organization is progressing well.');
  }
  return { strengths, improvements, recommendations };
}

async function generateCoachReport({
  userId,
  companyId = null,
  periodType = 'month',
  period = null,
  meetings = [],
  tasks = [],
  suggestions = [],
  models = {},
  now = new Date(),
} = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now });
  personalAssistantService.assertAssistantPermission(assistant, 'allowAiAnalysis');
  const normalizedPeriodType = String(periodType || 'month').toLowerCase() === 'week' ? 'week' : 'month';
  const key = String(period || periodKey(now, normalizedPeriodType)).slice(0, 30);
  if (!key) throw invalid('Période du rapport de coach invalide.');
  const isFrench = String(assistant.language || 'fr').toLowerCase().startsWith('fr');
  const cost = guardPersonalAICost({ operation: 'personal_coach', textLength: 1200 });
  const metrics = computeCoachMetrics({ meetings, tasks, suggestions });
  const insights = buildCoachInsights(metrics, { isFrench });
  const summary = isFrench
    ? `Score de productivité ${metrics.productivityScore}/100, communication ${metrics.communicationScore}/100, organisation ${metrics.organizationScore}/100.`
    : `Productivity score ${metrics.productivityScore}/100, communication ${metrics.communicationScore}/100, organization ${metrics.organizationScore}/100.`;
  const data = {
    userId: uid,
    companyId: companyId || assistant.companyId || null,
    periodType: normalizedPeriodType,
    periodKey: key,
    summary,
    metrics,
    strengths: insights.strengths,
    improvements: insights.improvements,
    recommendations: insights.recommendations.map((recommendation) => ({ recommendation })),
    comparisons: {
      avgDurationVsBenchmark40Min: metrics.avgDurationMinutes ? round(metrics.avgDurationMinutes - 40, 1) : 0,
      followUpRateVsTarget60Percent: round(metrics.followUpRate - 0.6, 2),
    },
    generatedAt: now,
  };
  const saved = await upsertOne(M.PersonalCoachReport, { userId: uid, periodType: normalizedPeriodType, periodKey: key }, data, { now });
  return { ...serializeCoachReport(saved || data), cost };
}

async function getLatestCoachReport({ userId, companyId = null, models = {} } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const filter = companyId ? { userId: uid, companyId } : { userId: uid };
  let report = await findOneLean(M.PersonalCoachReport, filter, { sort: { generatedAt: -1 } });
  if (!report) {
    const rows = await findMany(M.PersonalCoachReport, { userId: uid }, { sort: { generatedAt: -1 }, limit: 20 });
    report = rows.find((row) => String(row.userId) === uid) || null;
  }
  return report && String(report.userId) === uid ? serializeCoachReport(report) : null;
}

module.exports = {
  buildCoachInsights,
  computeCoachMetrics,
  generateCoachReport,
  getLatestCoachReport,
  serializeCoachReport,
};
