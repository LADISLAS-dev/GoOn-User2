const MeetingSession = require('../models/MeetingSession');
const MeetingIntelligence = require('../models/MeetingIntelligence');
const Customer = require('../models/Customer');
const { buildFollowUpDrafts } = require('./meetingIntelligence/meetingFollowUpService');
const { buildCrmProposal } = require('./meetingIntelligence/meetingCRMService');
const {
  asArray,
  invalidInput,
  isValidObjectId,
  normalizeNow,
  requireObjectId,
  resolveModels,
  safeFindOneLean,
  serializeMemory,
  toPlain,
} = require('./aiExperience/experienceCore');
const meetingTransactionService = require('./meetingTransactionService');

function buildReminderPlan({ title, actions = [], nextMeetingAt, now }) {
  const suggestions = [];
  const firstAction = actions[0];
  suggestions.push({
    id: 'reminder-followup',
    label: `Relancer le suivi de « ${title} »`,
    suggestedAt: new Date(normalizeNow(now).getTime() + 2 * 86400000).toISOString(),
    reason: actions.length ? `Suivi des actions : ${actions.slice(0, 3).map((action) => action.task).join(' ; ')}` : 'Prendre des nouvelles après la réunion',
    draft: true,
    status: 'draft',
    validated: false,
    externalSend: false,
  });
  if (firstAction?.deadline) {
    suggestions.push({
      id: 'reminder-action',
      label: `Rappel avant échéance : ${firstAction.task}`,
      suggestedAt: firstAction.dueAt ? new Date(new Date(firstAction.dueAt).getTime() - 86400000).toISOString() : null,
      reason: firstAction.owner ? `Responsable : ${firstAction.owner}` : 'Échéance d’une action de réunion',
      draft: true,
      status: 'draft',
      validated: false,
      externalSend: false,
    });
  }
  if (nextMeetingAt) {
    suggestions.push({
      id: 'reminder-next-meeting',
      label: 'Préparer le prochain rendez-vous',
      suggestedAt: new Date(new Date(nextMeetingAt).getTime() - 86400000).toISOString(),
      reason: 'Rappel de préparation avant la prochaine réunion',
      draft: true,
      status: 'draft',
      validated: false,
      externalSend: false,
    });
  }
  return suggestions;
}

async function generatePostMeetingAssistant({
  companyId,
  userId,
  meetingId,
  models = {},
  now = new Date(),
  language = 'fr',
  session = null,
  intelligence: providedIntelligence = null,
} = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  if (!isValidObjectId(meetingId)) throw invalidInput('Identifiant de réunion invalide.');
  const at = normalizeNow(now);
  const meeting = await safeFindOneLean(M.MeetingSession, { _id: String(meetingId), companyId: normalizedCompanyId });
  if (!meeting) {
    const error = new Error('Séance introuvable.');
    error.status = 404;
    error.code = 'MEETING_NOT_FOUND';
    throw error;
  }
  const intelligence = providedIntelligence || await safeFindOneLean(M.MeetingIntelligence, { companyId: normalizedCompanyId, meetingId: String(meetingId) });
  const customer = meeting.customerId
    ? await safeFindOneLean(M.Customer, { _id: String(meeting.customerId), companyId: normalizedCompanyId })
    : null;
  const intel = intelligence ? toPlain(intelligence) || {} : {};
  const summaries = intel.summaries || {};
  const actions = asArray(intel.actions);
  const decisions = asArray(intel.decisions);
  const risks = asArray(intel.risks);
  const opportunities = asArray(intel.opportunities);
  const understanding = intel.understanding || {};
  const drafts = buildFollowUpDrafts({
    meeting: toPlain(meeting),
    customer,
    understanding,
    summaries,
    actions,
    decisions,
    risks,
    opportunities,
    now: at,
    language,
  });
  const crmProposal = intel.crm?.proposal || buildCrmProposal({
    meeting: toPlain(meeting),
    customer,
    understanding,
    summaries,
    actions,
    decisions,
    opportunities,
    risks,
    now: at,
  });
  const nextMeetingAt = drafts.nextMeeting?.suggestedAt || null;
  const reminders = buildReminderPlan({
    title: meeting.title || understanding.mainTopic || 'Réunion',
    actions,
    nextMeetingAt,
    now: at,
  });

  const missing = [];
  if (!intelligence) missing.push('meeting_intelligence');
  if (!actions.length) missing.push('actions');
  if (!decisions.length) missing.push('decisions');
  if (!customer) missing.push('customer');

  return {
    generatedAt: at.toISOString(),
    meeting: {
      id: String(meeting._id || ''),
      title: meeting.title || 'Réunion',
      customerId: meeting.customerId || null,
      status: meeting.status || 'completed',
      scheduledAt: meeting.scheduledAt || null,
      endedAt: meeting.endedAt || null,
    },
    customer: customer ? { id: String(customer._id || ''), name: customer.name || 'Client', email: customer.email || '', phone: customer.phone || '' } : null,
    summary: {
      executive: summaries.executive || summaries.quick || understanding.outcome || '',
      quick: summaries.quick || '',
      detailed: summaries.detailed || '',
      intelligenceReady: Boolean(intelligence),
      notice: intelligence ? '' : 'La réunion n’a pas encore été analysée par le pipeline d’intelligence. Les brouillons sont minimaux.',
    },
    actions: actions.map((action) => ({
      actionId: action.actionId || '',
      task: action.task || '',
      owner: action.owner || '',
      deadline: action.deadline || '',
      dueAt: action.dueAt || null,
      priority: action.priority || 'normal',
      status: action.status || 'todo',
      confidence: action.confidence ?? null,
    })),
    decisions: decisions.map((decision) => ({
      decisionId: decision.decisionId || '',
      decision: decision.decision || '',
      participants: asArray(decision.participants),
      date: decision.date || null,
      confidence: decision.confidence ?? null,
    })),
    drafts: {
      email: { ...drafts.email, requiresValidation: true, externalSend: false, autoSend: false, status: 'draft' },
      sms: { ...drafts.sms, requiresValidation: true, externalSend: false, autoSend: false, status: 'draft' },
    },
    reminders,
    checklist: (drafts.checklist || []).map((item) => ({ ...item, done: false })),
    crmProposal: {
      ...crmProposal,
      requiresValidation: true,
      autoApplied: false,
      status: 'proposed',
    },
    validation: {
      required: true,
      externalSendAllowed: false,
      autoSend: false,
      approvedChannels: [],
      note: 'Aucun email, SMS ou message externe n’est envoyé automatiquement. Une validation explicite de l’utilisateur est obligatoire avant tout envoi.',
    },
    completeness: {
      complete: missing.length === 0,
      missing,
      note: missing.length
        ? 'Certaines sections sont partielles car les données de réunion ou l’analyse IA ne sont pas encore disponibles.'
        : 'Toutes les données de la réunion analysée ont été utilisées.',
    },
  };
}

function normalizeChannel(channel) {
  const value = String(channel || 'email').trim().toLowerCase();
  if (!['email', 'sms', 'notification', 'reminder'].includes(value)) {
    throw invalidInput('Canal de suivi invalide. Valeurs acceptées : email, sms, notification, reminder.');
  }
  return value;
}

async function validateFollowUpDraft({
  companyId,
  userId,
  meetingId,
  channel = 'email',
  approved,
  models = {},
  now = new Date(),
  session = null,
} = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  if (!isValidObjectId(meetingId)) throw invalidInput('Identifiant de réunion invalide.');
  const normalizedChannel = normalizeChannel(channel);
  if (typeof approved !== 'boolean') {
    const error = new Error('Une validation explicite (approved: true ou false) est obligatoire avant tout envoi externe.');
    error.status = 400;
    error.code = 'VALIDATION_REQUIRED';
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
  if (!intelligence) {
    const error = new Error('Intelligence de réunion introuvable. Générez d’abord l’assistance post-réunion.');
    error.status = 404;
    error.code = 'MEETING_INTELLIGENCE_NOT_FOUND';
    throw error;
  }
  const followUps = { ...(intelligence.followUps || {}) };
  const existingDraft = followUps[normalizedChannel] || null;
  const validationMap = { ...(followUps.validation || {}) };
  validationMap[normalizedChannel] = {
    approved: approved === true,
    validated: approved === true,
    status: approved === true ? 'approved_for_manual_send' : 'rejected',
    validatedBy: userId || null,
    validatedAt: at.toISOString(),
    externalSendPerformed: false,
    requiresValidation: approved !== true,
    note: approved === true
      ? 'Brouillon validé pour un envoi manuel par l’utilisateur. Aucun envoi externe automatique n’a été effectué.'
      : 'Brouillon refusé. Aucun envoi externe n’a été effectué.',
  };
  const nextFollowUps = { ...followUps, validation: validationMap };
  if (existingDraft && typeof existingDraft === 'object') {
    nextFollowUps[normalizedChannel] = {
      ...existingDraft,
      status: validationMap[normalizedChannel].status,
      validated: approved === true,
      validatedAt: validationMap[normalizedChannel].validatedAt,
      validatedBy: userId || null,
      requiresValidation: approved !== true,
    };
  }
  let saved = null;
  if (typeof M.MeetingIntelligence.findOneAndUpdate === 'function') {
    const options = { new: true };
    if (session) options.session = session;
    saved = await M.MeetingIntelligence.findOneAndUpdate(
      { _id: intelligence._id, companyId: normalizedCompanyId, meetingId: String(meetingId) },
      { $set: { followUps: nextFollowUps } },
      options
    );
  }
  if (!saved) {
    saved = { ...intelligence, followUps: nextFollowUps };
    if (typeof intelligence.save === 'function') {
      intelligence.followUps = nextFollowUps;
      if (session && typeof intelligence.save === 'function') await intelligence.save({ session });
      else await intelligence.save();
      saved = intelligence;
    }
  }
  return {
    meetingId: String(meetingId),
    channel: normalizedChannel,
    draft: nextFollowUps[normalizedChannel] || existingDraft,
    validation: validationMap[normalizedChannel],
    externalSendPerformed: false,
    requiresValidation: approved !== true,
    followUps: nextFollowUps,
    message: approved === true
      ? 'Validation enregistrée. Le brouillon reste sous votre contrôle. Aucun email ou SMS n’a été envoyé automatiquement.'
      : 'Brouillon refusé. Aucun message n’a été envoyé.',
  };
}

module.exports = {
  buildReminderPlan,
  generatePostMeetingAssistant,
  normalizeChannel,
  validateFollowUpDraft,
};
