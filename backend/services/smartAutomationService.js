const MeetingSession = require('../models/MeetingSession');
const MeetingIntelligence = require('../models/MeetingIntelligence');
const BusinessTask = require('../models/BusinessTask');
const Notification = require('../models/Notification');
const preMeetingAssistantService = require('./preMeetingAssistantService');
const {
  AUTOMATION_TYPES,
  asArray,
  findOneLean,
  invalidInput,
  isValidObjectId,
  normalizeNow,
  requireObjectId,
  resolveModels,
  safeFindLean,
  safeFindOneLean,
  toPlain,
} = require('./aiExperience/experienceCore');

const DEFAULT_RULES = Object.freeze([
  { type: 'task_creation', label: 'Création de tâches depuis les réunions', description: 'Propose et crée des tâches à partir des actions détectées.', requiresUserValidation: false },
  { type: 'next_meeting_prep', label: 'Préparation des prochaines réunions', description: 'Prépare automatiquement le dossier de la prochaine réunion.', requiresUserValidation: true },
  { type: 'follow_up_reminder', label: 'Relance automatique proposée', description: 'Prépare des relances internes sous forme de brouillons.', requiresUserValidation: true },
  { type: 'smart_reminder', label: 'Rappels intelligents', description: 'Crée des rappels internes sur les échéances importantes.', requiresUserValidation: false },
  { type: 'agenda_organization', label: 'Organisation de l’agenda', description: 'Propose une organisation de l’agenda sans modifier le calendrier externe.', requiresUserValidation: true },
  { type: 'agenda_generation', label: 'Génération d’ordre du jour', description: 'Génère un ordre du jour proposé pour la prochaine réunion.', requiresUserValidation: true },
]);

function normalizeAutomationType(value) {
  const type = String(value || '').trim().toLowerCase();
  if (!AUTOMATION_TYPES.includes(type)) throw invalidInput(`Type d’automatisation invalide. Valeurs acceptées : ${AUTOMATION_TYPES.join(', ')}.`);
  return type;
}

function normalizeSettings(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw invalidInput('Les réglages de l’automatisation sont invalides.');
  return JSON.parse(JSON.stringify(value));
}

function ruleIsActive(rule) {
  if (!rule) return false;
  const enabled = rule.enabled === true;
  const approved = rule.approvalStatus === 'approved';
  const companyConfigured = rule.configuredByCompany === true && rule.source === 'company' && approved;
  return enabled && (approved || companyConfigured);
}

function mapRule(rule, type) {
  const definition = DEFAULT_RULES.find((item) => item.type === type);
  return {
    type,
    label: rule?.label || definition?.label || type,
    description: definition?.description || '',
    enabled: Boolean(rule?.enabled),
    active: ruleIsActive(rule),
    approvalStatus: rule?.approvalStatus || 'pending',
    source: rule?.source || 'default',
    configuredByCompany: Boolean(rule?.configuredByCompany),
    settings: rule?.settings || {},
    approvedAt: rule?.approvedAt || null,
    approvedBy: rule?.approvedBy || null,
    rejectedAt: rule?.rejectedAt || null,
    lastRunAt: rule?.lastRunAt || null,
    runCount: Number(rule?.runCount || 0),
    requiresApproval: !ruleIsActive(rule),
    id: rule?._id ? String(rule._id) : null,
    updatedAt: rule?.updatedAt || null,
  };
}

async function findRule({ companyId, userId = null, type, models = {} }) {
  const M = resolveModels(models);
  const filter = { companyId: String(companyId), type, userId: userId ? String(userId) : null };
  return safeFindOneLean(M.AIAutomationRule, filter);
}

async function listRules({ companyId, userId = null, models = {} } = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const rows = await safeFindLean(M.AIAutomationRule, {
    companyId: normalizedCompanyId,
    $or: [{ userId: userId ? String(userId) : null }, { userId: null, source: 'company' }],
  }, { limit: 60 });
  const byKey = new Map();
  for (const row of rows.map(toPlain)) {
    const key = `${row.userId ? 'user' : 'company'}:${row.type}`;
    byKey.set(key, row);
  }
  return DEFAULT_RULES.map((definition) => {
    const userRule = byKey.get(`user:${definition.type}`);
    const companyRule = byKey.get(`company:${definition.type}`);
    const effective = userRule && ['approved', 'rejected'].includes(userRule.approvalStatus)
      ? userRule
      : (companyRule || userRule || null);
    const mapped = mapRule(effective, definition.type);
    return {
      ...mapped,
      userRule: userRule ? mapRule(userRule, definition.type) : null,
      companyRule: companyRule ? mapRule(companyRule, definition.type) : null,
    };
  });
}

async function upsertRuleRecord({ companyId, userId = null, type, update, session = null, models = {} }) {
  const M = resolveModels(models);
  const Model = M.AIAutomationRule;
  const filter = { companyId: String(companyId), type, userId: userId ? String(userId) : null };
  const options = { upsert: true, new: true, setDefaultsOnInsert: true };
  if (session) options.session = session;
  if (typeof Model.findOneAndUpdate === 'function') {
    return Model.findOneAndUpdate(filter, update, options);
  }
  if (typeof Model.create === 'function') {
    return Model.create({ companyId, userId: userId || null, type, ...(update.$set || {}) });
  }
  return null;
}

async function configureRule({
  companyId,
  userId,
  type: rawType,
  settings = {},
  label = '',
  models = {},
  session = null,
} = {}) {
  const type = normalizeAutomationType(rawType);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedSettings = normalizeSettings(settings);
  const existing = await findRule({ companyId: normalizedCompanyId, userId, type, models });
  if (existing && existing.configuredByCompany === true && existing.source === 'company') {
    // A user cannot silently weaken an explicit company configuration; user approval is still recorded separately.
  }
  const definition = DEFAULT_RULES.find((item) => item.type === type);
  const saved = await upsertRuleRecord({
    companyId: normalizedCompanyId,
    userId,
    type,
    models,
    session,
    update: {
      $set: {
        label: String(label || definition?.label || type).slice(0, 120),
        settings: normalizedSettings,
        enabled: false,
        approvalStatus: 'pending',
        source: 'user',
        configuredByCompany: false,
        approvedAt: null,
        approvedBy: null,
        rejectedAt: null,
      },
      $setOnInsert: { companyId: normalizedCompanyId, userId: userId || null, type },
    },
  });
  return {
    rule: mapRule(saved || existing, type),
    requiresApproval: true,
    active: false,
    message: 'Automatisation enregistrée mais désactivée tant que vous ne l’avez pas approuvée explicitement.',
  };
}

async function approveRule({
  companyId,
  userId,
  type: rawType,
  approved = true,
  models = {},
  session = null,
  now = new Date(),
} = {}) {
  const type = normalizeAutomationType(rawType);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const at = normalizeNow(now);
  const existing = await findRule({ companyId: normalizedCompanyId, userId, type, models });
  const definition = DEFAULT_RULES.find((item) => item.type === type);
  const saved = await upsertRuleRecord({
    companyId: normalizedCompanyId,
    userId,
    type,
    models,
    session,
    update: {
      $set: {
        label: existing?.label || definition?.label || type,
        enabled: approved === true,
        approvalStatus: approved === true ? 'approved' : 'rejected',
        source: 'user',
        configuredByCompany: false,
        approvedAt: approved === true ? at : null,
        approvedBy: approved === true ? userId || null : null,
        rejectedAt: approved === true ? null : at,
        settings: existing?.settings || {},
      },
      $setOnInsert: { companyId: normalizedCompanyId, userId: userId || null, type },
    },
  });
  return {
    rule: mapRule(saved || { ...(existing || {}), enabled: approved === true, approvalStatus: approved === true ? 'approved' : 'rejected' }, type),
    approved: approved === true,
    active: approved === true,
    message: approved === true
      ? 'Automatisation approuvée et activée pour votre compte.'
      : 'Automatisation refusée et désactivée.',
  };
}

async function configureCompanyRule({
  companyId,
  actorId = null,
  type: rawType,
  enabled = false,
  explicitCompanyApproval = false,
  settings = {},
  models = {},
  session = null,
  now = new Date(),
} = {}) {
  const type = normalizeAutomationType(rawType);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  if (explicitCompanyApproval !== true) {
    throw invalidInput('La configuration explicite de l’entreprise (explicitCompanyApproval: true) est requise pour activer une automatisation au niveau entreprise.', 400, 'COMPANY_APPROVAL_REQUIRED');
  }
  const at = normalizeNow(now);
  const definition = DEFAULT_RULES.find((item) => item.type === type);
  const saved = await upsertRuleRecord({
    companyId: normalizedCompanyId,
    userId: null,
    type,
    models,
    session,
    update: {
      $set: {
        label: definition?.label || type,
        settings: normalizeSettings(settings),
        enabled: enabled === true,
        approvalStatus: enabled === true ? 'approved' : 'pending',
        source: 'company',
        configuredByCompany: true,
        approvedAt: enabled === true ? at : null,
        approvedBy: enabled === true ? actorId || null : null,
        rejectedAt: null,
      },
      $setOnInsert: { companyId: normalizedCompanyId, userId: null, type },
    },
  });
  return {
    rule: mapRule(saved, type),
    companyConfigured: enabled === true,
    active: enabled === true,
    message: enabled === true
      ? 'Automatisation activée explicitement pour toute l’entreprise.'
      : 'Automatisation entreprise désactivée.',
  };
}

async function resolveEffectiveRule({ companyId, userId = null, type, models = {} } = {}) {
  const [userRule, companyRule] = await Promise.all([
    userId ? findRule({ companyId, userId, type, models }) : Promise.resolve(null),
    findRule({ companyId, userId: null, type, models }),
  ]);
  const explicitUserChoice = userRule && ['approved', 'rejected'].includes(userRule.approvalStatus) ? userRule : null;
  const effective = explicitUserChoice || (ruleIsActive(companyRule) ? companyRule : (userRule || companyRule || null));
  return {
    effective,
    userRule,
    companyRule,
    active: explicitUserChoice ? ruleIsActive(explicitUserChoice) : ruleIsActive(companyRule) || ruleIsActive(userRule),
    requiresApproval: !(explicitUserChoice ? ruleIsActive(explicitUserChoice) : ruleIsActive(companyRule) || ruleIsActive(userRule)),
  };
}

async function buildPlanForType({ type, companyId, userId, input = {}, models = {}, now = new Date() } = {}) {
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const proposals = [];
  const payload = input && typeof input === 'object' ? input : {};
  if (type === 'task_creation') {
    const rawTasks = Array.isArray(payload.tasks) ? payload.tasks : (Array.isArray(payload.actions) ? payload.actions : []);
    let sourceTasks = rawTasks;
    if (!sourceTasks.length) {
      const latest = await safeFindLean(M.MeetingIntelligence, { companyId: companyId }, { sort: { generatedAt: -1, createdAt: -1 }, limit: 5 });
      sourceTasks = latest.flatMap((intel) => asArray(intel.actions).map((action) => ({
        task: action.task,
        description: `Issue de la réunion analysée. ${action.evidence || ''}`.trim(),
        priority: action.priority,
        dueAt: action.dueAt,
        owner: action.owner,
        meetingId: String(intel.meetingId || ''),
      })));
    }
    for (const item of sourceTasks.slice(0, 20)) {
      const title = String(item.title || item.task || '').trim().slice(0, 120);
      if (!title) continue;
      proposals.push({
        kind: 'task',
        title,
        description: String(item.description || `Créée par l’automatisation tâches à partir d’un engagement. ${item.owner ? `Responsable : ${item.owner}` : ''}`).trim().slice(0, 2000),
        priority: ['low', 'normal', 'high', 'urgent'].includes(item.priority) ? item.priority : 'normal',
        dueAt: item.dueAt || null,
        meetingId: item.meetingId || null,
        status: 'todo',
      });
    }
  } else if (type === 'next_meeting_prep') {
    const sessions = await safeFindLean(M.MeetingSession, {
      companyId: companyId,
      status: { $nin: ['cancelled', 'deleted', 'expired', 'completed'] },
      scheduledAt: { $gte: at },
    }, { sort: { scheduledAt: 1 }, limit: 5 });
    for (const session of sessions) {
      proposals.push({
        kind: 'meeting_preparation',
        meetingId: String(session._id || ''),
        title: `Préparer la réunion « ${session.title || 'Réunion'} »`,
        scheduledAt: session.scheduledAt || null,
        customerId: session.customerId || null,
        status: 'proposed',
        requiresUserValidation: true,
      });
    }
  } else if (type === 'follow_up_reminder' || type === 'smart_reminder') {
    const rawReminders = Array.isArray(payload.reminders) ? payload.reminders : (Array.isArray(payload.followUps) ? payload.followUps : []);
    if (rawReminders.length) {
      for (const item of rawReminders.slice(0, 15)) {
        const message = String(item.message || item.text || item.title || '').trim().slice(0, 400);
        if (!message) continue;
        proposals.push({
          kind: type === 'follow_up_reminder' ? 'follow_up_reminder' : 'smart_reminder',
          title: String(item.title || (type === 'follow_up_reminder' ? 'Relance proposée' : 'Rappel intelligent')).slice(0, 120),
          message,
          suggestedAt: item.suggestedAt || item.dueAt || null,
          channel: 'internal',
          externalSend: false,
          requiresUserValidation: true,
          status: 'proposed',
        });
      }
    } else {
      const intelligence = await safeFindLean(M.MeetingIntelligence, { companyId }, { sort: { generatedAt: -1 }, limit: 5 });
      for (const intel of intelligence) {
        for (const action of asArray(intel.actions).filter((item) => item.status !== 'done' && item.status !== 'cancelled').slice(0, 5)) {
          proposals.push({
            kind: type === 'follow_up_reminder' ? 'follow_up_reminder' : 'smart_reminder',
            title: type === 'follow_up_reminder' ? 'Relance proposée' : 'Rappel intelligent',
            message: `Suivre l’engagement : ${action.task}${action.owner ? ` (${action.owner})` : ''}${action.deadline ? ` — ${action.deadline}` : ''}`.slice(0, 400),
            meetingId: String(intel.meetingId || ''),
            suggestedAt: action.dueAt || null,
            channel: 'internal',
            externalSend: false,
            requiresUserValidation: true,
            status: 'proposed',
          });
        }
      }
      if (!proposals.length) {
        const tasks = await safeFindLean(M.BusinessTask, {
          companyId,
          status: { $in: ['todo', 'in_progress', 'blocked'] },
          priority: { $in: ['urgent', 'high'] },
        }, { sort: { dueAt: 1 }, limit: 8 });
        for (const task of tasks) {
          proposals.push({
            kind: type === 'follow_up_reminder' ? 'follow_up_reminder' : 'smart_reminder',
            title: type === 'follow_up_reminder' ? 'Relance proposée' : 'Rappel intelligent',
            message: `Échéance à suivre : ${task.title}${task.dueAt ? ` — ${new Date(task.dueAt).toISOString().slice(0, 10)}` : ''}`.slice(0, 400),
            taskId: String(task._id || ''),
            suggestedAt: task.dueAt || null,
            channel: 'internal',
            externalSend: false,
            requiresUserValidation: true,
            status: 'proposed',
          });
        }
      }
    }
  } else if (type === 'agenda_organization') {
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (items.length) {
      items.slice(0, 20).forEach((item, index) => {
        proposals.push({
          kind: 'agenda_block',
          title: String(item.title || item.label || `Créneau ${index + 1}`).slice(0, 140),
          startAt: item.startAt || null,
          durationMinutes: Math.min(240, Math.max(15, Number(item.durationMinutes) || 30)),
          requiresUserValidation: true,
          status: 'proposed',
        });
      });
    } else {
      const [sessions, tasks] = await Promise.all([
        safeFindLean(M.MeetingSession, { companyId, scheduledAt: { $gte: at } }, { sort: { scheduledAt: 1 }, limit: 5 }),
        safeFindLean(M.BusinessTask, { companyId, status: { $in: ['todo', 'in_progress', 'blocked'] } }, { sort: { dueAt: 1 }, limit: 8 }),
      ]);
      for (const session of sessions) {
        proposals.push({ kind: 'agenda_block', title: `Réunion : ${session.title || 'Réunion'}`, startAt: session.scheduledAt || null, durationMinutes: 30, requiresUserValidation: true, status: 'proposed' });
      }
      for (const task of tasks) {
        proposals.push({ kind: 'agenda_block', title: `Travail sur : ${task.title}`, startAt: task.dueAt || null, durationMinutes: 45, requiresUserValidation: true, status: 'proposed' });
      }
    }
  } else if (type === 'agenda_generation') {
    const meetingId = payload.meetingId || null;
    const session = meetingId && isValidObjectId(meetingId)
      ? await safeFindOneLean(M.MeetingSession, { _id: String(meetingId), companyId })
      : (await safeFindLean(M.MeetingSession, { companyId, scheduledAt: { $gte: at } }, { sort: { scheduledAt: 1 }, limit: 1 }))[0];
    const intelligence = session
      ? await safeFindOneLean(M.MeetingIntelligence, { companyId, meetingId: session._id })
      : null;
    const agenda = [];
    if (intelligence) {
      for (const decision of asArray(intelligence.decisions).slice(0, 3)) agenda.push(`Retour sur la décision : ${String(decision.decision || '').slice(0, 120)}`);
      for (const risk of asArray(intelligence.risks).slice(0, 2)) agenda.push(`Point de vigilance : ${String(risk.description || '').slice(0, 120)}`);
    }
    agenda.push('Prochaines étapes', 'Responsabilités et échéances');
    proposals.push({
      kind: 'agenda',
      title: session ? `Ordre du jour — ${session.title || 'Réunion'}` : 'Ordre du jour proposé',
      meetingId: session?._id ? String(session._id) : null,
      items: [...new Set(agenda)].slice(0, 12),
      requiresUserValidation: true,
      status: 'proposed',
    });
  }
  return proposals;
}

async function createRunRecord({ M, data, session }) {
  if (typeof M.AIAutomationRun?.create !== 'function') return null;
  if (session) {
    const [created] = await M.AIAutomationRun.create([data], { session });
    return created;
  }
  return M.AIAutomationRun.create(data);
}

async function runAutomation({
  companyId,
  userId,
  type: rawType,
  input = {},
  models = {},
  session: txSession = null,
  now = new Date(),
  idempotencyKey = '',
} = {}) {
  const M = resolveModels(models);
  const type = normalizeAutomationType(rawType);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const at = normalizeNow(now);
  const key = String(idempotencyKey || '').trim().slice(0, 180);
  if (key) {
    const existing = await safeFindOneLean(M.AIAutomationRun, { companyId: normalizedCompanyId, idempotencyKey: key });
    if (existing) {
      return { executed: existing.status === 'applied', applied: existing.status === 'applied', reused: true, requiresApproval: existing.status === 'awaiting_approval', rule: null, proposals: existing.proposals || [], run: existing };
    }
  }
  const resolved = await resolveEffectiveRule({ companyId: normalizedCompanyId, userId, type, models: M });
  const proposals = await buildPlanForType({ type, companyId: normalizedCompanyId, userId, input, models: M, now: at });
  const active = resolved.active === true;
  let status = active ? 'applied' : 'awaiting_approval';
  let appliedCount = 0;
  let output = {
    executed: active,
    reason: active ? '' : 'AUTOMATION_NOT_APPROVED_OR_DISABLED',
    note: active
      ? 'Automatisation exécutée dans le périmètre autorisé.'
      : 'Automatisation inactive : aucune action n’a été appliquée. Approuvez-la explicitement ou configurez-la au niveau entreprise.',
    externalSendPerformed: false,
  };

  if (active) {
    if (type === 'task_creation') {
      for (const proposal of proposals) {
        const existingTask = await safeFindOneLean(M.BusinessTask, {
          companyId: normalizedCompanyId,
          title: proposal.title,
          status: { $nin: ['cancelled'] },
        });
        if (existingTask) {
          proposal.taskId = String(existingTask._id || '');
          proposal.deduplicated = true;
          continue;
        }
        const taskData = {
          companyId: normalizedCompanyId,
          title: proposal.title,
          description: proposal.description || '',
          status: 'todo',
          priority: proposal.priority || 'normal',
          dueAt: proposal.dueAt || null,
          createdBy: userId || null,
          updatedBy: userId || null,
        };
        const created = txSession && typeof M.BusinessTask?.create === 'function'
          ? (await M.BusinessTask.create([taskData], { session: txSession }))[0]
          : await M.BusinessTask.create(taskData);
        proposal.taskId = String(created?._id || '');
        proposal.created = true;
        appliedCount += 1;
      }
      output.tasksCreated = appliedCount;
    } else if (type === 'next_meeting_prep') {
      output.preparations = [];
      for (const proposal of proposals.slice(0, 3)) {
        try {
          const preparation = await preMeetingAssistantService.prepareMeeting({
            companyId: normalizedCompanyId,
            userId,
            meetingId: proposal.meetingId,
            customerId: proposal.customerId,
            models: M,
            now: at,
          });
          output.preparations.push({ meetingId: proposal.meetingId, preparation });
          proposal.prepared = true;
          appliedCount += 1;
        } catch (error) {
          output.preparations.push({ meetingId: proposal.meetingId, error: String(error?.message || error).slice(0, 200) });
        }
      }
      output.note = 'Les dossiers de préparation sont proposés ; aucune invitation ni aucun message externe n’est envoyé.';
    } else if (type === 'follow_up_reminder' || type === 'smart_reminder') {
      output.reminders = [];
      for (const proposal of proposals.slice(0, 10)) {
        const reminderKey = `${normalizedCompanyId}:${userId || 'company'}:${type}:${String(proposal.message || proposal.title).slice(0, 80)}`;
        const existingNotification = await safeFindOneLean(M.Notification, { companyId: normalizedCompanyId, receiverId: userId, idempotencyKey: reminderKey });
        let notification = existingNotification;
        if (!notification && typeof M.Notification?.create === 'function') {
          notification = await M.Notification.create({
            companyId: normalizedCompanyId,
            receiverId: userId,
            senderId: userId,
            senderType: 'system',
            title: proposal.title,
            message: proposal.message,
            type: 'ai_reminder',
            priority: type === 'follow_up_reminder' ? 'normal' : 'high',
            status: 'pending',
            deliveryState: 'pending',
            metadata: { automationType: type, externalSend: false, draft: true },
            idempotencyKey: reminderKey,
          });
          appliedCount += 1;
          proposal.internalReminderCreated = true;
        } else {
          proposal.internalReminderCreated = false;
          proposal.deduplicated = Boolean(existingNotification);
        }
        proposal.notificationId = notification?._id ? String(notification._id) : null;
        output.reminders.push(proposal);
      }
      output.note = 'Rappels internes créés dans GoOn. Aucun email ou SMS externe n’a été envoyé.';
    } else {
      output.agendaProposals = proposals;
      output.note = 'Proposition d’agenda générée ; aucune modification de calendrier externe n’a été effectuée.';
      appliedCount = proposals.length;
      status = 'proposed';
    }
  }

  if (resolved.effective?._id && typeof M.AIAutomationRule?.findOneAndUpdate === 'function') {
    await M.AIAutomationRule.findOneAndUpdate(
      { _id: resolved.effective._id },
      { $set: { lastRunAt: at }, $inc: { runCount: 1 } },
      txSession ? { new: true, session: txSession } : { new: true }
    );
  }

  const runData = {
    companyId: normalizedCompanyId,
    userId: userId || null,
    ruleId: resolved.effective?._id || null,
    type,
    status,
    requiresApproval: !active,
    requiresUserValidation: type !== 'task_creation' && type !== 'smart_reminder' ? true : !active,
    input: payloadSafe(input),
    output,
    proposals: proposals.slice(0, 30),
    appliedCount,
    idempotencyKey: key,
    executedAt: active ? at : null,
  };
  const run = await createRunRecord({ M, data: runData, session: txSession });
  const finalRun = run || { ...runData, _id: null, createdAt: at };
  return {
    executed: active,
    applied: active && appliedCount > 0 || (active && ['next_meeting_prep', 'agenda_organization', 'agenda_generation'].includes(type)),
    requiresApproval: !active,
    reason: active ? '' : 'AUTOMATION_NOT_APPROVED_OR_DISABLED',
    rule: mapRule(resolved.effective, type),
    proposals,
    output,
    run: finalRun,
    reused: false,
    message: active
      ? 'Automatisation exécutée. Les envois externes restent soumis à validation manuelle.'
      : 'Automatisation désactivée : approbation utilisateur ou configuration explicite de l’entreprise requise.',
  };
}

function payloadSafe(input) {
  try {
    const serialized = JSON.stringify(input || {});
    if (serialized.length > 20000) return { truncated: true };
    return JSON.parse(serialized);
  } catch (_) {
    return {};
  }
}

async function runAutomationSweep({ now = new Date(), models = {}, limit = 200 } = {}) {
  const M = resolveModels(models);
  const meetingTransactionService = require('./meetingTransactionService');
  const at = normalizeNow(now);
  const day = at.toISOString().slice(0, 10);
  const rules = await safeFindLean(M.AIAutomationRule, {
    enabled: true,
    approvalStatus: 'approved',
    userId: { $ne: null },
    type: { $in: ['next_meeting_prep', 'follow_up_reminder', 'smart_reminder', 'agenda_generation'] },
  }, { limit: Math.min(Math.max(Number(limit) || 200, 1), 500) });
  const results = [];
  const seen = new Set();
  for (const rawRule of rules) {
    const rule = rawRule && typeof rawRule.toObject === 'function' ? rawRule.toObject() : rawRule;
    if (!rule?.companyId || !rule?.userId || !normalizeTypeSafe(rule.type)) continue;
    const key = `${rule.companyId}:${rule.userId}:${rule.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const idempotencyKey = `${rule.companyId}:${rule.userId}:${rule.type}:${day}`;
    try {
      const executed = await meetingTransactionService.executeMeetingAction({
        action: 'ai.automation.run',
        work: async (txSession) => runAutomation({
          companyId: rule.companyId,
          userId: rule.userId,
          type: rule.type,
          input: {},
          models: M,
          session: txSession,
          now: at,
          idempotencyKey,
        }),
        event: (result) => (result?.reused ? null : {
          eventType: 'ai.automation.executed',
          aggregateType: 'ai_automation_run',
          aggregateId: String(result?.run?._id || `${rule.companyId}:${rule.type}`),
          payload: {
            companyId: String(rule.companyId),
            meetingId: null,
            actorId: String(rule.userId),
            data: { action: 'ai.automation.run', automationType: rule.type, executed: result?.executed === true, scheduled: true, requiresApproval: result?.requiresApproval === true },
          },
        }),
      });
      results.push({ companyId: String(rule.companyId), userId: String(rule.userId), type: rule.type, executed: executed.result?.executed === true, reused: executed.result?.reused === true });
    } catch (error) {
      results.push({ companyId: String(rule.companyId), userId: String(rule.userId), type: rule.type, error: String(error?.code || error?.message || 'FAILED').slice(0, 100) });
    }
  }
  return { checked: rules.length, processed: results.length, results, date: day };
}

function normalizeTypeSafe(type) {
  return AUTOMATION_TYPES.includes(String(type || '').trim().toLowerCase());
}

async function listAutomationRuns({ companyId, userId = null, type = '', limit = 30, models = {} } = {}) {
  const M = resolveModels(models);
  const filter = { companyId: String(companyId) };
  if (userId) filter.userId = String(userId);
  if (type) filter.type = normalizeAutomationType(type);
  return safeFindLean(M.AIAutomationRun, filter, { sort: { createdAt: -1 }, limit: Math.min(Math.max(Number(limit) || 30, 1), 100) });
}

module.exports = {
  DEFAULT_RULES,
  approveRule,
  buildPlanForType,
  configureCompanyRule,
  configureRule,
  listAutomationRuns,
  listRules,
  mapRule,
  normalizeAutomationType,
  resolveEffectiveRule,
  ruleIsActive,
  runAutomation,
  runAutomationSweep,
};
