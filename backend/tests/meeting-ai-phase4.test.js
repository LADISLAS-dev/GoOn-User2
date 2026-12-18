const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const rbacService = require('../services/rbacService');
const auditLogService = require('../services/auditLogService');
const featureFlagService = require('../services/meetingFeatureFlagService');
const eventBusService = require('../services/eventBusService');
const AIAgentAction = require('../models/AIAgentAction');
const AIWorkflow = require('../models/AIWorkflow');
const AIWorkflowRun = require('../models/AIWorkflowRun');
const AIActionSetting = require('../models/AIActionSetting');

const actionCore = require('../services/aiAction/actionCore');
const actionPlannerService = require('../services/aiAction/actionPlannerService');
const actionApprovalService = require('../services/aiAction/actionApprovalService');
const actionExecutionService = require('../services/aiAction/actionExecutionService');
const actionHistoryService = require('../services/aiAction/actionHistoryService');
const actionRollbackService = require('../services/aiAction/actionRollbackService');
const aiWorkflowEngine = require('../services/aiAction/aiWorkflowEngine');
const emailAssistantService = require('../services/emailAssistantService');
const communicationAssistantService = require('../services/communicationAssistantService');
const calendarAssistantService = require('../services/calendarAssistantService');
const crmAssistantService = require('../services/crmAssistantService');
const documentAssistantService = require('../services/documentAssistantService');
const preMeetingAssistantService = require('../services/preMeetingAssistantService');
const { createAIActionWorker } = require('../workers/aiActionWorker');

const COMPANY_ID = new mongoose.Types.ObjectId().toString();
const OTHER_COMPANY_ID = new mongoose.Types.ObjectId().toString();
const USER_ID = new mongoose.Types.ObjectId().toString();
const OTHER_USER_ID = new mongoose.Types.ObjectId().toString();
const CUSTOMER_ID = new mongoose.Types.ObjectId().toString();
const SESSION_ID = new mongoose.Types.ObjectId().toString();
const NOW = new Date('2026-12-17T10:00:00.000Z');

function clone(value) {
  try {
    return structuredClone(value);
  } catch (_) {
    return JSON.parse(JSON.stringify(value));
  }
}

function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === '$or') return Array.isArray(expected) && expected.some((sub) => matches(doc, sub));
    const value = doc[key];
    if (expected && typeof expected === 'object' && !(expected instanceof Date) && !Array.isArray(expected)) {
      if (Array.isArray(expected.$in)) return expected.$in.some((item) => String(item) === String(value));
      if (Object.prototype.hasOwnProperty.call(expected, '$ne')) return String(value) !== String(expected.$ne);
      if (expected.$gte || expected.$lte) {
        const time = new Date(value || 0).getTime();
        if (expected.$gte && time < new Date(expected.$gte).getTime()) return false;
        if (expected.$lte && time > new Date(expected.$lte).getTime()) return false;
        return true;
      }
      return JSON.stringify(value) === JSON.stringify(expected);
    }
    if (expected instanceof Date || value instanceof Date) {
      return new Date(value || 0).getTime() === new Date(expected || 0).getTime();
    }
    if (typeof expected === 'boolean' || typeof value === 'boolean') return value === expected;
    if (value === undefined || value === null) return expected === value;
    return String(value) === String(expected);
  });
}

function createMemoryModel(initial = []) {
  const docs = initial.map((item) => clone(item));
  const collection = {
    docs,
    async create(data, options = {}) {
      const list = Array.isArray(data) ? data : [data];
      const created = [];
      for (const raw of list) {
        if (raw && raw.companyId && raw.idempotencyKey) {
          const duplicate = docs.find((doc) => String(doc.companyId) === String(raw.companyId) && doc.idempotencyKey === raw.idempotencyKey);
          if (duplicate) {
            const error = new Error('E11000 duplicate key');
            error.code = 11000;
            throw error;
          }
        }
        const now = new Date();
        const doc = {
          _id: raw._id ? String(raw._id) : new mongoose.Types.ObjectId().toString(),
          ...clone(raw),
          createdAt: clone(raw.createdAt || now),
          updatedAt: clone(raw.updatedAt || now),
        };
        docs.push(doc);
        created.push(clone(doc));
      }
      return Array.isArray(data) ? created : created[0];
    },
    find(filter = {}) {
      let result = docs.filter((doc) => matches(doc, filter));
      let sortSpec = null;
      let skipCount = 0;
      let limitCount = null;
      const execute = () => {
        if (sortSpec) {
          const entries = Object.entries(sortSpec);
          result = [...result].sort((a, b) => {
            for (const [key, dir] of entries) {
              const av = a[key] instanceof Date ? a[key].getTime() : a[key];
              const bv = b[key] instanceof Date ? b[key].getTime() : b[key];
              if (av === bv) continue;
              return (av > bv ? 1 : -1) * (Number(dir) < 0 ? -1 : 1);
            }
            return 0;
          });
        }
        const sliced = result.slice(skipCount, limitCount ? skipCount + limitCount : undefined);
        return sliced.map(clone);
      };
      const promise = Promise.resolve().then(execute);
      promise.select = () => promise;
      promise.sort = (spec) => { sortSpec = spec; return promise; };
      promise.skip = (count) => { skipCount = Number(count) || 0; return promise; };
      promise.limit = (count) => { limitCount = Number(count) || null; return promise; };
      promise.lean = () => promise;
      return promise;
    },
    findOne(filter = {}) {
      const promise = Promise.resolve().then(() => {
        const found = docs.find((doc) => matches(doc, filter));
        return found ? clone(found) : null;
      });
      promise.select = () => promise;
      promise.lean = () => promise;
      return promise;
    },
    async findOneAndUpdate(filter = {}, update = {}, options = {}) {
      let index = docs.findIndex((doc) => matches(doc, filter));
      if (index === -1) {
        if (!options.upsert) return null;
        const now = new Date();
        const seed = { _id: new mongoose.Types.ObjectId().toString() };
        for (const [key, value] of Object.entries(filter)) {
          if (!key.startsWith('$') && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')) seed[key] = value;
        }
        const doc = { ...seed, ...clone(update.$set || {}), ...clone(update.$setOnInsert || {}), createdAt: now, updatedAt: now };
        docs.push(doc);
        return clone(doc);
      }
      const current = docs[index];
      const next = { ...current };
      if (update.$set) Object.assign(next, clone(update.$set));
      if (update.$setOnInsert && !current) Object.assign(next, clone(update.$setOnInsert));
      if (update.$inc) {
        for (const [key, value] of Object.entries(update.$inc)) next[key] = Number(next[key] || 0) + Number(value || 0);
      }
      next.updatedAt = new Date();
      docs[index] = next;
      return clone(next);
    },
    async updateOne(filter = {}, update = {}) {
      const index = docs.findIndex((doc) => matches(doc, filter));
      if (index !== -1 && update.$set) docs[index] = { ...docs[index], ...clone(update.$set) };
      return { acknowledged: true };
    },
    async deleteOne(filter = {}) {
      const index = docs.findIndex((doc) => matches(doc, filter));
      if (index === -1) return { deletedCount: 0 };
      docs.splice(index, 1);
      return { deletedCount: 1 };
    },
  };
  return collection;
}

function createModels(overrides = {}) {
  const base = {
    AIAgentAction: createMemoryModel(),
    AIWorkflow: createMemoryModel(),
    AIWorkflowRun: createMemoryModel(),
    AIActionSetting: createMemoryModel(),
    BusinessTask: createMemoryModel(),
    Customer: createMemoryModel([{
      _id: CUSTOMER_ID,
      companyId: COMPANY_ID,
      name: 'ACME',
      email: 'contact@acme.test',
      phone: '+33612345678',
      status: 'active',
      tags: ['vip'],
      notes: 'Client historique.',
      createdBy: USER_ID,
    }]),
    BusinessDocument: createMemoryModel(),
    Notification: createMemoryModel(),
    Appointment: createMemoryModel(),
    MeetingSession: createMemoryModel([{
      _id: SESSION_ID,
      companyId: COMPANY_ID,
      title: 'Réunion ACME',
      status: 'completed',
      customerId: CUSTOMER_ID,
      ownerId: USER_ID,
      scheduledAt: new Date('2026-12-16T09:00:00.000Z'),
      durationSec: 3600,
      goals: '',
    }]),
    MeetingIntelligence: createMemoryModel([{
      _id: new mongoose.Types.ObjectId().toString(),
      companyId: COMPANY_ID,
      meetingId: SESSION_ID,
      customerId: CUSTOMER_ID,
      status: 'ready',
      confidence: 0.86,
      summaries: { executive: 'Point sur le devis ACME et les prochaines étapes.', quick: 'Devis à envoyer vendredi.' },
      understanding: { mainTopic: 'Devis ACME', meetingType: 'commercial', outcome: 'Devis demandé' },
      actions: [{ actionId: 'a1', task: 'Envoyer le devis ACME', owner: 'Marie', dueAt: new Date('2026-12-19T09:00:00.000Z'), priority: 'high', status: 'todo', evidence: 'Marie doit envoyer le devis vendredi' }],
      decisions: [{ decisionId: 'd1', decision: 'Envoyer le devis vendredi', participants: ['Marie'] }],
      risks: [],
      opportunities: [{ opportunityId: 'o1', type: 'upsell', description: 'Extension du contrat ACME', confidence: 0.75 }],
    }]),
    MeetingMemory: createMemoryModel(),
    SmsConsent: createMemoryModel([{ companyId: COMPANY_ID, phone: '+33612345678', optedIn: true, consentAt: new Date('2026-12-01T10:00:00.000Z') }]),
    IntegrationMessage: createMemoryModel(),
    AuditLog: createMemoryModel(),
  };
  return { ...base, ...overrides };
}

function approvedEmailTransport(calls = []) {
  return {
    sendEmail: async (args) => {
      calls.push(args);
      return { providerMessageId: `msg-${calls.length}` };
    },
    sendSms: async (args) => {
      calls.push(args);
      return { providerMessageId: `sms-${calls.length}` };
    },
  };
}

async function planOne(models, suggestion, options = {}) {
  const planned = await actionPlannerService.planActions({
    companyId: COMPANY_ID,
    userId: USER_ID,
    source: suggestion.source || 'test',
    sourceId: suggestion.sourceId || options.sourceId || 'test-source',
    suggestions: [suggestion],
    models,
    now: options.now || NOW,
    idempotencyKey: options.idempotencyKey || '',
  });
  return planned.actions[0];
}

async function planApprove(models, suggestion, options = {}) {
  const action = await planOne(models, suggestion, options);
  const approved = await actionApprovalService.approveAction({
    companyId: COMPANY_ID,
    actorId: USER_ID,
    actionId: action._id,
    models,
    now: options.approveAt || NOW,
  });
  return approved;
}

async function runAction(models, action, options = {}) {
  return actionExecutionService.executeAction({
    actionId: action._id,
    companyId: COMPANY_ID,
    models,
    now: options.now || NOW,
    transports: options.transports || {},
    allowRetry: options.allowRetry === true,
    session: null,
  });
}

test('Phase 4 — registries, model fields and platform permissions', () => {
  assert.deepEqual(actionCore.ACTION_TYPES, [
    'send_email', 'send_sms', 'create_task', 'create_reminder', 'schedule_appointment',
    'update_crm', 'generate_document', 'send_notification', 'prepare_meeting',
  ]);
  assert.deepEqual(actionCore.ACTION_STATUSES, [
    'pending', 'waiting_approval', 'approved', 'executing', 'completed', 'failed', 'cancelled', 'rolled_back',
  ]);
  for (const field of ['companyId', 'userId', 'actionType', 'source', 'confidence', 'status', 'approvalRequired', 'approvedBy', 'executedAt', 'rollbackAvailable', 'metadata']) {
    assert.ok(AIAgentAction.schema.path(field), `AIAgentAction.${field} missing`);
  }
  assert.ok(AIAgentAction.schema.path('actionType').enumValues.includes('rollback_placeholder') === false);
  assert.ok(AIWorkflow.schema.path('triggerEvent'));
  assert.ok(AIWorkflowRun.schema.path('idempotencyKey'));
  assert.ok(AIActionSetting.schema.path('crmAutopilotEnabled'));

  assert.equal(rbacService.DEFAULT_ROLE_VERSION, 22);
  const keys = rbacService.PERMISSIONS.map((permission) => permission.key);
  for (const key of ['ai:actions:read', 'ai:actions:plan', 'ai:actions:approve', 'ai:actions:execute', 'ai:actions:rollback', 'ai:workflows:read', 'ai:workflows:manage', 'ai:communications:draft', 'ai:calendar:manage', 'ai:crm:suggest', 'ai:crm:autopilot', 'ai:documents:generate']) {
    assert.ok(keys.includes(key), `permission ${key} missing`);
  }
  assert.ok(featureFlagService.listMeetingFeatureKeys().includes('aiActionCenter'));
  assert.ok(featureFlagService.listMeetingFeatureKeys().includes('aiCrmAutopilot'));
  for (const eventType of ['ai.action.planned', 'ai.action.completed', 'ai.action.rolled_back', 'ai.workflow.triggered', 'customer.created', 'invoice.pending', 'appointment.created']) {
    assert.ok(eventBusService.MEETING_EVENT_TYPES.has(eventType), `event ${eventType} missing`);
  }
  for (const action of ['ai_action.plan', 'ai_action.approve', 'ai_action.execute', 'ai_action.rollback', 'ai_workflow.trigger', 'ai_crm.autopilot_config']) {
    assert.ok(auditLogService.AUDIT_ACTIONS.has(action), `audit action ${action} missing`);
  }
  for (const entity of ['ai_agent_action', 'ai_workflow', 'ai_workflow_run']) {
    assert.ok(auditLogService.AUDIT_ENTITY_TYPES.has(entity), `audit entity ${entity} missing`);
  }
});

test('planner — transforms a meeting into controlled actions, deduplicates and validates payloads', async () => {
  const models = createModels();
  const planned = await actionPlannerService.planMeetingActions({
    companyId: COMPANY_ID,
    userId: USER_ID,
    meetingId: SESSION_ID,
    models,
    now: NOW,
  });
  assert.equal(planned.created, 5);
  assert.equal(planned.reused, 0);
  assert.equal(planned.requiresApproval, true);
  const types = planned.actions.map((action) => action.actionType).sort();
  assert.deepEqual(types, ['create_reminder', 'create_task', 'generate_document', 'send_email', 'update_crm']);
  for (const action of planned.actions) {
    assert.equal(action.status, 'waiting_approval');
    assert.equal(action.approvalRequired, true);
    assert.equal(String(action.companyId), COMPANY_ID);
    assert.equal(String(action.userId), USER_ID);
    assert.ok(action.confidence >= 0 && action.confidence <= 1);
  }

  const repeated = await actionPlannerService.planMeetingActions({
    companyId: COMPANY_ID,
    userId: USER_ID,
    meetingId: SESSION_ID,
    models,
    now: new Date(NOW.getTime() + 60000),
  });
  assert.equal(repeated.created, 0);
  assert.equal(repeated.reused, 5);
  assert.ok(repeated.actions.every((action) => action.reused === true));
  assert.equal(models.AIAgentAction.docs.length, 5);

  await assert.rejects(
    () => actionPlannerService.planActions({
      companyId: COMPANY_ID,
      userId: USER_ID,
      actionType: 'send_email',
      payload: { to: 'not-an-email', subject: 'Test', body: 'Bonjour' },
      models,
    }),
    (error) => error.code === 'EMAIL_RECIPIENT_REQUIRED' && error.status === 400,
  );
  await assert.rejects(
    () => actionPlannerService.planActions({
      companyId: COMPANY_ID,
      userId: USER_ID,
      actionType: 'send_email',
      payload: { subject: 'Sans destinataire', body: 'Bonjour' },
      models,
    }),
    (error) => error.code === 'EMAIL_RECIPIENT_REQUIRED',
  );
  await assert.rejects(
    () => actionPlannerService.planActions({
      companyId: COMPANY_ID,
      userId: USER_ID,
      actionType: 'delete_everything',
      payload: {},
      models,
    }),
    (error) => error.code === 'INVALID_ACTION_TYPE',
  );
  await assert.rejects(
    () => actionPlannerService.planActions({ companyId: 'bad', userId: USER_ID, actionType: 'create_task', payload: { title: 'x' }, models }),
    (error) => error.status === 400,
  );
});

test('approval center — approve, modify, postpone, reject, cancel and tenant isolation', async () => {
  const models = createModels();
  const action = await planOne(models, {
    actionType: 'create_task',
    title: 'Envoyer le devis',
    payload: { title: 'Envoyer le devis ACME', description: 'Avant vendredi' },
  });
  assert.equal(action.status, 'waiting_approval');

  const crossTenant = await actionApprovalService.loadAction({ companyId: OTHER_COMPANY_ID, actionId: action._id, models }).catch((error) => error);
  assert.equal(crossTenant.status, 404);
  assert.equal(crossTenant.code, 'AI_ACTION_NOT_FOUND');

  const modified = await actionApprovalService.modifyAction({
    companyId: COMPANY_ID,
    actorId: USER_ID,
    actionId: action._id,
    title: 'Envoyer le devis révisé',
    payloadUpdates: { description: 'Avant vendredi 18h' },
    models,
    now: NOW,
  });
  assert.equal(modified.title, 'Envoyer le devis révisé');
  assert.equal(modified.payload.description, 'Avant vendredi 18h');
  assert.equal(modified.status, 'waiting_approval');

  const postponed = await actionApprovalService.postponeAction({
    companyId: COMPANY_ID,
    actorId: USER_ID,
    actionId: action._id,
    until: '2026-12-18T09:00:00.000Z',
    reason: 'Client absent',
    models,
    now: NOW,
  });
  assert.equal(postponed.status, 'waiting_approval');
  assert.equal(postponed.postponeCount, 1);
  assert.equal(new Date(postponed.scheduledAt).toISOString(), '2026-12-18T09:00:00.000Z');

  const approved = await actionApprovalService.approveAction({
    companyId: COMPANY_ID,
    actorId: USER_ID,
    actionId: action._id,
    models,
    now: NOW,
  });
  assert.equal(approved.status, 'approved');
  assert.equal(approved.approvedBy, USER_ID);
  assert.equal(approved.reused, false);
  const approvedAgain = await actionApprovalService.approveAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: action._id, models });
  assert.equal(approvedAgain.reused, true);

  const rejectedAction = await planOne(models, { actionType: 'create_reminder', payload: { title: 'Rappel', message: 'Suivre le devis' }, sourceId: 'reject-1' });
  const rejected = await actionApprovalService.rejectAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: rejectedAction._id, reason: 'Pas nécessaire', models, now: NOW });
  assert.equal(rejected.status, 'cancelled');
  assert.equal(rejected.metadata.rejected, true);
  assert.equal(rejected.metadata.rejectionReason, 'Pas nécessaire');

  const cancelAction = await planOne(models, { actionType: 'create_task', payload: { title: 'Tâche à annuler' }, sourceId: 'cancel-1' });
  const cancelled = await actionApprovalService.cancelAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: cancelAction._id, reason: 'Doublon', models, now: NOW });
  assert.equal(cancelled.status, 'cancelled');

  await assert.rejects(
    () => actionApprovalService.approveAction({ companyId: OTHER_COMPANY_ID, actorId: OTHER_USER_ID, actionId: action._id, models }),
    (error) => error.status === 404,
  );
  await assert.rejects(
    () => actionApprovalService.modifyAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: action._id, title: 'Trop tard', models }),
    (error) => error.code === 'AI_ACTION_INVALID_STATE',
  );
});

test('execution — internal actions create real records with rollback metadata', async () => {
  const models = createModels();
  const transports = approvedEmailTransport();

  const task = await planApprove(models, { actionType: 'create_task', payload: { title: 'Envoyer le devis ACME', description: 'Action réunion', priority: 'high', dueAt: '2026-12-19T09:00:00.000Z' }, sourceId: 'exec-task' });
  const taskResult = await runAction(models, task, { transports });
  assert.equal(taskResult.status, 'completed');
  assert.equal(taskResult.rollbackAvailable, true);
  assert.equal(taskResult.result.created, true);
  assert.ok(models.BusinessTask.docs.some((doc) => doc._id === taskResult.result.taskId && doc.companyId === COMPANY_ID && doc.status === 'todo'));

  const reminder = await planApprove(models, { actionType: 'create_reminder', payload: { title: 'Rappel devis', message: 'Relancer vendredi', scheduledAt: '2026-12-19T08:00:00.000Z' }, sourceId: 'exec-reminder' });
  const reminderResult = await runAction(models, reminder, { transports });
  assert.equal(reminderResult.status, 'completed');
  assert.ok(reminderResult.result.notificationId);
  assert.ok(models.Notification.docs.some((doc) => doc._id === reminderResult.result.notificationId && doc.type === 'ai_reminder'));

  const notification = await planApprove(models, { actionType: 'send_notification', payload: { title: 'Info interne', message: 'Devis envoyé', channel: 'notification' }, sourceId: 'exec-notification' });
  const notificationResult = await runAction(models, notification, { transports });
  assert.equal(notificationResult.status, 'completed');
  assert.equal(notificationResult.result.externalSendPerformed, false);
  assert.ok(models.Notification.docs.some((doc) => doc._id === notificationResult.result.notificationId && doc.type === 'ai_notification'));

  const appointment = await planApprove(models, { actionType: 'schedule_appointment', payload: { title: 'Rendez-vous de suivi', startAt: '2026-12-22T14:00:00.000Z', durationMinutes: 30, timezone: 'Europe/Paris' }, sourceId: 'exec-appointment' });
  const appointmentResult = await runAction(models, appointment, { transports });
  assert.equal(appointmentResult.status, 'completed');
  assert.ok(appointmentResult.result.appointmentId);
  assert.ok(models.Appointment.docs.some((doc) => doc._id === appointmentResult.result.appointmentId && doc.status === 'pending'));

  const document = await planApprove(models, { actionType: 'generate_document', payload: { title: 'Compte rendu ACME', documentType: 'meeting_summary', source: 'meeting:test', version: 2 }, sourceId: 'exec-doc' });
  const documentResult = await runAction(models, document, { transports });
  assert.equal(documentResult.status, 'completed');
  assert.ok(documentResult.result.documentId);
  assert.equal(documentResult.result.aiAuthor, 'GoOn AI');
  assert.equal(documentResult.result.version, 2);
  const storedDoc = models.BusinessDocument.docs.find((doc) => doc._id === documentResult.result.documentId);
  assert.ok(storedDoc.content.includes('GoOn AI'));
  assert.ok(storedDoc.content.includes('meeting:test'));

  const crmNote = await planApprove(models, { actionType: 'update_crm', payload: { crmOperation: 'add_note', customerId: CUSTOMER_ID, note: 'Suite réunion : devis à envoyer.' }, sourceId: 'exec-crm-note' });
  const crmResult = await runAction(models, crmNote, { transports });
  assert.equal(crmResult.status, 'completed');
  assert.equal(crmResult.result.created, false);
  const customer = models.Customer.docs.find((doc) => doc._id === CUSTOMER_ID);
  assert.ok(customer.notes.includes('Suite réunion'));
  assert.deepEqual(crmResult.rollbackData.previous, { notes: 'Client historique.' });

  const crmCreated = await planApprove(models, { actionType: 'update_crm', payload: { crmOperation: 'create_contact', name: 'Nouveau Prospect', email: 'prospect@example.test', status: 'lead', tags: ['ia'] }, sourceId: 'exec-crm-create' });
  const crmCreatedResult = await runAction(models, crmCreated, { transports });
  assert.equal(crmCreatedResult.status, 'completed');
  assert.equal(crmCreatedResult.result.created, true);
  assert.ok(models.Customer.docs.some((doc) => doc._id === crmCreatedResult.result.customerId && doc.name === 'Nouveau Prospect'));

  const prepare = await planApprove(models, { actionType: 'prepare_meeting', payload: { meetingId: SESSION_ID, customerId: CUSTOMER_ID }, sourceId: 'exec-prepare' });
  const originalPrepare = preMeetingAssistantService.prepareMeeting;
  preMeetingAssistantService.prepareMeeting = async () => ({ customerSummary: 'Préparation ACME', completeness: { score: 80 } });
  try {
    const prepareResult = await runAction(models, prepare, { transports });
    assert.equal(prepareResult.status, 'completed');
    assert.equal(prepareResult.result.prepared, true);
    assert.equal(prepareResult.rollbackAvailable, false);
  } finally {
    preMeetingAssistantService.prepareMeeting = originalPrepare;
  }
});

test('execution — external email/SMS are audited, consent-gated and never sent without approval', async () => {
  const models = createModels();
  const calls = [];
  const transports = approvedEmailTransport(calls);

  const emailAction = await planOne(models, { actionType: 'send_email', payload: { to: 'contact@acme.test', subject: 'Suivi réunion', body: 'Bonjour, voici le suivi.' }, sourceId: 'exec-email' });
  await assert.rejects(() => runAction(models, emailAction, { transports }), (error) => error.code === 'ACTION_NOT_APPROVED' && error.status === 403);
  assert.equal(calls.length, 0);

  const emailApproved = await actionApprovalService.approveAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: emailAction._id, models, now: NOW });
  const emailResult = await runAction(models, emailApproved, { transports });
  assert.equal(emailResult.status, 'completed');
  assert.equal(emailResult.result.externalSendPerformed, true);
  assert.equal(emailResult.result.providerMessageId, 'msg-1');
  assert.equal(emailResult.rollbackAvailable, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, 'contact@acme.test');

  const smsAction = await planOne(models, { actionType: 'send_sms', payload: { to: '+33612345678', body: 'Bonjour, suivi de votre réunion.', consentGranted: false }, sourceId: 'exec-sms' });
  const smsApproved = await actionApprovalService.approveAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: smsAction._id, models, now: NOW });
  const smsResult = await runAction(models, smsApproved, { transports: { ...transports, checkSmsConsent: async () => ({ optedIn: false }) } });
  assert.equal(smsResult.status, 'failed');
  assert.equal(smsResult.lastError.includes('accord'), true);
  assert.equal(smsResult.metadata.retryable, false);
  assert.equal(smsResult.metadata.lastErrorCode, 'SMS_CONSENT_REQUIRED');
  assert.equal(smsResult.rollbackAvailable, false);

  const smsConsentAction = await planOne(models, { actionType: 'send_sms', payload: { to: '+33612345678', body: 'Bonjour, suivi de votre réunion.', consentGranted: false }, sourceId: 'exec-sms-consent' });
  const smsConsentApproved = await actionApprovalService.approveAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: smsConsentAction._id, models, now: NOW });
  const smsConsentResult = await runAction(models, smsConsentApproved, { transports });
  assert.equal(smsConsentResult.status, 'completed');
  assert.equal(smsConsentResult.result.channel, 'sms');
  assert.equal(calls.some((call) => String(call.to || '').includes('33612345678')), true);
});

test('rollback — restores internal records and compensates external sends', async () => {
  const models = createModels();
  const transports = approvedEmailTransport();

  const task = await planApprove(models, { actionType: 'create_task', payload: { title: 'Tâche rollback' }, sourceId: 'rb-task' });
  const taskExecuted = await runAction(models, task, { transports });
  const taskRolled = await actionRollbackService.rollbackAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: taskExecuted._id, reason: 'Erreur', models, now: NOW });
  assert.equal(taskRolled.status, 'rolled_back');
  assert.equal(taskRolled.rollbackAvailable, false);
  assert.equal(taskRolled.reused, false);
  assert.equal(models.BusinessTask.docs.find((doc) => doc._id === taskExecuted.result.taskId).status, 'cancelled');
  const taskRolledAgain = await actionRollbackService.rollbackAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: taskExecuted._id, models, now: NOW });
  assert.equal(taskRolledAgain.reused, true);

  const crm = await planApprove(models, { actionType: 'update_crm', payload: { crmOperation: 'update_status', customerId: CUSTOMER_ID, status: 'inactive' }, sourceId: 'rb-crm' });
  const crmExecuted = await runAction(models, crm, { transports });
  assert.equal(crmExecuted.status, 'completed');
  assert.equal(models.Customer.docs.find((doc) => doc._id === CUSTOMER_ID).status, 'inactive');
  const crmRolled = await actionRollbackService.rollbackAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: crmExecuted._id, models, now: NOW });
  assert.equal(crmRolled.status, 'rolled_back');
  assert.equal(models.Customer.docs.find((doc) => doc._id === CUSTOMER_ID).status, 'active');

  const crmCreated = await planApprove(models, { actionType: 'update_crm', payload: { crmOperation: 'create_contact', name: 'Contact temporaire' }, sourceId: 'rb-crm-created' });
  const crmCreatedExecuted = await runAction(models, crmCreated, { transports });
  const createdId = crmCreatedExecuted.result.customerId;
  assert.ok(models.Customer.docs.some((doc) => doc._id === createdId));
  const crmCreatedRolled = await actionRollbackService.rollbackAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: crmCreatedExecuted._id, models, now: NOW });
  assert.equal(crmCreatedRolled.status, 'rolled_back');
  assert.equal(crmCreatedRolled.rollbackResult.details.deleted, true);
  assert.equal(models.Customer.docs.some((doc) => doc._id === createdId), false);

  const appointment = await planApprove(models, { actionType: 'schedule_appointment', payload: { title: 'RDV rollback', startAt: '2026-12-23T10:00:00.000Z', durationMinutes: 30 }, sourceId: 'rb-appt' });
  const appointmentExecuted = await runAction(models, appointment, { transports });
  const appointmentRolled = await actionRollbackService.rollbackAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: appointmentExecuted._id, models, now: NOW });
  assert.equal(appointmentRolled.status, 'rolled_back');
  assert.equal(models.Appointment.docs.find((doc) => doc._id === appointmentExecuted.result.appointmentId).status, 'cancelled');

  const document = await planApprove(models, { actionType: 'generate_document', payload: { title: 'Doc rollback', documentType: 'report', source: 'test' }, sourceId: 'rb-doc' });
  const documentExecuted = await runAction(models, document, { transports });
  const documentRolled = await actionRollbackService.rollbackAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: documentExecuted._id, models, now: NOW });
  assert.equal(documentRolled.status, 'rolled_back');
  assert.ok(models.BusinessDocument.docs.find((doc) => doc._id === documentExecuted.result.documentId).archivedAt);

  const email = await planApprove(models, { actionType: 'send_email', payload: { to: 'contact@acme.test', subject: 'Suivi', body: 'Bonjour' }, sourceId: 'rb-email' });
  const emailExecuted = await runAction(models, email, { transports });
  const emailRolled = await actionRollbackService.rollbackAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: emailExecuted._id, reason: 'Erreur de destinataire', models, now: NOW });
  assert.equal(emailRolled.status, 'rolled_back');
  assert.equal(emailRolled.rollbackResult.details.compensation, 'cancellation_recorded');
  assert.equal(emailRolled.rollbackResult.details.externalUnsendable, true);

  const failedAction = await planOne(models, { actionType: 'create_task', payload: { title: 'Pas exécutée' }, sourceId: 'rb-not-done' });
  await assert.rejects(
    () => actionRollbackService.rollbackAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: failedAction._id, models }),
    (error) => error.code === 'ACTION_NOT_ROLLBACKABLE',
  );
  await assert.rejects(
    () => actionRollbackService.rollbackAction({ companyId: OTHER_COMPANY_ID, actorId: OTHER_USER_ID, actionId: taskExecuted._id, models }),
    (error) => error.status === 404,
  );
});

test('reliability — retry, timeout recovery, idempotence and worker outbox events', async () => {
  const models = createModels();
  let failOnce = true;
  const flaky = {
    sendEmail: async (args) => {
      if (failOnce) {
        failOnce = false;
        const error = new Error('SMTP temporairement indisponible');
        error.status = 503;
        throw error;
      }
      return { providerMessageId: 'retry-ok' };
    },
  };
  const email = await planApprove(models, { actionType: 'send_email', payload: { to: 'contact@acme.test', subject: 'Retry', body: 'Bonjour' }, sourceId: 'retry-email' });
  const first = await runAction(models, email, { transports: flaky });
  assert.equal(first.status, 'failed');
  assert.equal(first.metadata.retryable, true);
  assert.equal(first.metadata.lastErrorCode, '');
  assert.ok(first.nextRetryAt);

  const earlySweep = await actionExecutionService.runApprovedActionSweep({ companyId: COMPANY_ID, models, now: new Date(NOW.getTime() + 1000), limit: 10 });
  assert.equal(earlySweep.processed, 0);

  const laterSweep = await actionExecutionService.runApprovedActionSweep({ companyId: COMPANY_ID, models, now: new Date(NOW.getTime() + 2 * 60000), transports: flaky, limit: 10 });
  assert.equal(laterSweep.processed, 1);
  assert.equal(laterSweep.completed, 1);
  assert.equal(laterSweep.results[0].status, 'completed');
  const storedEmail = models.AIAgentAction.docs.find((doc) => doc._id === email._id);
  assert.equal(storedEmail.status, 'completed');
  assert.equal(storedEmail.attempts, 2);

  const replay = await runAction(models, storedEmail, { transports: flaky, now: new Date(NOW.getTime() + 3 * 60000) });
  assert.equal(replay.reused, true);
  assert.equal(replay.status, 'completed');

  const stuckId = new mongoose.Types.ObjectId().toString();
  await models.AIAgentAction.create({
    _id: stuckId,
    companyId: COMPANY_ID,
    userId: USER_ID,
    actionType: 'create_task',
    source: 'test',
    title: 'Action bloquée',
    status: 'executing',
    approvalRequired: true,
    approvedBy: USER_ID,
    attempts: 1,
    maxAttempts: 3,
    payload: { title: 'Action bloquée' },
    executionStartedAt: new Date(NOW.getTime() - 10 * 60000),
    metadata: {},
    history: [],
  });
  const timedOut = await actionExecutionService.recoverTimedOutActions({ companyId: COMPANY_ID, models, now: NOW, timeoutMs: 60000 });
  assert.equal(timedOut.length, 1);
  assert.equal(timedOut[0].status, 'failed');
  assert.equal(timedOut[0].metadata.retryable, true);
  assert.equal(timedOut[0].metadata.lastErrorCode, 'ACTION_TIMEOUT');
  assert.ok(new Date(timedOut[0].nextRetryAt).getTime() <= NOW.getTime());

  const events = [];
  const worker = createAIActionWorker({
    persistHealth: false,
    logger: { warn() {} },
    runSweep: async () => ({
      processed: 1,
      completed: 1,
      failed: 0,
      retried: 0,
      timedOut: 0,
      results: [{ actionId: 'a1', companyId: COMPANY_ID, userId: USER_ID, status: 'completed', reused: false, rollbackAvailable: true }],
    }),
    createOutboxEvent: async (event) => { events.push(event); },
  });
  const tickResult = await worker.runOnce();
  assert.equal(tickResult.processed, 1);
  assert.equal(tickResult.completed, 1);
  assert.equal(tickResult.eventsCreated, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].eventType, 'ai.action.completed');
  assert.equal(events[0].payload.companyId, COMPANY_ID);
  assert.equal(events[0].payload.data.rollbackAvailable, true);
});

test('AI assistants — email, SMS, calendar, CRM and document controls', async () => {
  const emailDraft = emailAssistantService.generateFollowUpEmail({
    meeting: { title: 'Réunion ACME' },
    customer: { name: 'ACME', email: 'contact@acme.test' },
    summary: 'Point sur le devis.',
    actions: [{ task: 'Envoyer le devis', owner: 'Marie' }],
    decisions: [{ decision: 'Envoyer vendredi' }],
  });
  assert.equal(emailDraft.requiresValidation, true);
  assert.equal(emailDraft.externalSendPerformed, false);
  const summary = emailAssistantService.summarizeBeforeSend({ subject: 'Suivi', body: 'Bonjour, merci pour votre temps. Cordialement.', to: 'contact@acme.test' });
  assert.equal(summary.requiresValidation, true);
  assert.ok(summary.summary);
  const adapted = emailAssistantService.adaptTone({ text: 'Bonjour, merci pour votre temps. Cordialement.', tone: 'friendly', language: 'en' });
  assert.equal(adapted.language, 'en');

  const sms = await communicationAssistantService.createSmsDraft({
    companyId: COMPANY_ID,
    userId: USER_ID,
    customer: { name: 'ACME', phone: '+33612345678' },
    body: 'Suivi de votre réunion.',
    strict: false,
    models: { SmsConsent: createMemoryModel([{ companyId: COMPANY_ID, phone: '+33612345678', optedIn: true }]) },
  });
  assert.equal(sms.requiresValidation, true);
  assert.equal(sms.externalSendPerformed, false);
  assert.equal(sms.consent.verified, true);

  const slots = await calendarAssistantService.suggestSlots({
    companyId: COMPANY_ID,
    from: new Date('2026-12-18T08:00:00.000Z'),
    durationMinutes: 30,
    timezone: 'Europe/Paris',
    preferences: { workingHoursStart: '09:00', workingHoursEnd: '18:00', workingDays: [1, 2, 3, 4, 5] },
    busy: [{ startAt: '2026-12-18T09:00:00.000Z', endAt: '2026-12-18T10:00:00.000Z' }],
    models: { Appointment: createMemoryModel() },
    now: NOW,
    maxSlots: 4,
  });
  assert.ok(slots.slots.length > 0);
  for (const slot of slots.slots) {
    const start = new Date(slot.startAt).getTime();
    const end = new Date(slot.endAt).getTime();
    assert.equal(end - start, 30 * 60000);
    assert.equal(slots.slots.some((other) => other !== slot && start < new Date(other.endAt).getTime() && end > new Date(other.startAt).getTime()), false);
  }
  const conflict = calendarAssistantService.detectConflicts({
    startAt: '2026-12-18T09:15:00.000Z',
    endAt: '2026-12-18T09:45:00.000Z',
    busy: [{ startAt: '2026-12-18T09:00:00.000Z', endAt: '2026-12-18T10:00:00.000Z' }],
  });
  assert.equal(conflict.hasConflict, true);
  const agenda = calendarAssistantService.prepareAgenda({
    title: 'Comité produit',
    date: '2026-12-18T09:00:00.000Z',
    timezone: 'Europe/Paris',
    durationMinutes: 60,
    items: [{ title: 'Revue roadmap', durationMinutes: 20 }, { title: 'Décisions', durationMinutes: 15 }],
  });
  assert.ok(agenda.agenda.length >= 2);
  assert.equal(agenda.timezone, 'Europe/Paris');

  const crmDefault = await crmAssistantService.suggestCrmProposals({
    companyId: COMPANY_ID,
    userId: USER_ID,
    meetingId: SESSION_ID,
    mode: 'auto',
    settings: { crmAutopilotEnabled: false, explicitCompanyApproval: false },
    models: createModels(),
    now: NOW,
  });
  assert.equal(crmDefault.mode, 'suggestion');
  assert.equal(crmDefault.autoAllowed, false);
  assert.equal(crmDefault.autoDowngraded, true);
  assert.equal(crmDefault.requiresApproval, true);
  assert.ok(crmDefault.proposals.length > 0);

  const crmModels = createModels();
  await assert.rejects(
    () => crmAssistantService.setCrmAutopilot({ companyId: COMPANY_ID, userId: USER_ID, enabled: true, explicitCompanyApproval: true, isOwner: false, models: crmModels }),
    (error) => error.code === 'CRM_AUTOPILOT_OWNER_REQUIRED' && error.status === 403,
  );
  await assert.rejects(
    () => crmAssistantService.setCrmAutopilot({ companyId: COMPANY_ID, userId: USER_ID, enabled: true, explicitCompanyApproval: false, isOwner: true, models: crmModels }),
    (error) => error.code === 'COMPANY_APPROVAL_REQUIRED',
  );
  const configured = await crmAssistantService.setCrmAutopilot({ companyId: COMPANY_ID, userId: USER_ID, enabled: true, explicitCompanyApproval: true, isOwner: true, models: crmModels, now: NOW });
  assert.equal(configured.enabled, true);
  const autopilot = await crmAssistantService.getCrmAutopilot({ companyId: COMPANY_ID, models: crmModels });
  assert.equal(autopilot.enabled, true);
  assert.equal(autopilot.explicitCompanyApproval, true);

  const draftDoc = documentAssistantService.generateDocumentDraft({
    type: 'quote_draft',
    title: 'Devis ACME',
    source: 'meeting:test',
    data: { summary: 'Devis pour ACME.', customerName: 'ACME', items: ['Module Premium'] },
    version: 3,
  });
  assert.equal(draftDoc.metadata.aiAuthor, 'GoOn AI');
  assert.equal(draftDoc.metadata.source, 'meeting:test');
  assert.equal(draftDoc.metadata.version, 3);
  assert.ok(draftDoc.content.includes('GoOn AI'));
  assert.ok(draftDoc.content.includes('meeting:test'));
  assert.equal(draftDoc.requiresValidation, true);
  assert.equal(draftDoc.externalSendPerformed, false);
});

test('workflow engine — approval-gated workflows, idempotent runs and built-in event templates', async () => {
  const models = createModels();
  const created = await aiWorkflowEngine.createWorkflow({
    companyId: COMPANY_ID,
    userId: USER_ID,
    name: 'Relance facture',
    triggerEvent: 'invoice.pending',
    steps: [{ actionType: 'create_task', title: 'Relancer la facture', payload: { title: 'Relancer la facture en attente', description: 'Workflow facture' } }],
    models,
    now: NOW,
  });
  assert.equal(created.approvalStatus, 'pending');
  assert.equal(created.enabled, false);

  await assert.rejects(
    () => aiWorkflowEngine.triggerWorkflow({ companyId: COMPANY_ID, userId: USER_ID, workflowId: created._id, models, now: NOW }),
    (error) => error.code === 'AI_WORKFLOW_NOT_APPROVED' && error.status === 403,
  );

  const approved = await aiWorkflowEngine.approveWorkflow({ companyId: COMPANY_ID, userId: USER_ID, workflowId: created._id, approved: true, models, now: NOW });
  assert.equal(approved.approvalStatus, 'approved');
  assert.equal(approved.enabled, true);

  const triggered = await aiWorkflowEngine.triggerWorkflow({
    companyId: COMPANY_ID,
    userId: USER_ID,
    workflowId: created._id,
    aggregateId: 'invoice-42',
    payload: { invoiceNumber: 'F-2026-42' },
    idempotencyKey: 'wf-run-1',
    models,
    now: NOW,
  });
  assert.equal(triggered.reused, false);
  assert.equal(triggered.actions.length, 1);
  assert.equal(triggered.actions[0].actionType, 'create_task');
  assert.equal(triggered.actions[0].status, 'waiting_approval');
  assert.equal(String(triggered.actions[0].workflowId), created._id);
  assert.equal(triggered.run.status, 'proposed');

  const repeated = await aiWorkflowEngine.triggerWorkflow({
    companyId: COMPANY_ID,
    userId: USER_ID,
    workflowId: created._id,
    aggregateId: 'invoice-42',
    payload: { invoiceNumber: 'F-2026-42' },
    idempotencyKey: 'wf-run-1',
    models,
    now: NOW,
  });
  assert.equal(repeated.reused, true);
  assert.equal(repeated.actions.length, 0);

  const listed = await aiWorkflowEngine.listWorkflows({ companyId: COMPANY_ID, userId: USER_ID, models });
  assert.equal(listed.workflows.length, 1);
  assert.ok(listed.templates.length >= 3);
  assert.ok(listed.triggers.includes('meeting.completed'));

  const otherTenant = await aiWorkflowEngine.triggerWorkflow({ companyId: OTHER_COMPANY_ID, userId: OTHER_USER_ID, workflowId: created._id, models }).catch((error) => error);
  assert.equal(otherTenant.status, 404);

  const customerModels = createModels();
  const customerEvent = await aiWorkflowEngine.handleEvent({
    companyId: COMPANY_ID,
    eventType: 'customer.created',
    aggregateId: CUSTOMER_ID,
    payload: { customerName: 'ACME', customerEmail: 'contact@acme.test', summary: 'Nouveau client intéressé par le devis.' },
    userId: USER_ID,
    idempotencyKey: 'evt-customer-1',
    models: customerModels,
    now: NOW,
  });
  assert.equal(customerEvent.triggered, 1);
  assert.equal(customerEvent.actions.length, 1);
  assert.equal(customerEvent.actions[0].actionType, 'generate_document');
  assert.equal(customerEvent.actions[0].status, 'waiting_approval');
  assert.ok(customerModels.AIWorkflowRun.docs.some((run) => run.triggerEvent === 'customer.created' && run.status === 'proposed'));
  const duplicateCustomerEvent = await aiWorkflowEngine.handleEvent({
    companyId: COMPANY_ID,
    eventType: 'customer.created',
    aggregateId: CUSTOMER_ID,
    payload: { customerName: 'ACME' },
    userId: USER_ID,
    idempotencyKey: 'evt-customer-1',
    models: customerModels,
    now: NOW,
  });
  assert.equal(duplicateCustomerEvent.runs[0].reused, true);
  assert.equal(duplicateCustomerEvent.actions.length, 0);

  const invoiceModels = createModels();
  const invoiceEvent = await aiWorkflowEngine.handleEvent({
    companyId: COMPANY_ID,
    eventType: 'invoice.pending',
    aggregateId: 'invoice-99',
    payload: { invoiceNumber: 'F-99', customerName: 'ACME' },
    userId: USER_ID,
    idempotencyKey: 'evt-invoice-1',
    models: invoiceModels,
    now: NOW,
  });
  assert.equal(invoiceEvent.actions.length, 1);
  assert.equal(invoiceEvent.actions[0].actionType, 'create_reminder');
  assert.equal(invoiceEvent.actions[0].status, 'waiting_approval');

  const meetingModels = createModels();
  const meetingEvent = await aiWorkflowEngine.handleEvent({
    companyId: COMPANY_ID,
    eventType: 'meeting.completed',
    aggregateId: SESSION_ID,
    payload: { meetingId: SESSION_ID, actorId: USER_ID },
    userId: USER_ID,
    idempotencyKey: 'evt-meeting-1',
    models: meetingModels,
    now: NOW,
  });
  assert.equal(meetingEvent.actions.length, 5);
  assert.ok(meetingEvent.actions.every((action) => action.status === 'waiting_approval'));
  assert.ok(meetingModels.AIWorkflowRun.docs.some((run) => run.triggerEvent === 'meeting.completed' && run.status === 'proposed'));
});

test('history and analytics — pending list, tenant scope, time saved, refusal rate, errors and AI cost', async () => {
  const models = createModels();
  const transports = approvedEmailTransport();

  const email = await planOne(models, { actionType: 'send_email', payload: { to: 'contact@acme.test', subject: 'Suivi', body: 'Bonjour' }, sourceId: 'ana-email', aiCostUsd: 0.02 });
  await actionApprovalService.approveAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: email._id, models, now: new Date(NOW.getTime() + 60000) });
  await runAction(models, models.AIAgentAction.docs.find((doc) => doc._id === email._id), { transports, now: new Date(NOW.getTime() + 2 * 60000) });

  const task = await planOne(models, { actionType: 'create_task', payload: { title: 'Tâche analyse' }, sourceId: 'ana-task', aiCostUsd: 0.01 });
  await actionApprovalService.approveAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: task._id, models, now: new Date(NOW.getTime() + 60000) });
  await runAction(models, models.AIAgentAction.docs.find((doc) => doc._id === task._id), { transports, now: new Date(NOW.getTime() + 2 * 60000) });

  const reminder = await planOne(models, { actionType: 'create_reminder', payload: { title: 'Rappel refusé' }, sourceId: 'ana-reminder' });
  await actionApprovalService.rejectAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: reminder._id, reason: 'Inutile', models, now: NOW });

  const failing = await planOne(models, { actionType: 'send_email', payload: { to: 'contact@acme.test', subject: 'Échec', body: 'Bonjour' }, sourceId: 'ana-fail' });
  await actionApprovalService.approveAction({ companyId: COMPANY_ID, actorId: USER_ID, actionId: failing._id, models, now: NOW });
  const failingExecuted = await runAction(models, models.AIAgentAction.docs.find((doc) => doc._id === failing._id), {
    transports: { sendEmail: async () => { const error = new Error('Refus définitif'); error.status = 400; throw error; } },
    now: NOW,
  });
  assert.equal(failingExecuted.status, 'failed');
  assert.equal(failingExecuted.metadata.retryable, false);

  const pendingAction = await planOne(models, { actionType: 'create_task', payload: { title: 'Action en attente' }, sourceId: 'ana-pending' });
  assert.equal(pendingAction.status, 'waiting_approval');

  const otherAction = await actionPlannerService.planActions({
    companyId: OTHER_COMPANY_ID,
    userId: OTHER_USER_ID,
    actionType: 'create_task',
    payload: { title: 'Autre entreprise' },
    models,
    now: NOW,
  });
  assert.equal(otherAction.actions[0].status, 'waiting_approval');

  const pending = await actionHistoryService.listPendingActions({ companyId: COMPANY_ID, userId: USER_ID, models });
  assert.ok(pending.every((action) => action.companyId === COMPANY_ID));
  assert.ok(pending.some((action) => action._id === pendingAction._id));
  assert.equal(pending.length, 1);
  assert.equal(pending.some((action) => action._id === otherAction.actions[0]._id), false);

  const crossTimeline = await actionHistoryService.getActionTimeline({ companyId: COMPANY_ID, actionId: otherAction.actions[0]._id, models }).catch((error) => error);
  assert.equal(crossTimeline.status, 404);

  const history = await actionHistoryService.getActionHistory({ companyId: COMPANY_ID, userId: USER_ID, models, limit: 50 });
  assert.equal(history.count, 5);
  assert.equal(history.actions.every((action) => action.companyId === COMPANY_ID), true);
  const cancelledHistory = await actionHistoryService.getActionHistory({ companyId: COMPANY_ID, userId: USER_ID, status: 'cancelled', models });
  assert.equal(cancelledHistory.count, 1);

  const analytics = await actionHistoryService.getActionAnalytics({
    companyId: COMPANY_ID,
    userId: USER_ID,
    periodDays: 30,
    models,
    now: new Date(NOW.getTime() + 3600000),
  });
  assert.equal(analytics.proposed, 5);
  assert.equal(analytics.completed, 2);
  assert.equal(analytics.accepted, 2);
  assert.equal(analytics.refused, 1);
  assert.equal(analytics.waitingApproval, 1);
  assert.equal(analytics.failed, 1);
  assert.equal(analytics.errors, 1);
  assert.equal(analytics.timeSavedMinutes, 9);
  assert.equal(analytics.aiCostUsd, 0.03);
  assert.equal(analytics.byType.send_email.failed, 1);
  assert.equal(analytics.byType.create_task.completed, 1);
  assert.equal(analytics.approvalRate, 67);
  assert.equal(analytics.refusalRate, 33);
  assert.equal(analytics.generatedAt, new Date(NOW.getTime() + 3600000).toISOString());
});

test('routes — RBAC, feature flags, privacy, audit and outbox wiring', async () => {
  const routePath = require.resolve('../routes/aiActionRoutes');
  const rbacService = require('../services/rbacService');
  const auditLogService = require('../services/auditLogService');
  const flagsService = require('../services/meetingFeatureFlagService');
  const privacyPolicyService = require('../services/privacy/privacyPolicyService');
  const privacyAccessService = require('../services/privacy/privacyAccessService');
  const transactionService = require('../services/meetingTransactionService');
  const planner = require('../services/aiAction/actionPlannerService');
  const approval = require('../services/aiAction/actionApprovalService');
  const execution = require('../services/aiAction/actionExecutionService');
  const historyService = require('../services/aiAction/actionHistoryService');
  const rollback = require('../services/aiAction/actionRollbackService');

  const originals = {
    resolveCompanyAccess: rbacService.resolveCompanyAccess,
    logAuditEvent: auditLogService.logAuditEvent,
    resolveMeetingFeatures: flagsService.resolveMeetingFeatures,
    resolveRuntimePolicy: privacyPolicyService.resolveRuntimePolicy,
    authorizePrivacyAccess: privacyAccessService.authorizePrivacyAccess,
    executeMeetingAction: transactionService.executeMeetingAction,
    planActions: planner.planActions,
    approveAction: approval.approveAction,
    executeAction: execution.executeAction,
    listPendingActions: historyService.listPendingActions,
    getActionAnalytics: historyService.getActionAnalytics,
    rollbackAction: rollback.rollbackAction,
  };

  const audits = [];
  const outbox = [];
  let accessDenied = false;
  let privacyDenied = false;
  let features = { aiActionCenter: { enabled: true }, aiActionAnalytics: { enabled: true }, aiActionExecution: { enabled: true } };
  const sampleAction = {
    _id: 'a1',
    companyId: COMPANY_ID,
    userId: USER_ID,
    actionType: 'create_task',
    status: 'waiting_approval',
    approvalRequired: true,
    title: 'Envoyer le devis',
    rollbackAvailable: false,
    reused: false,
  };

  rbacService.resolveCompanyAccess = async () => (accessDenied ? { error: { status: 403, message: 'Permission insuffisante.' } } : { user: { _id: USER_ID }, company: { _id: COMPANY_ID }, role: null, isOwner: true });
  auditLogService.logAuditEvent = async (req, event) => { audits.push(event); return true; };
  flagsService.resolveMeetingFeatures = async () => features;
  privacyPolicyService.resolveRuntimePolicy = async () => ({});
  privacyAccessService.authorizePrivacyAccess = async () => {
    if (privacyDenied) {
      const error = new Error('Accès refusé par la politique de confidentialité.');
      error.status = 403;
      error.code = 'PRIVACY_ACCESS_DENIED';
      throw error;
    }
    return { allowed: true };
  };
  transactionService.executeMeetingAction = async ({ work, event }) => {
    const result = await work(null);
    if (event !== null && event !== undefined) {
      const built = typeof event === 'function' ? event(result) : event;
      if (Array.isArray(built)) outbox.push(...built.filter(Boolean));
      else if (built) outbox.push(built);
    }
    return { result, events: [] };
  };
  planner.planActions = async () => ({ actions: [sampleAction], created: 1, reused: 0, count: 1, requiresApproval: true });
  approval.approveAction = async () => ({ ...sampleAction, status: 'approved', approvedBy: USER_ID });
  execution.executeAction = async () => ({ ...sampleAction, status: 'completed', rollbackAvailable: true, result: { created: true, taskId: 't1' } });
  historyService.listPendingActions = async () => [sampleAction];
  historyService.getActionAnalytics = async () => ({ proposed: 1, accepted: 1, completed: 1, periodDays: 30 });
  rollback.rollbackAction = async () => ({ ...sampleAction, status: 'rolled_back', actionType: 'create_task', reused: false });

  delete require.cache[routePath];
  const router = require(routePath);
  const getHandler = (path, method) => {
    const layer = router.stack.find((entry) => entry.route?.path === path && entry.route.methods?.[method]);
    return layer?.route?.stack?.[layer.route.stack.length - 1]?.handle;
  };
  const request = (extra = {}) => ({
    user: { uid: 'firebase-owner' },
    params: {},
    query: { companyId: COMPANY_ID },
    body: { companyId: COMPANY_ID },
    headers: {},
    get: () => '',
    ...extra,
  });
  const response = () => ({
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  });

  try {
    const approvalCenter = getHandler('/approval-center', 'get');
    const pending = getHandler('/actions/pending', 'get');
    const planHandler = getHandler('/actions/plan', 'post');
    const approveHandler = getHandler('/actions/:actionId/approve', 'post');
    const executeHandler = getHandler('/actions/:actionId/execute', 'post');
    const rollbackHandler = getHandler('/actions/:actionId/rollback', 'post');
    const analyticsHandler = getHandler('/actions/analytics', 'get');
    const emailDraftHandler = getHandler('/communications/email/draft', 'post');
    assert.ok(approvalCenter && pending && planHandler && approveHandler && executeHandler && rollbackHandler && analyticsHandler && emailDraftHandler);

    accessDenied = true;
    const denied = response();
    await pending(request(), denied);
    assert.equal(denied.statusCode, 403);
    accessDenied = false;

    features = { aiActionCenter: { enabled: false }, aiActionAnalytics: { enabled: true }, aiActionExecution: { enabled: true } };
    const disabled = response();
    await approvalCenter(request(), disabled);
    assert.equal(disabled.statusCode, 403);
    assert.equal(disabled.body.code, 'FEATURE_DISABLED');
    features = { aiActionCenter: { enabled: true }, aiActionAnalytics: { enabled: true }, aiActionExecution: { enabled: true } };

    privacyDenied = true;
    const privateDenied = response();
    await pending(request(), privateDenied);
    assert.equal(privateDenied.statusCode, 403);
    assert.equal(privateDenied.body.code, 'PRIVACY_ACCESS_DENIED');
    privacyDenied = false;

    const centerRes = response();
    await approvalCenter(request(), centerRes);
    assert.equal(centerRes.statusCode, undefined);
    assert.equal(centerRes.body.success, true);
    assert.equal(centerRes.body.data.pending.length, 1);
    assert.equal(centerRes.body.data.title, 'GoOn recommande :');
    assert.ok(audits.some((entry) => entry.action === 'ai_action.read'));

    const planRes = response();
    await planHandler(request({ body: { companyId: COMPANY_ID, suggestions: [{ actionType: 'create_task', payload: { title: 'Envoyer le devis' } }] } }), planRes);
    assert.equal(planRes.body.success, true);
    assert.ok(outbox.some((event) => event.eventType === 'ai.action.planned' && event.payload.companyId === COMPANY_ID));
    assert.ok(audits.some((entry) => entry.action === 'ai_action.plan'));

    const approveRes = response();
    await approveHandler(request({ params: { actionId: 'a1' }, body: { companyId: COMPANY_ID } }), approveRes);
    assert.equal(approveRes.body.data.status, 'approved');
    assert.ok(outbox.some((event) => event.eventType === 'ai.action.approved'));
    assert.ok(audits.some((entry) => entry.action === 'ai_action.approve'));

    const executeRes = response();
    await executeHandler(request({ params: { actionId: 'a1' }, body: { companyId: COMPANY_ID } }), executeRes);
    assert.equal(executeRes.body.data.status, 'completed');
    assert.ok(outbox.some((event) => event.eventType === 'ai.action.completed' && event.payload.data.rollbackAvailable === true));
    assert.ok(audits.some((entry) => entry.action === 'ai_action.execute'));

    const rollbackRes = response();
    await rollbackHandler(request({ params: { actionId: 'a1' }, body: { companyId: COMPANY_ID, reason: 'Erreur' } }), rollbackRes);
    assert.equal(rollbackRes.body.data.status, 'rolled_back');
    assert.ok(outbox.some((event) => event.eventType === 'ai.action.rolled_back'));
    assert.ok(audits.some((entry) => entry.action === 'ai_action.rollback'));

    const analyticsRes = response();
    await analyticsHandler(request(), analyticsRes);
    assert.equal(analyticsRes.body.success, true);
    assert.ok(outbox.some((event) => event.eventType === 'ai.analytics.viewed' && event.payload.data.scope === 'actions'));
    assert.ok(audits.some((entry) => entry.action === 'ai_action.analytics'));

    const emailRes = response();
    await emailDraftHandler(request({ body: { companyId: COMPANY_ID, to: 'contact@acme.test', subject: 'Suivi', body: 'Bonjour, merci pour votre temps.' } }), emailRes);
    assert.equal(emailRes.body.success, true);
    assert.equal(emailRes.body.data.requiresValidation, true);
    assert.equal(emailRes.body.data.externalSendPerformed, false);
    assert.ok(outbox.some((event) => event.eventType === 'ai.communication.drafted' && event.payload.data.externalSendPerformed === false));
    assert.ok(audits.some((entry) => entry.action === 'ai_communication.draft'));
  } finally {
    rbacService.resolveCompanyAccess = originals.resolveCompanyAccess;
    auditLogService.logAuditEvent = originals.logAuditEvent;
    flagsService.resolveMeetingFeatures = originals.resolveMeetingFeatures;
    privacyPolicyService.resolveRuntimePolicy = originals.resolveRuntimePolicy;
    privacyAccessService.authorizePrivacyAccess = originals.authorizePrivacyAccess;
    transactionService.executeMeetingAction = originals.executeMeetingAction;
    planner.planActions = originals.planActions;
    approval.approveAction = originals.approveAction;
    execution.executeAction = originals.executeAction;
    historyService.listPendingActions = originals.listPendingActions;
    historyService.getActionAnalytics = originals.getActionAnalytics;
    rollback.rollbackAction = originals.rollbackAction;
    delete require.cache[routePath];
  }
});
