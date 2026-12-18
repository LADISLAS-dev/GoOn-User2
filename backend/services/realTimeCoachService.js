const MeetingSession = require('../models/MeetingSession');
const MeetingIntelligence = require('../models/MeetingIntelligence');
const Customer = require('../models/Customer');
const BusinessTask = require('../models/BusinessTask');
const enterpriseMemoryService = require('./enterpriseMemoryService');
const {
  applyRedactionIfNeeded,
  asArray,
  invalidInput,
  isValidObjectId,
  normalizeNow,
  requireObjectId,
  resolveModels,
  safeFindLean,
  safeFindOneLean,
  toPlain,
} = require('./aiExperience/experienceCore');

const COACH_DISCLAIMER = 'Recommandations générées par l’IA à titre indicatif. Elles ne remplacent pas votre jugement et doivent être vérifiées avant utilisation.';

function coachSuggestion(category, text, source = 'goon_rules') {
  return {
    category,
    text: String(text || '').slice(0, 420),
    label: 'Recommandation IA',
    isAiRecommendation: true,
    certainty: 'suggestion',
    source,
    disclaimer: COACH_DISCLAIMER,
  };
}

async function generateRealtimeSuggestions({
  companyId,
  userId,
  meetingId,
  consentGranted = false,
  consentConfirmed = false,
  transcriptExcerpt = '',
  section = 'all',
  models = {},
  policy = null,
  allowAi = true,
  now = new Date(),
} = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  if (!isValidObjectId(meetingId)) throw invalidInput('Identifiant de réunion invalide.');
  const consent = consentGranted === true || consentConfirmed === true;
  if (!consent) {
    const error = new Error('Le consentement des participants est requis pour activer le coach IA en temps réel.');
    error.status = 403;
    error.code = 'PRIVACY_CONSENT_REQUIRED';
    throw error;
  }
  const at = normalizeNow(now);
  const meeting = await safeFindOneLean(M.MeetingSession, { _id: String(meetingId), companyId: normalizedCompanyId });
  if (!meeting) {
    const error = new Error('Séance introuvable.');
    error.status = 404;
    error.code = 'MEETING_NOT_FOUND';
    throw error;
  }
  const intelligence = await safeFindOneLean(M.MeetingIntelligence, { companyId: normalizedCompanyId, meetingId: String(meetingId) });
  const customer = meeting.customerId
    ? await safeFindOneLean(M.Customer, { _id: String(meeting.customerId), companyId: normalizedCompanyId })
    : null;
  const memories = await enterpriseMemoryService.listMemories({
    companyId: normalizedCompanyId,
    userId,
    customerId: meeting.customerId ? String(meeting.customerId) : null,
    isManager: false,
    limit: 80,
    models: M,
  });
  const openTasks = await safeFindLean(M.BusinessTask, {
    companyId: normalizedCompanyId,
    status: { $in: ['todo', 'in_progress', 'blocked'] },
  }, { sort: { dueAt: 1 }, limit: 25 });
  const intel = intelligence ? toPlain(intelligence) || {} : {};
  const coach = intel.coach || {};
  const risks = asArray(intel.risks);
  const actions = asArray(intel.actions);
  const opportunities = asArray(intel.opportunities);
  const text = String(transcriptExcerpt || '').trim();
  const lower = text.toLowerCase();

  const clientInfo = [];
  if (customer) {
    clientInfo.push(coachSuggestion('client_info', `${customer.name || 'Client'} — statut ${customer.status || 'inconnu'}${customer.notes ? ` ; note : ${String(customer.notes).slice(0, 180)}` : ''}.`, 'crm'));
  }
  for (const memory of memories.slice(0, 4)) {
    if (memory.kind === 'preference' || memory.kind === 'important_info' || memory.kind === 'relation') {
      clientInfo.push(coachSuggestion('client_info', `${memory.title || 'Mémoire'} : ${String(memory.content || '').slice(0, 180)}`, 'memory'));
    }
  }
  if (!clientInfo.length) clientInfo.push(coachSuggestion('client_info', 'Aucune information client n’est disponible pour cette réunion.', 'crm'));

  const reminders = [];
  for (const action of actions.filter((item) => !['done', 'cancelled'].includes(item.status)).slice(0, 4)) {
    reminders.push(coachSuggestion('reminder', `Engagement précédent : ${action.task}${action.owner ? ` — ${action.owner}` : ''}${action.deadline ? ` — ${action.deadline}` : ''}.`, 'meeting'));
  }
  for (const task of asArray(openTasks).slice(0, 3)) {
    reminders.push(coachSuggestion('reminder', `Tâche ouverte : ${task.title} (${task.priority || 'normal'}).`, 'task'));
  }
  if (!reminders.length) reminders.push(coachSuggestion('reminder', 'Pensez à conclure sur les prochaines étapes et les responsables.', 'goon_rules'));

  const objections = [];
  if (!/budget|prix|co[uû]t|tarif/.test(lower)) objections.push(coachSuggestion('objection', 'Objection possible sur le budget : préparez un argument sur le retour sur investissement.', 'goon_rules'));
  if (!/d[ée]lai|planning|date|retard/.test(lower)) objections.push(coachSuggestion('objection', 'Objection possible sur les délais : clarifiez le calendrier attendu.', 'goon_rules'));
  if (!/concurrent|concurrence|alternative/.test(lower)) objections.push(coachSuggestion('objection', 'Objection possible sur les alternatives ou concurrents : préparez un comparatif factuel.', 'goon_rules'));
  if (!objections.length) objections.push(coachSuggestion('objection', 'Les objections principales (budget, délais, concurrence) semblent déjà abordées ; vérifiez les réponses apportées.', 'goon_rules'));

  const recommendations = [];
  for (const risk of risks.slice(0, 3)) {
    recommendations.push(coachSuggestion('recommendation', `Risque à traiter : ${risk.description || ''}${risk.impact ? ` — ${risk.impact}` : ''}.`, 'meeting'));
  }
  for (const opportunity of opportunities.slice(0, 3)) {
    recommendations.push(coachSuggestion('recommendation', `Opportunité à explorer : ${opportunity.description || ''}.`, 'meeting'));
  }
  for (const item of asArray(coach.recommendations).slice(0, 4)) {
    recommendations.push(coachSuggestion('recommendation', String(item || ''), 'meeting_coach'));
  }
  if (!recommendations.length) recommendations.push(coachSuggestion('recommendation', 'Reformuler les points clés et confirmer les accords en fin d’échange.', 'goon_rules'));

  const missedPoints = [
    ...asArray(coach.missedObjections).map((item) => coachSuggestion('missed_point', String(item || ''), 'meeting_coach')),
    ...asArray(coach.mistakes).map((item) => coachSuggestion('missed_point', String(item || ''), 'meeting_coach')),
  ];
  const unowned = actions.filter((action) => !action.owner);
  if (unowned.length) missedPoints.push(coachSuggestion('missed_point', `${unowned.length} action(s) sans responsable : pensez à attribuer un pilote.`, 'goon_rules'));
  if (!missedPoints.length) missedPoints.push(coachSuggestion('missed_point', 'Aucun point oublié détecté pour le moment dans les données accessibles.', 'goon_rules'));

  const questions = [
    ...asArray(coach.questionsToAsk).slice(0, 4).map((item) => coachSuggestion('question', String(item || ''), 'meeting_coach')),
    ...risks.slice(0, 2).map((risk) => coachSuggestion('question', `Comment lever le risque « ${String(risk.description || '').slice(0, 120)} » ?`, 'meeting')),
  ];
  if (!questions.length) questions.push(coachSuggestion('question', 'Quelle est la prochaine étape prioritaire et qui en est responsable ?', 'goon_rules'));

  const sections = {
    clientInfo,
    reminders,
    objections,
    recommendations,
    missedPoints,
    questions,
  };
  const selected = section && section !== 'all'
    ? { [section]: sections[section] || [] }
    : sections;

  const sanitize = (items) => asArray(items).map((item) => ({
    ...item,
    text: applyRedactionIfNeeded(item.text, policy),
    disclaimer: COACH_DISCLAIMER,
  }));
  const sanitized = Object.fromEntries(Object.entries(selected).map(([key, value]) => [key, sanitize(value)]));

  return {
    meetingId: String(meetingId),
    generatedAt: at.toISOString(),
    consentVerified: true,
    aiRecommendation: true,
    displayMode: 'discreet',
    disclaimer: COACH_DISCLAIMER,
    sections: sanitized,
    suggestions: Object.values(sanitized).flat(),
    limits: {
      basedOnTranscriptExcerpt: Boolean(text),
      note: 'Les suggestions temps réel sont indicatives et dépendent des données disponibles et du contexte fourni.',
    },
  };
}

module.exports = {
  COACH_DISCLAIMER,
  coachSuggestion,
  generateRealtimeSuggestions,
  generateRealtimeCoachSuggestions: generateRealtimeSuggestions,
};
