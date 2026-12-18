const personalAssistantService = require('./personalAssistantService');
const actionPlannerService = require('./aiAction/actionPlannerService');
const { SUGGESTION_TYPES, SUGGESTION_STATUSES } = require('../models/PersonalSuggestion');
const {
  asArray,
  findMany,
  findOneLean,
  invalid,
  requireUserId,
  resolveModels,
  serializeEntity,
  toPlain,
  truncate,
  upsertOne,
} = require('./personalAssistant/personalCore');

const PLAN_ACTION_MAP = Object.freeze({
  reminder: 'create_reminder',
  follow_up: 'create_task',
  email_draft: 'create_task',
  preparation: 'create_task',
  improvement: 'create_task',
  learning: 'create_reminder',
});

function normalizeSuggestionInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('Suggestion personnelle invalide.');
  const type = String(input.type || '').trim().toLowerCase();
  if (!SUGGESTION_TYPES.includes(type)) {
    throw invalid(`Type de suggestion invalide. Valeurs acceptées : ${SUGGESTION_TYPES.join(', ')}.`);
  }
  const title = truncate(input.title, 160);
  const message = truncate(input.message, 2000);
  if (!title) throw invalid('Le titre de la suggestion est obligatoire.');
  if (!message) throw invalid('Le message de la suggestion est obligatoire.');
  let dueAt = null;
  if (input.dueAt) {
    dueAt = new Date(input.dueAt);
    if (Number.isNaN(dueAt.getTime())) throw invalid('L’échéance de la suggestion est invalide.');
  }
  let expiresAt = null;
  if (input.expiresAt) {
    expiresAt = new Date(input.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) throw invalid('La date d’expiration de la suggestion est invalide.');
  }
  return {
    type,
    title,
    message,
    rationale: truncate(input.rationale, 1000),
    payload: input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload) ? input.payload : {},
    sourceType: truncate(input.sourceType || 'assistant', 60) || 'assistant',
    sourceId: truncate(input.sourceId, 120),
    dueAt,
    expiresAt,
  };
}

function serializeSuggestion(doc) {
  return {
    ...serializeEntity(doc),
    requiresValidation: true,
    autoExecuted: false,
    status: SUGGESTION_STATUSES.includes(doc?.status) ? doc.status : 'pending',
  };
}

async function createPersonalSuggestion({ userId, input = {}, companyId = null, models = {}, now = new Date() } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now });
  personalAssistantService.assertAssistantPermission(assistant, 'allowAiAnalysis');
  const normalized = normalizeSuggestionInput(input);
  const data = {
    ...normalized,
    userId: uid,
    companyId: companyId || assistant.companyId || null,
    status: 'pending',
  };
  const created = await M.PersonalSuggestion.create(data);
  return serializeSuggestion(created);
}

async function listPersonalSuggestions({ userId, status = '', type = '', limit = 50, models = {} } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const rows = await findMany(M.PersonalSuggestion, { userId: uid }, { sort: { createdAt: -1 }, limit: 300 });
  const normalizedStatus = String(status || '').trim().toLowerCase();
  const normalizedType = String(type || '').trim().toLowerCase();
  if (normalizedStatus && !SUGGESTION_STATUSES.includes(normalizedStatus)) throw invalid('Statut de suggestion invalide.');
  if (normalizedType && !SUGGESTION_TYPES.includes(normalizedType)) throw invalid('Type de suggestion invalide.');
  const filtered = rows
    .filter((row) => String(row.userId) === uid)
    .filter((row) => !normalizedStatus || row.status === normalizedStatus)
    .filter((row) => !normalizedType || row.type === normalizedType)
    .sort((left, right) => new Date(right.createdAt || 0) - new Date(left.createdAt || 0))
    .slice(0, Math.min(100, Math.max(1, Number(limit) || 50)));
  return { suggestions: filtered.map(serializeSuggestion), total: filtered.length };
}

function buildActionPayload(suggestion) {
  const payload = toPlain(suggestion.payload) || {};
  const actionType = PLAN_ACTION_MAP[String(suggestion.type || '').toLowerCase()] || 'create_task';
  const dueAt = payload.dueAt || (suggestion.dueAt ? new Date(suggestion.dueAt).toISOString() : null);
  if (actionType === 'create_reminder') {
    return {
      actionType,
      payload: {
        title: truncate(payload.title || suggestion.title, 120),
        message: truncate(payload.message || suggestion.message, 1000),
        scheduledAt: payload.scheduledAt || dueAt || new Date(Date.now() + 3600000).toISOString(),
        priority: ['low', 'normal', 'high', 'critical'].includes(payload.priority) ? payload.priority : 'normal',
        receiverId: String(suggestion.userId),
      },
    };
  }
  return {
    actionType: 'create_task',
    payload: {
      title: truncate(payload.title || suggestion.title, 120),
      description: truncate(payload.description || suggestion.message, 2000),
      priority: ['low', 'normal', 'high', 'urgent'].includes(payload.priority) ? payload.priority : 'normal',
      dueAt: dueAt || undefined,
      meetingId: payload.meetingId || undefined,
      customerId: payload.customerId || undefined,
    },
  };
}

async function decidePersonalSuggestion({
  userId,
  suggestionId,
  decision = 'approve',
  models = {},
  now = new Date(),
  planActions = actionPlannerService.planActions,
  autoApprove = false,
} = {}) {
  const uid = requireUserId(userId);
  const id = String(suggestionId || '').trim();
  if (!id) throw invalid('Identifiant de suggestion invalide.');
  const action = String(decision || '').trim().toLowerCase();
  if (!['approve', 'reject'].includes(action)) throw invalid('Décision invalide. Utilisez approve ou reject.');
  const M = resolveModels(models);
  const Model = M.PersonalSuggestion;
  const existing = await findOneLean(Model, { _id: id, userId: uid });
  if (!existing || String(existing.userId) !== uid) {
    throw invalid('Suggestion personnelle introuvable.', 404, 'PERSONAL_SUGGESTION_NOT_FOUND');
  }
  if (existing.status !== 'pending') {
    throw invalid('Cette suggestion a déjà été traitée.', 409, 'PERSONAL_SUGGESTION_ALREADY_DECIDED');
  }
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, models: M, now });
  personalAssistantService.assertAssistantActive(assistant);
  const at = now instanceof Date ? now : new Date(now);

  if (action === 'reject') {
    const updates = { status: 'rejected', rejectedAt: at, approvedAt: null, appliedAt: null };
    const saved = await updateSuggestion(Model, { _id: id, userId: uid }, updates);
    return {
      suggestion: serializeSuggestion(saved || { ...existing, ...updates }),
      approved: false,
      actionPlan: null,
      externalSendTriggered: false,
      eventType: 'personal.suggestion.rejected',
    };
  }

  let actionPlan = null;
  let actionError = '';
  const companyId = existing.companyId || assistant.companyId || null;
  const mapped = buildActionPayload(existing);
  if (companyId && typeof planActions === 'function') {
    try {
      actionPlan = await planActions({
        companyId: String(companyId),
        userId: uid,
        source: 'personal_assistant',
        sourceId: id,
        actionType: mapped.actionType,
        payload: mapped.payload,
        title: existing.title,
        summary: existing.message,
        confidence: 0.75,
        scheduledAt: existing.dueAt || null,
        idempotencyKey: `personal-suggestion:${id}:${mapped.actionType}`,
        autoApprove: autoApprove === true,
        models: M,
        now: at,
      });
    } catch (error) {
      actionError = truncate(error?.message || 'Action Engine indisponible.', 300);
    }
  }
  const status = actionPlan ? 'approved' : (actionError ? 'pending' : 'approved');
  const updates = {
    status,
    approvedAt: actionError ? null : at,
    appliedAt: null,
    actionResult: actionPlan ? { engine: 'action_engine', plan: actionPlan } : { engine: 'action_engine', executed: false, reason: actionError || 'Aucun contexte entreprise : suggestion validée sans action externe.', externalSend: false },
  };
  const saved = await updateSuggestion(Model, { _id: id, userId: uid }, updates);
  return {
    suggestion: serializeSuggestion(saved || { ...existing, ...updates }),
    approved: !actionError,
    actionPlan,
    actionError,
    externalSendTriggered: false,
    eventType: 'personal.suggestion.approved',
  };
}

async function updateSuggestion(Model, filter, updates) {
  if (typeof Model.findOneAndUpdate === 'function') {
    const saved = await Model.findOneAndUpdate(filter, { $set: updates }, { new: true });
    return toPlain(saved) || null;
  }
  if (typeof Model.updateOne === 'function') {
    await Model.updateOne(filter, { $set: updates });
    const row = await findOneLean(Model, filter);
    return toPlain(row) || null;
  }
  return null;
}

function buildContextSuggestions({ appointments = [], tasks = [], reports = [], now = new Date() } = {}) {
  const at = now instanceof Date ? now : new Date(now);
  const suggestions = [];
  for (const task of asArray(tasks)) {
    if (['todo', 'in_progress', 'blocked'].includes(String(task.status || '').toLowerCase()) && task.dueAt && new Date(task.dueAt).getTime() < at.getTime()) {
      suggestions.push({
        type: 'reminder',
        title: `Tâche en retard : ${truncate(task.title || 'Tâche', 100)}`,
        message: 'Cette tâche est en retard. Voulez-vous la replanifier ou la relancer ?',
        rationale: 'Tâche ouverte dont l’échéance est dépassée.',
        sourceType: 'task',
        sourceId: String(task._id || task.id || ''),
        dueAt: task.dueAt,
        payload: { title: task.title, priority: task.priority || 'high' },
      });
    }
  }
  for (const report of asArray(reports)) {
    const data = report.data && typeof report.data === 'object' ? report.data : report;
    const myActions = asArray(data.myActions);
    if (myActions.length) {
      const first = myActions[0];
      suggestions.push({
        type: 'follow_up',
        title: `Suivi recommandé : ${truncate(report.title || data.meetingTitle || 'réunion', 100)}`,
        message: `Action à suivre : ${truncate(first.task || first, 300)}`,
        rationale: 'Action personnelle détectée dans le dernier rapport de réunion.',
        sourceType: 'meeting_report',
        sourceId: String(report.referenceId || report.id || report._id || ''),
        payload: { title: truncate(first.task || first, 120), description: truncate(first.task || first, 600) },
      });
    }
  }
  return suggestions.slice(0, 8);
}

module.exports = {
  PLAN_ACTION_MAP,
  SUGGESTION_TYPES,
  SUGGESTION_STATUSES,
  buildActionPayload,
  buildContextSuggestions,
  createPersonalSuggestion,
  decidePersonalSuggestion,
  listPersonalSuggestions,
  normalizeSuggestionInput,
  serializeSuggestion,
};
