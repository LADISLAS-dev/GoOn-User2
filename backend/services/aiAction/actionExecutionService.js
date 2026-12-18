const integrationMessagingService = require('../integrationMessagingService');
const preMeetingAssistantService = require('../preMeetingAssistantService');
const documentAssistantService = require('../documentAssistantService');
const calendarAssistantService = require('../calendarAssistantService');
const {
  actionError,
  appendHistory,
  asArray,
  createRecord,
  findOneLean,
  invalidInput,
  isRetryableError,
  isValidObjectId,
  normalizeNow,
  requireObjectId,
  resolveModels,
  safeFindLean,
  safeFindOneLean,
  serializeAction,
  toPlain,
  truncate,
  updateActionRecord,
} = require('./actionCore');

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 3;

function backoffMs(attempt = 1) {
  const number = Math.max(1, Number(attempt) || 1);
  return Math.min(60 * 60 * 1000, 30 * 1000 * (2 ** (number - 1)));
}

async function emitAudit(auditLogger, event) {
  if (typeof auditLogger !== 'function') return;
  try {
    await auditLogger(null, event);
  } catch (_) {
    // Audit failures must not fail execution; routes and workers log their own events too.
  }
}

async function loadAction({ companyId, actionId, models = {} }) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedActionId = requireObjectId(actionId, 'L’action');
  const M = resolveModels(models);
  const action = await safeFindOneLean(M.AIAgentAction, { _id: normalizedActionId, companyId: normalizedCompanyId });
  if (!action) {
    const error = new Error('Action IA introuvable.');
    error.status = 404;
    error.code = 'AI_ACTION_NOT_FOUND';
    throw error;
  }
  return { action: toPlain(action), M, companyId: normalizedCompanyId, actionId: normalizedActionId };
}

async function claimAction({ M, action, at, session = null }) {
  const filter = { _id: action._id, companyId: action.companyId, status: action.status };
  if (M.AIAgentAction && typeof M.AIAgentAction.findOneAndUpdate === 'function') {
    const options = { new: true };
    if (session) options.session = session;
    const updated = await M.AIAgentAction.findOneAndUpdate(
      filter,
      {
        $set: { status: 'executing', executionStartedAt: at, updatedAt: at },
        $inc: { attempts: 1 },
      },
      options
    );
    if (!updated) {
      throw actionError('Action déjà en cours d’exécution ou état modifié.', 409, 'AI_ACTION_ALREADY_CLAIMED');
    }
    return toPlain(updated);
  }
  const updated = {
    ...action,
    status: 'executing',
    executionStartedAt: at,
    attempts: Number(action.attempts || 0) + 1,
    updatedAt: at,
  };
  if (typeof action.save === 'function' && !action._isPlain) {
    Object.assign(action, updated);
    await action.save(session ? { session } : undefined);
  }
  return updated;
}

async function updateRelated(Model, doc, set, { companyId, at, session = null } = {}) {
  const source = toPlain(doc) || {};
  const filter = { _id: source._id, companyId: String(companyId) };
  if (Model && typeof Model.findOneAndUpdate === 'function') {
    const options = { new: true };
    if (session) options.session = session;
    const updated = await Model.findOneAndUpdate(filter, { $set: { ...set, updatedAt: at } }, options);
    if (updated) return toPlain(updated);
  }
  if (doc && typeof doc.save === 'function' && !source._isPlain) {
    Object.assign(doc, set, { updatedAt: at });
    await doc.save(session ? { session } : undefined);
    return toPlain(doc);
  }
  return { ...source, ...set, updatedAt: at };
}

async function createNotificationOnce(M, data, { session = null } = {}) {
  const existing = await safeFindOneLean(M.Notification, { idempotencyKey: data.idempotencyKey, companyId: data.companyId });
  if (existing) return { notification: existing, reused: true };
  try {
    const created = await createRecord(M.Notification, data, session);
    return { notification: created, reused: false };
  } catch (error) {
    if (error?.code === 11000) {
      const duplicate = await safeFindOneLean(M.Notification, { idempotencyKey: data.idempotencyKey, companyId: data.companyId });
      if (duplicate) return { notification: duplicate, reused: true };
    }
    throw error;
  }
}

async function executeSendEmail({ M, action, companyId, payload, at, transports, session }) {
  const sender = typeof transports.sendEmail === 'function'
    ? transports.sendEmail
    : (args) => integrationMessagingService.sendEmail({
      companyId: args.companyId,
      to: args.to,
      subject: args.subject,
      text: args.body,
      template: 'test',
      data: {},
    });
  const providerResult = await sender({
    companyId,
    actionId: action._id,
    to: payload.to,
    cc: payload.cc || [],
    subject: payload.subject,
    body: payload.body,
    html: payload.html || '',
    language: payload.language,
  });
  const providerMessageId = String(providerResult?.providerMessageId || providerResult?.id || providerResult?.messageId || '');
  return {
    result: {
      channel: 'email',
      to: payload.to,
      subject: payload.subject,
      sent: true,
      externalSendPerformed: true,
      providerMessageId,
    },
    rollbackAvailable: true,
    rollbackData: { external: true, channel: 'email', to: payload.to, subject: payload.subject, providerMessageId },
  };
}

async function executeSendSms({ M, action, companyId, payload, at, transports, session }) {
  let consentVerified = payload.consentGranted === true;
  if (!consentVerified) {
    if (typeof transports.checkSmsConsent === 'function') {
      const consent = await transports.checkSmsConsent({ companyId, phone: payload.to });
      consentVerified = Boolean(consent?.optedIn);
    } else {
      const consentRow = await safeFindOneLean(M.SmsConsent, { companyId, phone: payload.to });
      if (consentRow?.optedIn === true) consentVerified = true;
      else if (!M.SmsConsent) {
        try {
          const consent = await integrationMessagingService.checkSmsConsent({ companyId, phone: payload.to });
          consentVerified = Boolean(consent?.optedIn);
        } catch (_) {
          consentVerified = false;
        }
      }
    }
  }
  if (!consentVerified) {
    throw actionError('Le destinataire n’a pas donné son accord pour recevoir des SMS.', 403, 'SMS_CONSENT_REQUIRED', { retryable: false });
  }
  const sender = typeof transports.sendSms === 'function'
    ? transports.sendSms
    : (args) => integrationMessagingService.sendSms({
      companyId: args.companyId,
      to: args.to,
      body: args.body,
      template: 'test',
      consentRequired: false,
    });
  const providerResult = await sender({
    companyId,
    actionId: action._id,
    to: payload.to,
    body: payload.body,
    language: payload.language,
  });
  const providerMessageId = String(providerResult?.providerMessageId || providerResult?.id || providerResult?.messageId || '');
  return {
    result: {
      channel: 'sms',
      to: payload.to,
      sent: true,
      externalSendPerformed: true,
      providerMessageId,
    },
    rollbackAvailable: true,
    rollbackData: { external: true, channel: 'sms', to: payload.to, providerMessageId },
  };
}

async function executeCreateTask({ M, action, companyId, userId, payload, at, session }) {
  const created = await createRecord(M.BusinessTask, {
    companyId,
    title: payload.title,
    description: payload.description || '',
    status: 'todo',
    priority: payload.priority || 'normal',
    dueAt: payload.dueAt ? new Date(payload.dueAt) : null,
    assigneeId: payload.assigneeId || null,
    createdBy: userId,
    updatedBy: userId,
  }, session);
  return {
    result: { taskId: created?._id ? String(created._id) : null, title: payload.title, created: true },
    rollbackAvailable: true,
    rollbackData: { taskId: created?._id ? String(created._id) : null },
  };
}

async function executeCreateReminder({ M, companyId, userId, action, payload, at, session }) {
  const notificationData = {
    companyId,
    receiverId: payload.receiverId || userId,
    senderId: userId,
    senderType: 'system',
    title: payload.title,
    message: payload.message,
    type: 'ai_reminder',
    priority: payload.priority || 'normal',
    status: 'pending',
    deliveryState: 'pending',
    metadata: {
      actionId: action._id ? String(action._id) : null,
      source: 'ai_action',
      channel: 'reminder',
      scheduledAt: payload.scheduledAt,
      customerId: payload.customerId || null,
      externalSend: false,
    },
    idempotencyKey: `ai-action:${action._id || action.idempotencyKey || Date.now()}`,
  };
  const { notification, reused } = await createNotificationOnce(M, notificationData, { session });
  return {
    result: {
      notificationId: notification?._id ? String(notification._id) : null,
      channel: 'reminder',
      scheduledAt: payload.scheduledAt,
      created: !reused,
      reused,
      externalSendPerformed: false,
    },
    rollbackAvailable: true,
    rollbackData: { notificationId: notification?._id ? String(notification._id) : null },
  };
}

async function executeSendNotification({ M, companyId, userId, action, payload, at, transports, session }) {
  const notificationData = {
    companyId,
    receiverId: payload.receiverId || userId,
    senderId: userId,
    senderType: 'system',
    title: payload.title,
    message: payload.message,
    type: 'ai_notification',
    priority: payload.priority || 'normal',
    status: 'pending',
    deliveryState: 'pending',
    metadata: {
      actionId: action._id ? String(action._id) : null,
      source: 'ai_action',
      channel: payload.channel || 'notification',
      pushRequested: payload.channel === 'push',
      externalSend: false,
    },
    idempotencyKey: `ai-action:${action._id || action.idempotencyKey || Date.now()}`,
  };
  const { notification, reused } = await createNotificationOnce(M, notificationData, { session });
  let pushResult = null;
  if (typeof transports.sendPush === 'function') {
    pushResult = await transports.sendPush({
      companyId,
      userId,
      receiverId: payload.receiverId || userId,
      title: payload.title,
      body: payload.message,
      actionId: action._id,
    });
  }
  return {
    result: {
      notificationId: notification?._id ? String(notification._id) : null,
      channel: payload.channel || 'notification',
      created: !reused,
      reused,
      pushSent: Boolean(pushResult?.sent || pushResult?.successCount > 0),
      externalSendPerformed: false,
    },
    rollbackAvailable: true,
    rollbackData: { notificationId: notification?._id ? String(notification._id) : null },
  };
}

async function executeScheduleAppointment({ M, companyId, userId, payload, at, session }) {
  const existing = await safeFindLean(M.Appointment, {
    companyId,
    status: { $in: ['pending', 'accepted'] },
  }, { limit: 200 });
  const conflicts = calendarAssistantService.detectConflicts({
    startAt: payload.startAt,
    endAt: payload.endAt,
    durationMinutes: payload.durationMinutes,
    appointments: existing,
  });
  if (conflicts.hasConflict) {
    throw actionError('Conflit de calendrier détecté sur ce créneau.', 409, 'APPOINTMENT_CONFLICT', { retryable: false });
  }
  const created = await createRecord(M.Appointment, {
    companyId,
    senderId: userId,
    receiverId: payload.receiverId || userId,
    message: payload.message || payload.title,
    date: payload.startAt,
    status: 'pending',
    type: 'appointment',
    rescheduledAt: null,
  }, session);
  return {
    result: {
      appointmentId: created?._id ? String(created._id) : null,
      startAt: payload.startAt,
      endAt: payload.endAt,
      created: true,
      externalCalendarModified: false,
    },
    rollbackAvailable: true,
    rollbackData: { appointmentId: created?._id ? String(created._id) : null },
  };
}

function crmSnapshot(customer) {
  return {
    name: customer.name || '',
    email: customer.email || '',
    phone: customer.phone || '',
    status: customer.status || 'active',
    tags: [...asArray(customer.tags)],
    notes: customer.notes || '',
  };
}

async function executeUpdateCrm({ M, action, companyId, userId, payload, at, session }) {
  const operation = payload.crmOperation || 'add_note';
  if (operation === 'create_contact' || payload.createNew === true) {
    const created = await createRecord(M.Customer, {
      companyId,
      createdBy: userId,
      name: payload.name,
      email: payload.email || '',
      phone: payload.phone || '',
      status: payload.status || 'lead',
      tags: payload.tags || [],
      notes: payload.note || '',
      isFavorite: false,
    }, session);
    return {
      result: { customerId: created?._id ? String(created._id) : null, created: true, crmOperation: operation },
      rollbackAvailable: true,
      rollbackData: { created: true, customerId: created?._id ? String(created._id) : null },
    };
  }
  if (!payload.customerId || !isValidObjectId(payload.customerId)) {
    throw actionError('Client introuvable pour la mise à jour CRM.', 404, 'CUSTOMER_NOT_FOUND', { retryable: false });
  }
  const customer = await safeFindOneLean(M.Customer, { _id: String(payload.customerId), companyId });
  if (!customer) {
    throw actionError('Client introuvable pour la mise à jour CRM.', 404, 'CUSTOMER_NOT_FOUND', { retryable: false });
  }
  const previous = crmSnapshot(customer);
  const updates = {};
  const tags = [...asArray(customer.tags)];
  let notes = String(customer.notes || '');
  if (payload.name) updates.name = payload.name;
  if (payload.email) updates.email = payload.email;
  if (payload.phone) updates.phone = payload.phone;
  if (operation === 'enrich_customer') {
    if (payload.status && ['lead', 'active', 'inactive'].includes(payload.status)) updates.status = payload.status;
    if (payload.tags?.length) {
      for (const tag of payload.tags) if (!tags.includes(tag)) tags.push(tag);
      updates.tags = tags.slice(0, 20);
    }
    if (payload.note) notes = `${notes ? `${notes}\n` : ''}${payload.note}`.slice(-2000).trim();
  } else if (operation === 'add_note') {
    const stamp = at.toISOString().slice(0, 10);
    notes = `${notes ? `${notes}\n` : ''}[GoOn AI ${stamp}] ${payload.note || 'Note de suivi'}`.slice(-2000).trim();
  } else if (operation === 'create_opportunity') {
    const label = payload.opportunityLabel || 'Opportunité';
    const tag = `opportunité:${label}`.slice(0, 32);
    if (!tags.includes(tag)) tags.push(tag);
    updates.tags = tags.slice(0, 20);
    const stamp = at.toISOString().slice(0, 10);
    notes = `${notes ? `${notes}\n` : ''}[GoOn AI ${stamp}] Opportunité : ${payload.note || label}`.slice(-2000).trim();
  } else if (operation === 'update_status') {
    updates.status = payload.status;
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'notes') || notes !== String(customer.notes || '')) updates.notes = notes;
  if (!Object.keys(updates).length) {
    throw actionError('Aucune modification CRM valide fournie.', 400, 'CRM_NO_CHANGES', { retryable: false });
  }
  const saved = await updateRelated(M.Customer, customer, updates, { companyId, at, session });
  const keys = Object.keys(updates);
  const previousSubset = {};
  for (const key of keys) previousSubset[key] = previous[key];
  return {
    result: {
      customerId: String(payload.customerId),
      created: false,
      crmOperation: operation,
      updatedFields: keys,
      customerName: saved?.name || customer.name || '',
    },
    rollbackAvailable: true,
    rollbackData: {
      created: false,
      customerId: String(payload.customerId),
      previous: previousSubset,
      fields: keys,
    },
  };
}

async function executeGenerateDocument({ M, action, companyId, userId, payload, at, session }) {
  const ensured = documentAssistantService.ensureDocumentMetadata({
    title: payload.title,
    content: payload.content,
    source: payload.source || `ai_action:${action.source || 'manual'}`,
    now: at,
    version: payload.version || 1,
    type: payload.documentType || 'report',
  });
  const created = await createRecord(M.BusinessDocument, {
    companyId,
    title: payload.title,
    category: 'note',
    content: ensured.content,
    createdBy: userId,
    updatedBy: userId,
  }, session);
  return {
    result: {
      documentId: created?._id ? String(created._id) : null,
      title: payload.title,
      documentType: payload.documentType || 'report',
      source: ensured.metadata.source,
      version: ensured.metadata.version,
      aiAuthor: ensured.metadata.aiAuthor,
      createdAt: at.toISOString(),
      created: true,
    },
    rollbackAvailable: true,
    rollbackData: { documentId: created?._id ? String(created._id) : null },
  };
}

async function executePrepareMeeting({ companyId, userId, action, payload, at, models }) {
  let preparation;
  try {
    preparation = await preMeetingAssistantService.prepareMeeting({
      companyId,
      userId,
      meetingId: payload.meetingId,
      customerId: payload.customerId || null,
      models,
      now: at,
    });
  } catch (error) {
    if (error?.status === 404) throw actionError('Séance introuvable pour la préparation.', 404, 'MEETING_NOT_FOUND', { retryable: false });
    throw error;
  }
  return {
    result: {
      meetingId: payload.meetingId,
      prepared: true,
      preparationSummary: truncate(preparation?.customerSummary || preparation?.meeting?.title || 'Préparation générée', 500),
      completeness: preparation?.completeness || null,
      externalSendPerformed: false,
    },
    rollbackAvailable: false,
    rollbackData: null,
  };
}

async function runHandler(context) {
  const { action } = context;
  switch (action.actionType) {
    case 'send_email': return executeSendEmail(context);
    case 'send_sms': return executeSendSms(context);
    case 'create_task': return executeCreateTask(context);
    case 'create_reminder': return executeCreateReminder(context);
    case 'send_notification': return executeSendNotification(context);
    case 'schedule_appointment': return executeScheduleAppointment(context);
    case 'update_crm': return executeUpdateCrm(context);
    case 'generate_document': return executeGenerateDocument(context);
    case 'prepare_meeting': return executePrepareMeeting(context);
    default:
      throw actionError(`Type d’action IA inconnu : ${action.actionType}.`, 400, 'INVALID_ACTION_TYPE', { retryable: false });
  }
}

async function executeAction({
  actionId,
  companyId,
  models = {},
  now = new Date(),
  transports = {},
  allowRetry = false,
  auditLogger = null,
  session = null,
  skipClaim = false,
} = {}) {
  const at = normalizeNow(now);
  const { action: initial, M, companyId: cid, actionId: aid } = await loadAction({ companyId, actionId, models });
  if (initial.status === 'completed') {
    return { ...serializeAction(initial), reused: true };
  }
  if (initial.status === 'rolled_back' || initial.status === 'cancelled') {
    throw actionError(`Cette action est déjà clôturée (${initial.status}).`, 409, 'AI_ACTION_INVALID_STATE');
  }
  if (initial.status === 'waiting_approval' || initial.status === 'pending') {
    if (initial.approvalRequired !== false) {
      throw actionError('Cette action doit être approuvée avant exécution.', 403, 'ACTION_NOT_APPROVED');
    }
  }
  if (initial.status === 'failed') {
    const maxAttempts = Number(initial.maxAttempts) || DEFAULT_MAX_ATTEMPTS;
    const canRetry = allowRetry && initial.metadata?.retryable === true && Number(initial.attempts || 0) < maxAttempts;
    if (!canRetry) {
      throw actionError('Cette action a échoué et n’est pas rejouable.', 409, 'AI_ACTION_NOT_RETRYABLE');
    }
  }
  if (initial.status === 'executing') {
    throw actionError('Action déjà en cours d’exécution.', 409, 'AI_ACTION_ALREADY_CLAIMED');
  }
  if (initial.status === 'approved' && initial.approvalRequired === true && !initial.approvedBy) {
    throw actionError('Approbation explicite obligatoire avant exécution.', 403, 'ACTION_NOT_APPROVED');
  }
  if (!['approved', 'failed'].includes(initial.status)) {
    throw actionError(`État d’action invalide pour l’exécution (${initial.status}).`, 409, 'AI_ACTION_INVALID_STATE');
  }

  const action = skipClaim
    ? { ...initial, status: 'executing', executionStartedAt: at, attempts: Number(initial.attempts || 0) + 1 }
    : await claimAction({ M, action: initial, at, session });
  const userId = initial.userId;
  const payload = initial.payload || {};
  const maxAttempts = Number(initial.maxAttempts) || DEFAULT_MAX_ATTEMPTS;

  try {
    const outcome = await runHandler({
      M,
      models,
      action: action || initial,
      companyId: cid,
      userId,
      payload,
      at,
      transports: transports || {},
      session,
    });
    const history = appendHistory(action, {
      at,
      by: userId,
      action: 'completed',
      detail: {
        actionType: initial.actionType,
        rollbackAvailable: outcome.rollbackAvailable === true,
        externalSendPerformed: outcome.result?.externalSendPerformed === true,
        attempts: action.attempts || initial.attempts || 1,
      },
    });
    const updated = await updateActionRecord(M.AIAgentAction, action, {
      session,
      set: {
        status: 'completed',
        executedAt: at,
        executionStartedAt: null,
        nextRetryAt: null,
        lastError: '',
        result: outcome.result || {},
        rollbackData: outcome.rollbackData || null,
        rollbackAvailable: outcome.rollbackAvailable === true,
        history,
        metadata: {
          ...(initial.metadata || {}),
          retryable: false,
          lastErrorCode: '',
          completedAt: at.toISOString(),
        },
        updatedAt: at,
      },
    });
    await emitAudit(auditLogger, {
      companyId: cid,
      actorId: userId,
      action: 'ai_action.execute',
      entityType: 'ai_agent_action',
      entityId: aid,
      changedFields: ['status', 'actionType', 'rollbackAvailable', 'executedAt'],
    });
    return { ...serializeAction(updated), reused: false };
  } catch (error) {
    const attempts = Number(action.attempts || initial.attempts || 1);
    const retryable = isRetryableError(error) && attempts < maxAttempts;
    const nextRetryAt = retryable ? new Date(at.getTime() + backoffMs(attempts)) : null;
    const code = truncate(error?.code || '', 80);
    const message = truncate(error?.message || 'Action execution failed', 1000);
    const history = appendHistory(action, {
      at,
      by: userId,
      action: 'failed',
      detail: { actionType: initial.actionType, attempts, retryable, code, message: message.slice(0, 300) },
    });
    const updated = await updateActionRecord(M.AIAgentAction, action, {
      session,
      set: {
        status: 'failed',
        executedAt: null,
        executionStartedAt: null,
        lastError: message,
        nextRetryAt,
        rollbackAvailable: false,
        rollbackData: null,
        history,
        metadata: {
          ...(initial.metadata || {}),
          retryable: Boolean(retryable),
          lastErrorCode: code,
          failedAt: at.toISOString(),
        },
        updatedAt: at,
      },
    });
    await emitAudit(auditLogger, {
      companyId: cid,
      actorId: userId,
      action: 'ai_action.fail',
      entityType: 'ai_agent_action',
      entityId: aid,
      changedFields: ['status', 'lastError'],
    });
    return { ...serializeAction(updated), reused: false };
  }
}

async function recoverTimedOutActions({
  now = new Date(),
  timeoutMs = Number(process.env.AI_ACTION_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
  models = {},
  limit = 50,
  auditLogger = null,
  companyId = null,
} = {}) {
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const cutoff = at.getTime() - Math.max(1000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS);
  const filter = { status: 'executing' };
  if (companyId) filter.companyId = String(companyId);
  const candidates = await safeFindLean(M.AIAgentAction, filter, { sort: { executionStartedAt: 1 }, limit: Math.max(1, Math.min(200, Number(limit) * 2 || 100)) });
  const timedOut = [];
  for (const raw of candidates) {
    const action = toPlain(raw) || {};
    if (action.status !== 'executing') continue;
    const startedAt = new Date(action.executionStartedAt || action.updatedAt || 0).getTime();
    if (!startedAt || startedAt > cutoff) continue;
    const maxAttempts = Number(action.maxAttempts) || DEFAULT_MAX_ATTEMPTS;
    const attempts = Number(action.attempts || 0);
    const retryable = attempts < maxAttempts;
    const nextRetryAt = retryable ? at : null;
    const history = appendHistory(action, {
      at,
      by: action.userId || null,
      action: 'timeout',
      detail: { attempts, retryable, timeoutMs },
    });
    const updated = await updateActionRecord(M.AIAgentAction, action, {
      set: {
        status: 'failed',
        executionStartedAt: null,
        lastError: 'Action execution timed out.',
        nextRetryAt,
        rollbackAvailable: false,
        history,
        metadata: { ...(action.metadata || {}), retryable, lastErrorCode: 'ACTION_TIMEOUT', timedOutAt: at.toISOString() },
        updatedAt: at,
      },
    });
    timedOut.push(serializeAction(updated));
    await emitAudit(auditLogger, {
      companyId: action.companyId,
      actorId: action.userId || null,
      action: 'ai_action.fail',
      entityType: 'ai_agent_action',
      entityId: action._id ? String(action._id) : '',
      changedFields: ['status', 'lastError'],
    });
    if (timedOut.length >= limit) break;
  }
  return timedOut;
}

async function runApprovedActionSweep({
  now = new Date(),
  models = {},
  limit = 20,
  timeoutMs = Number(process.env.AI_ACTION_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
  transports = {},
  auditLogger = null,
  companyId = null,
} = {}) {
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 20));
  const timedOut = await recoverTimedOutActions({ now: at, timeoutMs, models: M, limit: safeLimit, auditLogger, companyId });

  const filter = { status: { $in: ['approved', 'failed'] } };
  if (companyId) filter.companyId = String(companyId);
  const rows = await safeFindLean(M.AIAgentAction, filter, { sort: { scheduledAt: 1, createdAt: 1 }, limit: Math.max(50, safeLimit * 5) });
  const due = [];
  for (const raw of rows) {
    const action = toPlain(raw) || {};
    if (companyId && String(action.companyId) !== String(companyId)) continue;
    if (action.status === 'approved') {
      if (action.scheduledAt && new Date(action.scheduledAt).getTime() > at.getTime()) continue;
      due.push(action);
    } else if (action.status === 'failed') {
      const maxAttempts = Number(action.maxAttempts) || DEFAULT_MAX_ATTEMPTS;
      const canRetry = action.metadata?.retryable === true && Number(action.attempts || 0) < maxAttempts;
      const retryDue = !action.nextRetryAt || new Date(action.nextRetryAt).getTime() <= at.getTime();
      if (canRetry && retryDue) due.push(action);
    }
    if (due.length >= safeLimit) break;
  }

  const results = [];
  let completed = 0;
  let failed = 0;
  let retried = 0;
  for (const action of due) {
    try {
      const executed = await executeAction({
        actionId: String(action._id),
        companyId: String(action.companyId),
        models: M,
        now: at,
        transports,
        allowRetry: action.status === 'failed',
        auditLogger,
      });
      if (executed.status === 'completed') completed += 1;
      else if (executed.status === 'failed') {
        if (executed.metadata?.retryable === true) retried += 1;
        else failed += 1;
      }
      results.push({
        actionId: String(action._id),
        companyId: String(action.companyId),
        userId: action.userId ? String(action.userId) : null,
        status: executed.status,
        reused: executed.reused === true,
        retryable: executed.metadata?.retryable === true,
        rollbackAvailable: executed.rollbackAvailable === true,
      });
    } catch (error) {
      failed += 1;
      results.push({
        actionId: action._id ? String(action._id) : null,
        companyId: action.companyId ? String(action.companyId) : null,
        userId: action.userId ? String(action.userId) : null,
        status: 'failed',
        error: truncate(error?.code || error?.message || 'FAILED', 120),
      });
    }
  }
  return {
    processed: due.length,
    completed,
    failed,
    retried,
    timedOut: timedOut.length,
    skippedTimedOut: timedOut.length,
    results,
    checkedAt: at.toISOString(),
  };
}

module.exports = {
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_TIMEOUT_MS,
  backoffMs,
  claimAction,
  executeAction,
  loadAction,
  recoverTimedOutActions,
  runApprovedActionSweep,
};
