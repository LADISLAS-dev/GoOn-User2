const crypto = require('crypto');
const emailAssistantService = require('../emailAssistantService');
const documentAssistantService = require('../documentAssistantService');
const {
  ACTION_TYPES,
  appendHistory,
  asArray,
  createRecord,
  findOneLean,
  invalidInput,
  isValidObjectId,
  normalizeActionType,
  normalizeNow,
  parseDate,
  requireObjectId,
  resolveModels,
  safeFindOneLean,
  serializeAction,
  toPlain,
  truncate,
} = require('./actionCore');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?\d{8,15}$/;
const CRM_OPERATIONS = ['create_contact', 'enrich_customer', 'add_note', 'create_opportunity', 'update_status'];

function clampConfidence(value, fallback = 0.7) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(0, Math.min(1, Math.round(number * 100) / 100));
}

function cloneObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_) {
    return {};
  }
}

function stableHash(value) {
  return crypto.createHash('sha1').update(JSON.stringify(value || {})).digest('hex').slice(0, 16);
}

function normalizeOptionalId(value, label) {
  if (!value) return null;
  if (!isValidObjectId(value)) throw invalidInput(`${label} est invalide.`);
  return String(value);
}

function normalizeActionPayload(actionType, rawPayload = {}, context = {}) {
  const type = normalizeActionType(actionType);
  const payload = cloneObject(rawPayload);
  const titleFallback = truncate(context.title || payload.title || payload.subject || '', 160);
  const summaryFallback = truncate(context.summary || payload.summary || payload.message || titleFallback, 1000);
  const now = normalizeNow(context.now || new Date());

  if (type === 'send_email') {
    const to = String(payload.to || '').trim().toLowerCase();
    if (!to || !EMAIL_PATTERN.test(to)) {
      throw invalidInput('Une adresse email valide est obligatoire pour l’action send_email.', 400, 'EMAIL_RECIPIENT_REQUIRED');
    }
    const subject = truncate(payload.subject || titleFallback || 'Suivi GoOn AI', 180);
    const body = String(payload.body || payload.text || summaryFallback || '').trim().slice(0, 8000);
    if (!body) throw invalidInput('Le contenu de l’email est obligatoire.', 400, 'EMAIL_BODY_REQUIRED');
    return {
      to,
      cc: Array.isArray(payload.cc) ? payload.cc.filter((value) => EMAIL_PATTERN.test(String(value || '').trim())).slice(0, 10) : [],
      subject,
      body,
      language: String(payload.language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr',
      tone: String(payload.tone || 'professional').slice(0, 30),
      customerId: payload.customerId && isValidObjectId(payload.customerId) ? String(payload.customerId) : null,
      meetingId: payload.meetingId && isValidObjectId(payload.meetingId) ? String(payload.meetingId) : null,
    };
  }

  if (type === 'send_sms') {
    const to = String(payload.to || '').replace(/[^\d+]/g, '');
    if (!to || !PHONE_PATTERN.test(to)) {
      throw invalidInput('Un numéro de téléphone international valide est obligatoire pour l’action send_sms.', 400, 'SMS_RECIPIENT_REQUIRED');
    }
    const body = String(payload.body || summaryFallback || '').trim().slice(0, 480);
    if (!body) throw invalidInput('Le contenu du SMS est obligatoire.', 400, 'SMS_BODY_REQUIRED');
    return {
      to,
      body,
      language: String(payload.language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr',
      consentGranted: payload.consentGranted === true,
      customerId: payload.customerId && isValidObjectId(payload.customerId) ? String(payload.customerId) : null,
      meetingId: payload.meetingId && isValidObjectId(payload.meetingId) ? String(payload.meetingId) : null,
    };
  }

  if (type === 'create_task') {
    const title = truncate(payload.title || titleFallback, 120);
    if (!title) throw invalidInput('Le titre de la tâche est obligatoire.', 400, 'TASK_TITLE_REQUIRED');
    const priority = ['low', 'normal', 'high', 'urgent'].includes(String(payload.priority || '').toLowerCase())
      ? String(payload.priority).toLowerCase()
      : 'normal';
    const dueAt = parseDate(payload.dueAt || payload.deadline, null);
    return {
      title,
      description: truncate(payload.description || summaryFallback || '', 2000),
      priority,
      dueAt: dueAt ? dueAt.toISOString() : null,
      assigneeId: payload.assigneeId && isValidObjectId(payload.assigneeId) ? String(payload.assigneeId) : null,
      meetingId: payload.meetingId && isValidObjectId(payload.meetingId) ? String(payload.meetingId) : null,
      customerId: payload.customerId && isValidObjectId(payload.customerId) ? String(payload.customerId) : null,
    };
  }

  if (type === 'create_reminder') {
    const title = truncate(payload.title || titleFallback || 'Rappel GoOn AI', 120);
    const message = truncate(payload.message || summaryFallback || title, 1000);
    const scheduledAt = parseDate(payload.scheduledAt || payload.dueAt, now);
    return {
      title,
      message,
      scheduledAt: scheduledAt.toISOString(),
      priority: ['low', 'normal', 'high', 'critical'].includes(String(payload.priority || '').toLowerCase())
        ? String(payload.priority).toLowerCase()
        : 'normal',
      receiverId: payload.receiverId && isValidObjectId(payload.receiverId) ? String(payload.receiverId) : null,
      channel: 'notification',
      customerId: payload.customerId && isValidObjectId(payload.customerId) ? String(payload.customerId) : null,
      meetingId: payload.meetingId && isValidObjectId(payload.meetingId) ? String(payload.meetingId) : null,
    };
  }

  if (type === 'schedule_appointment') {
    const startAt = parseDate(payload.startAt || payload.date, null);
    if (!startAt) throw invalidInput('Une date de rendez-vous valide est obligatoire.', 400, 'APPOINTMENT_DATE_REQUIRED');
    const durationMinutes = Math.min(480, Math.max(15, Number(payload.durationMinutes) || 60));
    const receiverId = payload.receiverId && isValidObjectId(payload.receiverId)
      ? String(payload.receiverId)
      : (context.userId && isValidObjectId(context.userId) ? String(context.userId) : null);
    if (!receiverId) throw invalidInput('Un destinataire valide est obligatoire pour le rendez-vous.', 400, 'APPOINTMENT_RECEIVER_REQUIRED');
    return {
      title: truncate(payload.title || titleFallback || 'Rendez-vous', 120),
      message: truncate(payload.message || summaryFallback || titleFallback || 'Rendez-vous planifié', 500),
      startAt: startAt.toISOString(),
      endAt: new Date(startAt.getTime() + durationMinutes * 60000).toISOString(),
      durationMinutes,
      receiverId,
      timezone: String(payload.timezone || 'UTC').slice(0, 64),
      customerId: payload.customerId && isValidObjectId(payload.customerId) ? String(payload.customerId) : null,
      meetingId: payload.meetingId && isValidObjectId(payload.meetingId) ? String(payload.meetingId) : null,
    };
  }

  if (type === 'update_crm') {
    const operation = String(payload.crmOperation || payload.operation || 'add_note').toLowerCase();
    if (!CRM_OPERATIONS.includes(operation)) {
      throw invalidInput(`Opération CRM invalide. Valeurs acceptées : ${CRM_OPERATIONS.join(', ')}.`, 400, 'INVALID_CRM_OPERATION');
    }
    const normalized = {
      crmOperation: operation,
      customerId: payload.customerId && isValidObjectId(payload.customerId) ? String(payload.customerId) : null,
      createNew: payload.createNew === true || operation === 'create_contact',
      name: truncate(payload.name || '', 120),
      email: String(payload.email || '').trim().toLowerCase().slice(0, 254),
      phone: truncate(payload.phone || '', 40),
      status: ['lead', 'active', 'inactive'].includes(String(payload.status || '').toLowerCase()) ? String(payload.status).toLowerCase() : '',
      tags: asArray(payload.tags).map((tag) => truncate(tag, 32)).filter(Boolean).slice(0, 20),
      note: truncate(payload.note || payload.notes || summaryFallback || '', 2000),
      opportunityLabel: truncate(payload.opportunityLabel || payload.opportunity || '', 120),
      meetingId: payload.meetingId && isValidObjectId(payload.meetingId) ? String(payload.meetingId) : null,
    };
    if (normalized.email && !EMAIL_PATTERN.test(normalized.email)) {
      throw invalidInput('L’adresse email du client est invalide.', 400, 'INVALID_CUSTOMER_EMAIL');
    }
    if (operation === 'create_contact') {
      if (!normalized.name) throw invalidInput('Le nom du contact est obligatoire.', 400, 'CRM_CONTACT_NAME_REQUIRED');
      normalized.customerId = null;
      normalized.createNew = true;
    } else if (!normalized.customerId) {
      throw invalidInput('Un identifiant client valide est obligatoire pour cette action CRM.', 400, 'CRM_CUSTOMER_REQUIRED');
    }
    if (operation === 'update_status' && !normalized.status) {
      throw invalidInput('Le nouveau statut client est obligatoire.', 400, 'CRM_STATUS_REQUIRED');
    }
    if (operation === 'create_opportunity' && !normalized.note && !normalized.opportunityLabel) {
      throw invalidInput('Le libellé de l’opportunité est obligatoire.', 400, 'CRM_OPPORTUNITY_REQUIRED');
    }
    return normalized;
  }

  if (type === 'generate_document') {
    const documentType = documentAssistantService.normalizeDocumentType(payload.documentType || payload.type || 'report');
    let title = truncate(payload.title || titleFallback || '', 120);
    let content = String(payload.content || '').trim();
    let draft = null;
    if (!content) {
      draft = documentAssistantService.generateDocumentDraft({
        type: documentType,
        title,
        source: payload.source || context.source || 'ai_action',
        data: payload.data || {},
        language: payload.language || 'fr',
        version: payload.version || 1,
        now,
      });
      title = draft.title;
      content = draft.content;
    }
    if (!title) throw invalidInput('Le titre du document est obligatoire.', 400, 'DOCUMENT_TITLE_REQUIRED');
    if (!content) throw invalidInput('Le contenu du document est obligatoire.', 400, 'DOCUMENT_CONTENT_REQUIRED');
    return {
      title,
      content: content.slice(0, 20000),
      category: 'note',
      documentType,
      source: String(payload.source || context.source || 'ai_action').slice(0, 200),
      version: Number.isInteger(Number(payload.version)) && Number(payload.version) > 0 ? Number(payload.version) : 1,
      language: String(payload.language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr',
      customerId: payload.customerId && isValidObjectId(payload.customerId) ? String(payload.customerId) : null,
      meetingId: payload.meetingId && isValidObjectId(payload.meetingId) ? String(payload.meetingId) : null,
    };
  }

  if (type === 'send_notification') {
    const title = truncate(payload.title || titleFallback || 'Notification GoOn AI', 120);
    const message = truncate(payload.message || summaryFallback || title, 1000);
    if (!message) throw invalidInput('Le message de la notification est obligatoire.', 400, 'NOTIFICATION_MESSAGE_REQUIRED');
    return {
      title,
      message,
      priority: ['low', 'normal', 'high', 'critical'].includes(String(payload.priority || '').toLowerCase())
        ? String(payload.priority).toLowerCase()
        : 'normal',
      receiverId: payload.receiverId && isValidObjectId(payload.receiverId) ? String(payload.receiverId) : null,
      channel: payload.channel === 'push' ? 'push' : 'notification',
      meetingId: payload.meetingId && isValidObjectId(payload.meetingId) ? String(payload.meetingId) : null,
    };
  }

  if (type === 'prepare_meeting') {
    const meetingId = payload.meetingId || context.meetingId || null;
    if (!meetingId || !isValidObjectId(meetingId)) {
      throw invalidInput('Un identifiant de réunion valide est obligatoire.', 400, 'MEETING_ID_REQUIRED');
    }
    return { meetingId: String(meetingId), customerId: payload.customerId && isValidObjectId(payload.customerId) ? String(payload.customerId) : null };
  }

  throw invalidInput(`Type d’action IA non pris en charge : ${type}.`, 400, 'INVALID_ACTION_TYPE');
}

async function buildMeetingSuggestions({
  companyId,
  userId,
  meetingId,
  models = {},
  now = new Date(),
  includeSms = false,
  maxTasks = 8,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedMeetingId = requireObjectId(meetingId, 'La réunion');
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const session = await safeFindOneLean(M.MeetingSession, { _id: normalizedMeetingId, companyId: normalizedCompanyId });
  if (!session) {
    const error = new Error('Séance introuvable.');
    error.status = 404;
    error.code = 'MEETING_NOT_FOUND';
    throw error;
  }
  const intelligence = await safeFindOneLean(M.MeetingIntelligence, { companyId: normalizedCompanyId, meetingId: normalizedMeetingId });
  const intel = toPlain(intelligence) || {};
  const customerIdRaw = intel.customerId || session.customerId || null;
  const customer = customerIdRaw && isValidObjectId(customerIdRaw)
    ? await safeFindOneLean(M.Customer, { _id: String(customerIdRaw), companyId: normalizedCompanyId })
    : null;
  const actions = asArray(intel.actions);
  const decisions = asArray(intel.decisions);
  const risks = asArray(intel.risks);
  const opportunities = asArray(intel.opportunities);
  const summary = truncate(intel.summaries?.executive || intel.summaries?.quick || session.title || 'Réunion analysée', 2000);
  const baseConfidence = clampConfidence(intel.confidence, 0.75);
  const suggestions = [];
  const customerKey = customer?._id ? String(customer._id) : null;

  actions.slice(0, maxTasks).forEach((action) => {
    const taskTitle = truncate(action?.task || action?.title || '', 120);
    if (!taskTitle) return;
    suggestions.push({
      actionType: 'create_task',
      source: 'meeting',
      sourceId: normalizedMeetingId,
      title: `Créer la tâche : ${taskTitle}`.slice(0, 160),
      summary: `Action issue de la réunion « ${session.title || 'Réunion'} ».`,
      confidence: clampConfidence(action?.confidence, baseConfidence),
      customerId: customerKey,
      meetingId: normalizedMeetingId,
      payload: {
        title: taskTitle,
        description: truncate(`${action?.task || ''}${action?.owner ? ` — Responsable : ${action.owner}` : ''}${action?.evidence ? ` — ${action.evidence}` : ''}`.trim(), 2000),
        priority: ['low', 'normal', 'high', 'urgent'].includes(String(action?.priority || '').toLowerCase()) ? action.priority : 'normal',
        dueAt: action?.dueAt || null,
        meetingId: normalizedMeetingId,
        customerId: customerKey,
      },
    });
  });

  if (customer?.email) {
    const draft = emailAssistantService.generateFollowUpEmail({
      meeting: session,
      customer,
      recipientName: customer.name || '',
      summary,
      actions,
      decisions,
      language: 'fr',
      tone: 'professional',
    });
    suggestions.push({
      actionType: 'send_email',
      source: 'meeting',
      sourceId: normalizedMeetingId,
      title: `Envoyer un email de suivi à ${customer.name || 'le client'}`.slice(0, 160),
      summary: 'Brouillon email de suivi généré ; validation explicite obligatoire avant envoi.',
      confidence: baseConfidence,
      customerId: customerKey,
      meetingId: normalizedMeetingId,
      payload: {
        to: customer.email,
        subject: draft.subject,
        body: draft.body,
        language: draft.language,
        tone: draft.tone,
        channel: 'email',
        customerId: customerKey,
        meetingId: normalizedMeetingId,
      },
    });
  }

  const firstAction = actions[0];
  const reminderAt = parseDate(firstAction?.dueAt, new Date(at.getTime() + 2 * 86400000));
  suggestions.push({
    actionType: 'create_reminder',
    source: 'meeting',
    sourceId: normalizedMeetingId,
    title: `Rappel : suivre les engagements de « ${session.title || 'Réunion'} »`.slice(0, 160),
    summary: 'Rappel interne proposé pour suivre les actions de la réunion.',
    confidence: baseConfidence,
    customerId: customerKey,
    meetingId: normalizedMeetingId,
    payload: {
      title: `Suivi de la réunion ${session.title || ''}`.slice(0, 120),
      message: truncate(firstAction?.task ? `Suivre l’engagement : ${firstAction.task}` : `Faire le point sur la réunion « ${session.title || 'Réunion'} ».`, 1000),
      scheduledAt: reminderAt.toISOString(),
      priority: firstAction?.priority === 'urgent' ? 'high' : 'normal',
      meetingId: normalizedMeetingId,
      customerId: customerKey,
    },
  });

  if (customerKey) {
    suggestions.push({
      actionType: 'update_crm',
      source: 'meeting',
      sourceId: normalizedMeetingId,
      title: `Ajouter une note CRM sur ${customer?.name || 'le client'}`.slice(0, 160),
      summary: 'Note de suivi proposée à partir de la réunion analysée.',
      confidence: baseConfidence,
      customerId: customerKey,
      meetingId: normalizedMeetingId,
      payload: {
        crmOperation: 'add_note',
        customerId: customerKey,
        note: truncate(`${summary}${actions.length ? ` Prochaines étapes : ${actions.slice(0, 3).map((item) => item.task).filter(Boolean).join(' ; ')}` : ''}`, 2000),
        meetingId: normalizedMeetingId,
      },
    });
  }

  if (intelligence || session) {
    suggestions.push({
      actionType: 'generate_document',
      source: 'meeting',
      sourceId: normalizedMeetingId,
      title: `Générer le compte rendu de « ${session.title || 'Réunion'} »`.slice(0, 160),
      summary: 'Compte rendu structuré avec auteur IA, date, source et version.',
      confidence: baseConfidence,
      customerId: customerKey,
      meetingId: normalizedMeetingId,
      payload: {
        documentType: 'meeting_summary',
        title: `Compte rendu — ${session.title || 'Réunion'}`.slice(0, 120),
        source: `meeting:${normalizedMeetingId}`,
        language: 'fr',
        data: {
          summary,
          customerName: customer?.name || '',
          meeting: { title: session.title || 'Réunion' },
          actions,
          decisions,
          risks,
          opportunities,
        },
      },
    });
  }

  if (includeSms && customer?.phone) {
    suggestions.push({
      actionType: 'send_sms',
      source: 'meeting',
      sourceId: normalizedMeetingId,
      title: `Préparer un SMS de suivi pour ${customer.name || 'le client'}`.slice(0, 160),
      summary: 'Brouillon SMS de suivi ; consentement et validation requis.',
      confidence: baseConfidence,
      customerId: customerKey,
      meetingId: normalizedMeetingId,
      payload: {
        to: customer.phone,
        body: truncate(`Bonjour ${customer.name || ''}, merci pour la réunion « ${session.title || ''} ». Nous revenons vers vous rapidement.`, 480),
        language: 'fr',
        consentGranted: false,
        customerId: customerKey,
        meetingId: normalizedMeetingId,
      },
    });
  }

  return suggestions;
}

async function planActions({
  companyId,
  userId,
  source = 'manual',
  sourceId = '',
  suggestions = [],
  actionType = null,
  payload = null,
  title = '',
  summary = '',
  confidence = 0.7,
  customerId = null,
  meetingId = null,
  workflowId = null,
  scheduledAt = null,
  models = {},
  now = new Date(),
  session = null,
  idempotencyKey = '',
  autoApprove = false,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedUserId = requireObjectId(userId, 'L’utilisateur');
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const list = asArray(suggestions).length
    ? asArray(suggestions)
    : (actionType ? [{ actionType, payload, title, summary, confidence, customerId, meetingId, source, sourceId, scheduledAt }] : []);
  if (!list.length) throw invalidInput('Au moins une action à planifier est obligatoire.', 400, 'NO_ACTIONS_TO_PLAN');
  if (list.length > 25) throw invalidInput('Trop d’actions à planifier (maximum 25).', 400, 'TOO_MANY_ACTIONS');

  const actions = [];
  let createdCount = 0;
  let reusedCount = 0;

  for (const rawSuggestion of list) {
    const suggestion = toPlain(rawSuggestion) || {};
    const type = normalizeActionType(suggestion.actionType);
    const itemTitle = truncate(suggestion.title || title || '', 160);
    const itemSummary = truncate(suggestion.summary || summary || '', 1000);
    const normalizedPayload = normalizeActionPayload(type, suggestion.payload || payload || {}, {
      title: itemTitle,
      summary: itemSummary,
      userId: normalizedUserId,
      now: at,
      source: suggestion.source || source,
      meetingId: suggestion.meetingId || meetingId,
    });
    const itemSource = truncate(suggestion.source || source || 'manual', 60);
    const itemSourceId = truncate(suggestion.sourceId || sourceId || meetingId || '', 120);
    const resolvedMeetingId = normalizeOptionalId(suggestion.meetingId || meetingId || normalizedPayload.meetingId, 'La réunion');
    const resolvedCustomerId = normalizeOptionalId(suggestion.customerId || customerId || normalizedPayload.customerId, 'Le client');
    const resolvedWorkflowId = normalizeOptionalId(suggestion.workflowId || workflowId, 'Le workflow');
    const resolvedScheduledAt = parseDate(suggestion.scheduledAt || scheduledAt, null);
    const fingerprint = stableHash(
      itemSource === 'meeting' && itemSourceId
        ? { type, title: itemTitle, sourceId: itemSourceId }
        : { type, payload: normalizedPayload, title: itemTitle }
    );
    const resolvedKey = truncate(
      suggestion.idempotencyKey
      || (list.length === 1 && idempotencyKey ? idempotencyKey : `${normalizedCompanyId}:${itemSource}:${itemSourceId || 'manual'}:${type}:${fingerprint}`),
      180
    );
    const existing = await findOneLean(M.AIAgentAction, { companyId: normalizedCompanyId, idempotencyKey: resolvedKey });
    if (existing) {
      actions.push({ ...serializeAction(existing), reused: true });
      reusedCount += 1;
      continue;
    }
    const trustedAuto = autoApprove === true && suggestion.autoApprove === true;
    const approvalRequired = suggestion.approvalRequired !== false && suggestion.requiresApproval !== false && !trustedAuto;
    const status = approvalRequired ? 'waiting_approval' : 'approved';
    const record = {
      companyId: normalizedCompanyId,
      userId: normalizedUserId,
      actionType: type,
      source: itemSource,
      sourceId: itemSourceId,
      title: itemTitle || truncate(`${type} — ${itemSource}`, 160),
      summary: itemSummary,
      confidence: clampConfidence(suggestion.confidence, clampConfidence(confidence, 0.7)),
      status,
      approvalRequired,
      approvedBy: approvalRequired ? null : normalizedUserId,
      approvedAt: approvalRequired ? null : at,
      scheduledAt: resolvedScheduledAt,
      customerId: resolvedCustomerId,
      meetingId: resolvedMeetingId,
      workflowId: resolvedWorkflowId,
      payload: normalizedPayload,
      metadata: {
        ...cloneObject(suggestion.metadata),
        channel: normalizedPayload.channel || (type === 'send_email' ? 'email' : type === 'send_sms' ? 'sms' : type === 'send_notification' ? 'notification' : undefined),
        draft: ['send_email', 'send_sms', 'send_notification', 'create_reminder'].includes(type),
        consentRequired: type === 'send_sms',
        explicitValidationRequired: true,
        plannedBy: 'aiActionPlanner',
        aiCostUsd: Number(suggestion.aiCostUsd) || 0,
      },
      rollbackAvailable: false,
      idempotencyKey: resolvedKey,
      history: [{
        at,
        by: normalizedUserId,
        action: 'planned',
        detail: { source: itemSource, actionType: type, approvalRequired },
      }],
    };
    try {
      const created = await createRecord(M.AIAgentAction, record, session);
      const serialized = serializeAction(created) || { ...record, _id: null };
      // Keep history in sync when a fake create returns a shallow object.
      if (!serialized.history || !serialized.history.length) serialized.history = appendHistory(serialized, { at, by: normalizedUserId, action: 'planned', detail: { source: itemSource, actionType: type, approvalRequired } });
      actions.push({ ...serialized, reused: false });
      createdCount += 1;
    } catch (error) {
      if (error?.code === 11000) {
        const duplicate = await findOneLean(M.AIAgentAction, { companyId: normalizedCompanyId, idempotencyKey: resolvedKey });
        if (duplicate) {
          actions.push({ ...serializeAction(duplicate), reused: true });
          reusedCount += 1;
          continue;
        }
      }
      throw error;
    }
  }

  return {
    actions,
    created: createdCount,
    reused: reusedCount,
    count: actions.length,
    requiresApproval: actions.some((action) => action.status === 'waiting_approval'),
    generatedAt: at.toISOString(),
  };
}

async function planMeetingActions({
  companyId,
  userId,
  meetingId,
  models = {},
  now = new Date(),
  includeSms = false,
  maxTasks = 8,
  idempotencyKey = '',
  session = null,
} = {}) {
  const suggestions = await buildMeetingSuggestions({ companyId, userId, meetingId, models, now, includeSms, maxTasks });
  return planActions({
    companyId,
    userId,
    source: 'meeting',
    sourceId: String(meetingId),
    meetingId: String(meetingId),
    suggestions,
    models,
    now,
    session,
    idempotencyKey,
  });
}

module.exports = {
  ACTION_TYPES,
  buildMeetingSuggestions,
  clampConfidence,
  normalizeActionPayload,
  planActions,
  planMeetingActions,
  stableHash,
};
