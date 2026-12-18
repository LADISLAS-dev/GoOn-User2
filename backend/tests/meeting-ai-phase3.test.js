const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const rbacService = require('../services/rbacService');
const auditLogService = require('../services/auditLogService');
const meetingFeatureFlagService = require('../services/meetingFeatureFlagService');
const eventBusService = require('../services/eventBusService');
const privacyProfiles = require('../services/privacy/privacyProfiles');
const aiProviderService = require('../services/aiProviderService');
const aiHomeService = require('../services/aiHomeService');
const dailyBriefService = require('../services/dailyBriefService');
const businessBrainService = require('../services/businessBrainService');
const conversationalSearchService = require('../services/conversationalSearchService');
const preMeetingAssistantService = require('../services/preMeetingAssistantService');
const postMeetingAssistantService = require('../services/postMeetingAssistantService');
const realTimeCoachService = require('../services/realTimeCoachService');
const enterpriseMemoryService = require('../services/enterpriseMemoryService');
const smartAutomationService = require('../services/smartAutomationService');
const executiveAnalyticsService = require('../services/executiveAnalyticsService');
const enterpriseSearchService = require('../services/enterpriseSearchService');
const privacyService = require('../services/privacy/privacyPolicyService');
const privacyAccessService = require('../services/privacy/privacyAccessService');
const MeetingSession = require('../models/MeetingSession');
const DailyBrief = require('../models/DailyBrief');
const AIAutomationRule = require('../models/AIAutomationRule');
const AIAutomationRun = require('../models/AIAutomationRun');
const AIExperiencePreference = require('../models/AIExperiencePreference');
const MeetingMemory = require('../models/MeetingMemory');
const { createAIExperienceWorker } = require('../workers/aiExperienceWorker');

const COMPANY_ID = new mongoose.Types.ObjectId();
const USER_ID = new mongoose.Types.ObjectId();
const OTHER_USER_ID = new mongoose.Types.ObjectId();
const CUSTOMER_ID = new mongoose.Types.ObjectId();
const SESSION_ID = new mongoose.Types.ObjectId();
const MEMORY_ID = new mongoose.Types.ObjectId();
const ENV_KEY = { MEETING_ENCRYPTION_KEY: 'a'.repeat(64) };

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.sort = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

function fakeModel({ find = [], findOne = null, create = null, findOneAndUpdate = null, countDocuments = 0 } = {}) {
  const model = {
    find(filter) {
      return query(typeof find === 'function' ? find(filter) : find);
    },
    findOne(filter) {
      return query(typeof findOne === 'function' ? findOne(filter) : findOne);
    },
    countDocuments: async () => (typeof countDocuments === 'function' ? countDocuments() : countDocuments),
  };
  if (create) model.create = create;
  if (findOneAndUpdate) model.findOneAndUpdate = findOneAndUpdate;
  return model;
}

function defaultCreate(prefix = 'doc') {
  return async (data) => {
    const make = (item) => ({ _id: new mongoose.Types.ObjectId(), ...item, createdAt: new Date(), updatedAt: new Date() });
    return Array.isArray(data) ? data.map(make) : make(data);
  };
}

function ownerAccess(overrides = {}) {
  return {
    user: { _id: USER_ID, name: 'Owner' },
    company: { _id: COMPANY_ID },
    role: null,
    isOwner: true,
    ...overrides,
  };
}

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

function loadRouter() {
  const routePath = require.resolve('../routes/aiExperienceRoutes');
  delete require.cache[routePath];
  return require(routePath);
}

function getHandler(router, path, method) {
  const layer = router.stack.find((entry) => entry.route?.path === path && entry.route.methods?.[method]);
  return layer?.route?.stack?.[layer.route.stack.length - 1]?.handle;
}

function baseSnapshot() {
  return {
    sessions: [{
      _id: SESSION_ID,
      title: 'Réunion ACME',
      status: 'scheduled',
      scheduledAt: new Date('2026-12-17T09:00:00.000Z'),
      customerId: CUSTOMER_ID,
      ownerId: USER_ID,
      durationSec: 3600,
      goals: '',
    }],
    intelligence: [{
      _id: new mongoose.Types.ObjectId(),
      meetingId: SESSION_ID,
      customerId: CUSTOMER_ID,
      status: 'ready',
      generatedAt: new Date('2026-12-16T10:00:00.000Z'),
      summaries: { executive: 'Point sur le devis et le planning.', quick: 'Devis à envoyer.' },
      understanding: { mainTopic: 'Devis ACME', meetingType: 'commercial', outcome: 'Devis demandé' },
      actions: [{ actionId: 'a1', task: 'Envoyer le devis ACME', owner: 'Marie', deadline: '2026-12-20', dueAt: new Date('2026-12-20T09:00:00.000Z'), priority: 'high', status: 'todo', evidence: 'Marie doit envoyer le devis' }],
      decisions: [{ decisionId: 'd1', decision: 'Lancer la phase 2 en novembre', date: new Date('2026-11-12T10:00:00.000Z'), participants: ['Marie'], confidence: 0.8 }],
      risks: [{ riskId: 'r1', category: 'retard', description: 'Le projet est bloqué par le fournisseur', severity: 'high', impact: 'Retard de livraison', confidence: 0.8 }],
      opportunities: [{ opportunityId: 'o1', type: 'upsell', description: 'Extension du contrat ACME', potentialValue: '15000 €', confidence: 0.75 }],
      insights: { meetingScore: 82 },
      confidence: 0.84,
    }],
    tasks: [
      { _id: new mongoose.Types.ObjectId(), title: 'Relancer devis ACME', description: 'Action urgente', status: 'todo', priority: 'urgent', dueAt: new Date('2026-12-16T09:00:00.000Z'), createdBy: USER_ID, updatedAt: new Date() },
      { _id: new mongoose.Types.ObjectId(), title: 'Tâche terminée', description: '', status: 'done', priority: 'normal', completedAt: new Date(), updatedAt: new Date() },
      { _id: new mongoose.Types.ObjectId(), title: 'Projet bloqué', description: 'En attente fournisseur', status: 'blocked', priority: 'high', updatedAt: new Date() },
    ],
    customers: [{
      _id: CUSTOMER_ID,
      name: 'ACME',
      email: 'contact@acme.test',
      phone: '0102030405',
      status: 'active',
      tags: ['vip'],
      notes: 'Client historique intéressé par le module Premium.',
      isFavorite: true,
      createdBy: USER_ID,
      updatedAt: new Date('2026-11-01T10:00:00.000Z'),
    }, {
      _id: new mongoose.Types.ObjectId(),
      name: 'Client Silencieux',
      email: 'silence@example.test',
      status: 'active',
      tags: [],
      notes: '',
      createdBy: USER_ID,
      updatedAt: new Date('2026-11-01T10:00:00.000Z'),
    }],
    documents: [{
      _id: new mongoose.Types.ObjectId(),
      title: 'Spécifications ACME',
      category: 'procedure',
      content: 'Document utile pour la réunion ACME avec devis.',
      createdBy: USER_ID,
      updatedAt: new Date('2026-12-15T10:00:00.000Z'),
    }],
    memories: [{
      _id: MEMORY_ID,
      companyId: COMPANY_ID,
      customerId: CUSTOMER_ID,
      meetingId: SESSION_ID,
      kind: 'decision',
      title: 'Décision module Premium',
      content: 'Décision de lancer le module Premium en novembre 2026.',
      memoryLevel: 'company',
      status: 'active',
      importance: 0.9,
      tags: ['decision'],
      validFrom: new Date('2026-11-12T10:00:00.000Z'),
      createdAt: new Date('2026-11-12T10:00:00.000Z'),
      embedding: [1, 0],
      encrypted: false,
    }, {
      _id: new mongoose.Types.ObjectId(),
      companyId: COMPANY_ID,
      customerId: CUSTOMER_ID,
      kind: 'relation',
      title: 'Préférence client',
      content: 'ACME souhaite un devis détaillé avant fin novembre.',
      memoryLevel: 'company',
      status: 'active',
      importance: 0.7,
      tags: ['client'],
      createdAt: new Date('2026-11-10T10:00:00.000Z'),
      encrypted: false,
    }],
    crm: [{
      _id: new mongoose.Types.ObjectId(),
      customerId: CUSTOMER_ID,
      type: 'risk',
      title: 'Risque retard ACME',
      content: 'Le projet ACME est bloqué par le fournisseur.',
      status: 'applied',
      createdBy: USER_ID,
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
    }],
    notifications: [],
  };
}

function snapshotModels(snapshot = baseSnapshot()) {
  return {
    MeetingSession: fakeModel({ find: snapshot.sessions }),
    MeetingIntelligence: fakeModel({ find: snapshot.intelligence }),
    MeetingMemory: fakeModel({ find: snapshot.memories }),
    BusinessTask: fakeModel({ find: snapshot.tasks }),
    Customer: fakeModel({ find: snapshot.customers }),
    BusinessDocument: fakeModel({ find: snapshot.documents }),
    Appointment: fakeModel({ find: [] }),
    Notification: fakeModel({ find: snapshot.notifications }),
    MeetingCRMInteraction: fakeModel({ find: snapshot.crm }),
    AIExperiencePreference: fakeModel({ findOne: null, findOneAndUpdate: async () => null }),
  };
}

// ---------------------------------------------------------------------------
// Registries, security metadata, models
// ---------------------------------------------------------------------------

test('Phase 3 registers RBAC permissions, feature flags, events, audit actions and models', () => {
  const permissionKeys = rbacService.PERMISSIONS.map((item) => item.key);
  for (const key of ['ai:home:read', 'ai:home:configure', 'ai:brief:read', 'ai:brief:generate', 'ai:brain:query', 'ai:search:query', 'ai:search:global', 'ai:premeeting:read', 'ai:postmeeting:generate', 'ai:postmeeting:validate', 'ai:coach:use', 'ai:memory:read', 'ai:memory:manage', 'ai:automations:manage', 'ai:analytics:read']) {
    assert.ok(permissionKeys.includes(key), `permission ${key}`);
  }
  const manager = rbacService.DEFAULT_ROLES.find((role) => role.key === 'manager');
  assert.ok(manager.permissions.includes('ai:brain:query'));
  assert.ok(manager.permissions.includes('ai:automations:manage'));
  assert.equal(manager.permissions.includes('meetings:privacy:manage'), true);
  assert.ok(rbacService.DEFAULT_ROLE_VERSION >= 21);

  const features = meetingFeatureFlagService.mergeMeetingFeatureFlags([]);
  for (const key of ['aiHome', 'dailyBrief', 'businessBrain', 'naturalLanguageSearch', 'preMeetingAssistant', 'postMeetingAssistant', 'realtimeCoach', 'enterpriseMemory', 'smartAutomation', 'executiveAnalytics', 'enterpriseSearch']) {
    assert.ok(features[key], `feature ${key}`);
  }
  assert.equal(features.realtimeCoach.enabled, false);
  assert.equal(features.smartAutomation.enabled, false);
  assert.equal(features.aiHome.enabled, true);

  const eventTypes = eventBusService.listMeetingEventTypes();
  for (const type of ['ai.brief.generated', 'ai.brain.queried', 'ai.search.executed', 'ai.meeting.prepared', 'ai.followup.generated', 'ai.followup.validated', 'ai.coach.suggestion', 'ai.memory.created', 'ai.automation.approved', 'ai.automation.executed', 'ai.analytics.viewed']) {
    assert.ok(eventTypes.includes(type), `event ${type}`);
  }

  const record = auditLogService.buildAuditLogRecord({ ip: '127.0.0.1', get: () => 'test-agent' }, {
    companyId: COMPANY_ID,
    actorId: USER_ID,
    action: 'ai_automation.approve',
    entityType: 'ai_automation',
    entityId: String(COMPANY_ID),
    changedFields: ['approvalStatus', 'enabled', 'memoryLevel', 'dateKey', 'query'],
  });
  assert.equal(record.action, 'ai_automation.approve');
  assert.ok(record.changedFields.includes('approvalLevel') === false);
  assert.ok(record.changedFields.includes('approvalStatus'));

  assert.ok(DailyBrief.schema.path('dateKey'));
  assert.ok(AIAutomationRule.schema.path('approvalStatus'));
  assert.ok(AIAutomationRun.schema.path('requiresUserValidation'));
  assert.ok(AIExperiencePreference.schema.path('widgets'));
  assert.ok(MeetingMemory.schema.path('memoryLevel'));
  assert.ok(MeetingMemory.schema.path('ownerId'));
  assert.ok(MeetingMemory.schema.path('sensitive'));
});

// ---------------------------------------------------------------------------
// Phase A — AI Home Dashboard & widgets
// ---------------------------------------------------------------------------

test('AI Home dashboard aggregates the day, promises, risks, opportunities, documents and productivity score', async () => {
  const models = snapshotModels();
  const dashboard = await aiHomeService.buildHomeDashboard({
    companyId: COMPANY_ID,
    userId: USER_ID,
    now: new Date('2026-12-17T08:00:00.000Z'),
    timezoneOffsetMinutes: 0,
    models,
  });
  assert.equal(dashboard.date, '2026-12-17');
  assert.equal(dashboard.daySummary.counts.meetingsToday, 1);
  assert.equal(dashboard.nextMeetings.length, 1);
  assert.equal(dashboard.nextMeetings[0].title, 'Réunion ACME');
  assert.equal(dashboard.urgentTasks.length >= 1, true);
  assert.equal(dashboard.promises[0].task, 'Envoyer le devis ACME');
  assert.equal(dashboard.promises[0].owner, 'Marie');
  assert.equal(dashboard.pendingDecisions[0].decision.includes('phase 2'), true);
  assert.equal(dashboard.priorityCustomers[0].name, 'ACME');
  assert.equal(dashboard.opportunities[0].type, 'upsell');
  assert.equal(dashboard.risks[0].severity, 'high');
  assert.equal(dashboard.recentDocuments[0].title, 'Spécifications ACME');
  assert.equal(typeof dashboard.productivityScore.score, 'number');
  assert.ok(dashboard.productivityScore.score >= 0 && dashboard.productivityScore.score <= 100);
  assert.ok(dashboard.productivityScore.explanation);
  assert.ok(dashboard.productivityScore.limits.length >= 2);
  assert.equal(dashboard.widgets.length, aiHomeService.WIDGET_KEYS.length);
  assert.ok(dashboard.widgets.some((widget) => widget.key === 'productivityScore' && widget.data));
  assert.equal(dashboard.dataCompleteness.complete, false);
  assert.ok(dashboard.dataCompleteness.note.includes('partiel'));
});

test('AI Home widget preferences validate keys and persist custom order and visibility', async () => {
  let saved = null;
  const Preference = fakeModel({
    findOne: () => saved,
    findOneAndUpdate: async (filter, update) => {
      saved = { ...filter, ...(update.$set || {}), version: 2 };
      return saved;
    },
  });
  const savedResult = await aiHomeService.saveWidgetPreferences({
    companyId: COMPANY_ID,
    userId: USER_ID,
    widgets: [
      { key: 'risks', enabled: true, order: 0, size: 'large' },
      { key: 'urgentTasks', enabled: true, order: 1 },
      { key: 'daySummary', enabled: false, order: 2 },
    ],
    models: { AIExperiencePreference: Preference },
  });
  assert.equal(savedResult.widgets[0].key, 'risks');
  assert.equal(savedResult.widgets[0].size, 'large');
  assert.equal(savedResult.widgets.find((widget) => widget.key === 'daySummary').enabled, false);
  assert.equal(savedResult.widgets.length, aiHomeService.WIDGET_KEYS.length);
  assert.ok(saved.widgets.length >= 3);
  assert.throws(() => aiHomeService.normalizeWidgetPreferences({ widgets: [{ key: 'unknownWidget' }] }), { code: 'INVALID_AI_EXPERIENCE_INPUT' });
  const prefs = await aiHomeService.getWidgetPreferences({ companyId: COMPANY_ID, userId: USER_ID, models: { AIExperiencePreference: Preference } });
  assert.equal(prefs.source, 'user');
  assert.equal(prefs.widgets[0].key, 'risks');
});

// ---------------------------------------------------------------------------
// Phase B — Daily Brief
// ---------------------------------------------------------------------------

test('daily brief builds useful sections and stays available in history with idempotent generation', async () => {
  const snapshot = baseSnapshot();
  const models = snapshotModels(snapshot);
  let stored = null;
  let creates = 0;
  models.DailyBrief = fakeModel({
    findOne: () => stored,
    create: async (data) => {
      creates += 1;
      stored = { _id: new mongoose.Types.ObjectId(), ...data, createdAt: new Date(), updatedAt: new Date() };
      return stored;
    },
    find: () => (stored ? [stored] : []),
  });
  const first = await dailyBriefService.generateDailyBrief({
    companyId: COMPANY_ID,
    userId: USER_ID,
    now: new Date('2026-12-17T08:00:00.000Z'),
    timezoneOffsetMinutes: 0,
    models,
    trigger: 'manual',
  });
  assert.equal(first.reused, false);
  assert.equal(creates, 1);
  const brief = first.brief;
  assert.equal(brief.dateKey, '2026-12-17');
  assert.ok(brief.summary.includes('Briefing du 2026-12-17'));
  assert.equal(brief.sections.meetings.length, 1);
  assert.equal(brief.sections.followUps[0].title, 'Envoyer le devis ACME');
  assert.ok(brief.sections.clientsToContact.length >= 1);
  assert.ok(brief.sections.criticalTasks.length >= 1);
  assert.ok(brief.sections.opportunities.length >= 1);
  assert.ok(brief.sections.risks.length >= 1);
  assert.ok(brief.sections.usefulDocuments.length >= 1);
  assert.ok(brief.sections.recommendations.length >= 1);
  assert.equal(brief.sections.recommendations[0].requiresValidation, true);
  assert.equal(typeof brief.productivityScore, 'number');

  const second = await dailyBriefService.generateDailyBrief({
    companyId: COMPANY_ID,
    userId: USER_ID,
    now: new Date('2026-12-17T09:00:00.000Z'),
    models,
  });
  assert.equal(second.reused, true);
  assert.equal(creates, 1);

  const history = await dailyBriefService.listDailyBriefs({ companyId: COMPANY_ID, userId: USER_ID, models });
  assert.equal(history.length, 1);
  assert.equal(history[0].dateKey, '2026-12-17');

  const today = await dailyBriefService.getDailyBriefForDate({
    companyId: COMPANY_ID,
    userId: USER_ID,
    date: new Date('2026-12-17T09:00:00.000Z'),
    models,
  });
  assert.equal(today.reused, true);
});

test('daily brief worker runs the morning sweep and automation sweep on its tick', async () => {
  let briefNow = null;
  let automationNow = null;
  const worker = createAIExperienceWorker({
    intervalMs: 60000,
    persistHealth: false,
    runMorningBriefSweep: async ({ now }) => { briefNow = now; return { generatedCount: 2 }; },
    runAutomationSweep: async ({ now }) => { automationNow = now; return { processed: 1 }; },
    logger: { warn() {} },
  });
  assert.equal(worker.name, 'aiExperience');
  const result = await worker.runOnce();
  assert.ok(briefNow);
  assert.ok(automationNow);
  assert.equal(result.briefs.generatedCount, 2);
  assert.equal(result.automations.processed, 1);
  const health = worker.getHealth();
  assert.equal(health.runs >= 1 || health.totalRuns >= 1, true);
});

// ---------------------------------------------------------------------------
// Phase C — Business Brain
// ---------------------------------------------------------------------------

test('Business Brain answers client knowledge, meeting summaries, quote ownership, period decisions and blocked projects', async () => {
  const models = snapshotModels();
  const now = new Date('2026-12-17T08:00:00.000Z');

  const client = await businessBrainService.answerBusinessQuestion({
    companyId: COMPANY_ID,
    userId: USER_ID,
    question: 'Que savons-nous sur ACME ?',
    models,
    now,
  });
  assert.equal(client.intent, 'client_knowledge');
  assert.match(client.answer, /ACME/);
  assert.ok(client.sources.some((source) => source.type === 'customer' || source.type === 'memory'));
  assert.ok(client.completeness.note);

  const summary = await businessBrainService.answerBusinessQuestion({
    companyId: COMPANY_ID,
    userId: USER_ID,
    question: 'Résume toutes les réunions avec cette entreprise.',
    customerId: CUSTOMER_ID,
    models,
    now,
  });
  assert.equal(summary.intent, 'summarize_meetings');
  assert.match(summary.answer, /Réunion ACME/);
  assert.ok(summary.sources.some((source) => source.type === 'meeting'));

  const quote = await businessBrainService.answerBusinessQuestion({
    companyId: COMPANY_ID,
    userId: USER_ID,
    question: 'Qui devait envoyer le devis ?',
    models,
    now,
  });
  assert.equal(quote.intent, 'who_quote');
  assert.match(quote.answer, /Marie/);
  assert.ok(quote.sources.some((source) => source.type === 'action'));

  const decisions = await businessBrainService.answerBusinessQuestion({
    companyId: COMPANY_ID,
    userId: USER_ID,
    question: 'Quelles décisions ont été prises en novembre ?',
    models,
    now,
  });
  assert.equal(decisions.intent, 'decisions_by_period');
  assert.match(decisions.answer, /novembre/);
  assert.match(decisions.answer, /module Premium|phase 2/i);

  const blocked = await businessBrainService.answerBusinessQuestion({
    companyId: COMPANY_ID,
    userId: USER_ID,
    question: 'Quels projets sont bloqués ?',
    models,
    now,
  });
  assert.equal(blocked.intent, 'blocked_projects');
  assert.match(blocked.answer, /bloqu|retard/i);
  assert.ok(blocked.sources.some((source) => source.type === 'task' || source.type === 'meeting'));

  const empty = await businessBrainService.answerBusinessQuestion({
    companyId: COMPANY_ID,
    userId: USER_ID,
    question: 'Qui devait envoyer le devis pour un client inconnu sans données ?',
    models: {
      ...models,
      MeetingIntelligence: fakeModel({ find: [] }),
      MeetingMemory: fakeModel({ find: [] }),
      BusinessTask: fakeModel({ find: [] }),
      Customer: fakeModel({ find: [] }),
    },
    now,
  });
  assert.equal(empty.completeness.complete, false);
  assert.ok(empty.completeness.note.includes('Aucune donnée') || empty.completeness.note.includes('incomplètes'));
});

test('Business Brain uses semantic search when embeddings exist and falls back to keyword search otherwise', async (context) => {
  const memories = baseSnapshot().memories;
  const memoryModel = fakeModel({ find: memories });
  let embeddingsFail = false;
  context.mock.method(aiProviderService, 'requestEmbeddings', async () => {
    if (embeddingsFail) throw Object.assign(new Error('offline'), { code: 'AI_UNAVAILABLE' });
    return [[1, 0]];
  });
  const semantic = await enterpriseMemoryService.searchMemories({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: 'module Premium',
    models: { MeetingMemory: memoryModel },
    policy: privacyProfiles.normalizePolicy({ profileKey: 'standard' }),
  });
  assert.equal(semantic.searchMode, 'semantic');
  assert.equal(semantic.results[0].title, 'Décision module Premium');
  assert.ok(semantic.results[0].semanticScore > 0);

  embeddingsFail = true;
  const fallback = await enterpriseMemoryService.searchMemories({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: 'devis détaillé',
    models: { MeetingMemory: memoryModel },
    policy: privacyProfiles.normalizePolicy({ profileKey: 'standard' }),
  });
  assert.equal(fallback.searchMode, 'keyword');
  assert.equal(fallback.fallbackReason, 'AI_UNAVAILABLE');
  assert.ok(fallback.results.some((entry) => entry.title === 'Préférence client'));

  const noEmbeddings = await enterpriseMemoryService.searchMemories({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: 'devis',
    models: { MeetingMemory: fakeModel({ find: [{ ...memories[1], embedding: undefined }] }) },
  });
  assert.equal(noEmbeddings.searchMode, 'keyword');
  assert.equal(noEmbeddings.fallbackReason, 'no_embeddings');
});

// ---------------------------------------------------------------------------
// Phase D — Natural language search
// ---------------------------------------------------------------------------

test('Natural language search handles meetings by weekday, promises, urgent items and incomplete client replies', async () => {
  const models = snapshotModels();
  const now = new Date('2026-12-17T08:00:00.000Z');
  const sessionModel = fakeModel({
    find: [{
      _id: SESSION_ID,
      title: 'Réunion lundi',
      status: 'scheduled',
      scheduledAt: new Date('2026-12-14T10:00:00.000Z'),
      customerId: CUSTOMER_ID,
    }],
  });
  const searchModels = { ...models, MeetingSession: sessionModel };

  const monday = await conversationalSearchService.executeNaturalLanguageSearch({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: 'Montre-moi les réunions de lundi.',
    models: searchModels,
    now,
    timezoneOffsetMinutes: 0,
  });
  assert.equal(monday.intent, 'meetings_by_date');
  assert.equal(monday.results.length, 1);
  assert.equal(monday.results[0].title, 'Réunion lundi');
  assert.equal(monday.filters.date, '2026-12-14');

  const promise = await conversationalSearchService.executeNaturalLanguageSearch({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: 'Qui a promis de rappeler ce client ?',
    models: {
      ...models,
      MeetingIntelligence: fakeModel({ find: [{ ...baseSnapshot().intelligence[0], actions: [{ actionId: 'a2', task: 'Rappeler le client ACME', owner: 'Marie', status: 'todo', evidence: 'Je dois rappeler le client' }] }] }),
    },
    now,
  });
  assert.equal(promise.intent, 'promise_callback');
  assert.match(promise.answer, /Marie/);
  assert.equal(promise.results[0].type, 'action');

  const urgent = await conversationalSearchService.executeNaturalLanguageSearch({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: 'Quels sont mes dossiers urgents ?',
    models,
    now,
  });
  assert.equal(urgent.intent, 'urgent_items');
  assert.ok(urgent.results.some((item) => item.type === 'task' && item.title === 'Relancer devis ACME'));

  const silent = await conversationalSearchService.executeNaturalLanguageSearch({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: 'Quels clients n’ont pas répondu depuis deux semaines ?',
    models,
    now,
  });
  assert.equal(silent.intent, 'clients_no_response');
  assert.ok(silent.results.some((item) => item.title === 'Client Silencieux'));
  assert.equal(silent.completeness.complete, false);
  assert.ok(silent.completeness.missing.includes('suivi_reponses_externes'));
  assert.match(silent.completeness.note, /ne suit pas les réponses email/i);
});

// ---------------------------------------------------------------------------
// Phase E & F — Pre/post meeting assistants
// ---------------------------------------------------------------------------

test('Pre-meeting assistant prepares client summary, history, decisions, tasks, risks, documents and notes', async () => {
  const snapshot = baseSnapshot();
  const models = {
    MeetingSession: fakeModel({
      findOne: snapshot.sessions[0],
      find: snapshot.sessions,
    }),
    MeetingIntelligence: fakeModel({ find: snapshot.intelligence }),
    Customer: fakeModel({ findOne: snapshot.customers[0] }),
    BusinessTask: fakeModel({ find: snapshot.tasks }),
    BusinessDocument: fakeModel({ find: snapshot.documents }),
    MeetingMemory: fakeModel({ find: snapshot.memories }),
  };
  const result = await preMeetingAssistantService.prepareMeeting({
    companyId: COMPANY_ID,
    userId: USER_ID,
    meetingId: SESSION_ID,
    models,
    now: new Date('2026-12-17T08:00:00.000Z'),
  });
  assert.equal(result.meeting.id, String(SESSION_ID));
  assert.equal(result.customer.name, 'ACME');
  assert.notEqual(result.customerSummary, '');
  assert.ok(result.history.length >= 1);
  assert.ok(result.lastDecisions.length >= 1);
  assert.ok(result.openTasks.some((task) => task.title === 'Envoyer le devis ACME'));
  assert.ok(result.opportunities.length >= 1);
  assert.ok(result.risks.length >= 1);
  assert.ok(result.documents.length >= 1);
  assert.ok(result.previousNotes.length >= 1);
  assert.ok(result.recommendedAgenda.length >= 2);
  assert.ok(result.questionsToAsk.length >= 1);
  assert.ok(result.privacyNotice.includes('chiffrées'));
});

test('Post-meeting assistant generates drafts, reminders, checklist and CRM proposal; validation is mandatory and never sends externally', async () => {
  const snapshot = baseSnapshot();
  const intelligence = snapshot.intelligence[0];
  let storedIntel = { _id: new mongoose.Types.ObjectId(), companyId: COMPANY_ID, ...intelligence, followUps: {} };
  const models = {
    MeetingSession: fakeModel({ findOne: { _id: SESSION_ID, companyId: COMPANY_ID, title: 'Réunion ACME', customerId: CUSTOMER_ID, status: 'completed', language: 'fr' } }),
    MeetingIntelligence: fakeModel({
      findOne: () => storedIntel,
      findOneAndUpdate: async (_filter, update) => {
        storedIntel = { ...storedIntel, ...(update.$set || {}) };
        return storedIntel;
      },
    }),
    Customer: fakeModel({ findOne: snapshot.customers[0] }),
  };
  const result = await postMeetingAssistantService.generatePostMeetingAssistant({
    companyId: COMPANY_ID,
    userId: USER_ID,
    meetingId: SESSION_ID,
    models,
    now: new Date('2026-12-17T08:00:00.000Z'),
  });
  assert.equal(result.summary.intelligenceReady, true);
  assert.ok(result.actions.length >= 1);
  assert.ok(result.decisions.length >= 1);
  assert.equal(result.drafts.email.draft, true);
  assert.equal(result.drafts.email.requiresValidation, true);
  assert.equal(result.drafts.email.externalSend, false);
  assert.equal(result.drafts.sms.requiresValidation, true);
  assert.equal(result.validation.required, true);
  assert.equal(result.validation.externalSendAllowed, false);
  assert.equal(result.validation.autoSend, false);
  assert.ok(result.reminders.length >= 1);
  assert.ok(result.checklist.length >= 1);
  assert.equal(result.crmProposal.requiresValidation, true);
  assert.equal(result.crmProposal.autoApplied, false);

  await assert.rejects(
    () => postMeetingAssistantService.validateFollowUpDraft({
      companyId: COMPANY_ID,
      userId: USER_ID,
      meetingId: SESSION_ID,
      channel: 'email',
      models,
    }),
    { code: 'VALIDATION_REQUIRED', status: 400 }
  );
  const validated = await postMeetingAssistantService.validateFollowUpDraft({
    companyId: COMPANY_ID,
    userId: USER_ID,
    meetingId: SESSION_ID,
    channel: 'email',
    approved: true,
    models,
    now: new Date('2026-12-17T09:00:00.000Z'),
  });
  assert.equal(validated.validation.approved, true);
  assert.equal(validated.validation.externalSendPerformed, false);
  assert.equal(validated.externalSendPerformed, false);
  assert.equal(validated.requiresValidation, false);
  assert.match(validated.message, /Aucun email ou SMS n’a été envoyé automatiquement/);

  const rejected = await postMeetingAssistantService.validateFollowUpDraft({
    companyId: COMPANY_ID,
    userId: USER_ID,
    meetingId: SESSION_ID,
    channel: 'sms',
    approved: false,
    models,
  });
  assert.equal(rejected.validation.approved, false);
  assert.equal(rejected.externalSendPerformed, false);
  assert.equal(rejected.validation.status, 'rejected');
});

// ---------------------------------------------------------------------------
// Phase G — Real-time AI coach
// ---------------------------------------------------------------------------

test('Real-time coach requires consent and labels every suggestion as an AI recommendation', async () => {
  const snapshot = baseSnapshot();
  const models = {
    MeetingSession: fakeModel({ findOne: { _id: SESSION_ID, companyId: COMPANY_ID, title: 'Réunion ACME', customerId: CUSTOMER_ID } }),
    MeetingIntelligence: fakeModel({ findOne: snapshot.intelligence[0] }),
    Customer: fakeModel({ findOne: snapshot.customers[0] }),
    BusinessTask: fakeModel({ find: snapshot.tasks }),
    MeetingMemory: fakeModel({ find: snapshot.memories }),
  };
  await assert.rejects(
    () => realTimeCoachService.generateRealtimeSuggestions({
      companyId: COMPANY_ID,
      userId: USER_ID,
      meetingId: SESSION_ID,
      consentGranted: false,
      models,
    }),
    { code: 'PRIVACY_CONSENT_REQUIRED', status: 403 }
  );
  const result = await realTimeCoachService.generateRealtimeSuggestions({
    companyId: COMPANY_ID,
    userId: USER_ID,
    meetingId: SESSION_ID,
    consentGranted: true,
    transcriptExcerpt: 'Nous avons discuté du budget et des délais.',
    models,
    now: new Date('2026-12-17T10:00:00.000Z'),
  });
  assert.equal(result.consentVerified, true);
  assert.equal(result.aiRecommendation, true);
  assert.ok(result.disclaimer.includes('Recommandations générées par l’IA'));
  assert.ok(result.suggestions.length >= 6);
  for (const suggestion of result.suggestions) {
    assert.equal(suggestion.isAiRecommendation, true);
    assert.equal(suggestion.label, 'Recommandation IA');
    assert.equal(suggestion.certainty, 'suggestion');
  }
  assert.ok(result.sections.clientInfo.length >= 1);
  assert.ok(result.sections.reminders.length >= 1);
  assert.ok(result.sections.objections.length >= 1);
  assert.ok(result.sections.recommendations.length >= 1);
  assert.ok(result.sections.missedPoints.length >= 1);
  assert.ok(result.sections.questions.length >= 1);
});

// ---------------------------------------------------------------------------
// Phase H — Enterprise Memory
// ---------------------------------------------------------------------------

test('Enterprise memory enforces personal/team/company/client levels and encrypts sensitive memories', async () => {
  const created = [];
  const Memory = fakeModel({
    find: (filter) => {
      // Simple in-memory filter supporting the access filter for personal/team tests.
      return allMemories.filter((entry) => matchesAccessFilter(entry, filter));
    },
    findOne: (filter) => allMemories.find((entry) => String(entry._id) === String(filter._id)) || allMemories.find((entry) => entry.contentHash === filter.contentHash) || null,
    create: async (data) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...data, createdAt: new Date(), updatedAt: new Date() };
      allMemories.push(doc);
      created.push(doc);
      return doc;
    },
    findOneAndUpdate: async (filter, update) => {
      const index = allMemories.findIndex((entry) => String(entry._id) === String(filter._id));
      if (index < 0) return null;
      allMemories[index] = { ...allMemories[index], ...(update.$set || {}) };
      return allMemories[index];
    },
  });
  let allMemories = [
    { _id: new mongoose.Types.ObjectId(), companyId: String(COMPANY_ID), customerId: String(CUSTOMER_ID), memoryLevel: 'personal', ownerId: String(OTHER_USER_ID), kind: 'other', title: 'Note perso autre', content: 'Secret personnel autre utilisateur', status: 'active', tags: [] },
    { _id: new mongoose.Types.ObjectId(), companyId: String(COMPANY_ID), memoryLevel: 'personal', ownerId: String(USER_ID), kind: 'other', title: 'Note perso', content: 'Mon secret personnel', status: 'active', tags: [] },
    { _id: new mongoose.Types.ObjectId(), companyId: String(COMPANY_ID), memoryLevel: 'team', teamId: 'team-a', ownerId: String(OTHER_USER_ID), kind: 'other', title: 'Mémoire équipe A', content: 'Info équipe A', status: 'active', tags: [] },
    { _id: new mongoose.Types.ObjectId(), companyId: String(COMPANY_ID), memoryLevel: 'team', teamId: 'team-b', ownerId: String(OTHER_USER_ID), kind: 'other', title: 'Mémoire équipe B', content: 'Info équipe B', status: 'active', tags: [] },
    { _id: new mongoose.Types.ObjectId(), companyId: String(COMPANY_ID), memoryLevel: 'company', kind: 'other', title: 'Mémoire entreprise', content: 'Info entreprise', status: 'active', tags: [] },
    { _id: new mongoose.Types.ObjectId(), companyId: String(COMPANY_ID), customerId: String(CUSTOMER_ID), memoryLevel: 'client', kind: 'other', title: 'Mémoire client', content: 'Info client', status: 'active', tags: [] },
  ];
  function matchesAccessFilter(entry, filter) {
    if (filter._id === null) return false;
    if (filter.companyId && String(entry.companyId) !== String(filter.companyId)) return false;
    if (filter.customerId && String(entry.customerId || '') !== String(filter.customerId)) return false;
    if (filter.status && entry.status !== filter.status) return false;
    const and = filter.$and || [];
    for (const clause of and) {
      const ors = clause.$or || [];
      if (!ors.length) continue;
      const matchesClause = (or) => {
        if (!or) return false;
        if (or.$or) return or.$or.some(matchesClause);
        if (or.memoryLevel && entry.memoryLevel === or.memoryLevel) {
          if (or.ownerId && String(entry.ownerId) !== String(or.ownerId)) return false;
          if (or.teamId && or.teamId.$in && !or.teamId.$in.includes(entry.teamId)) return false;
          return true;
        }
        if (or.memoryLevel?.$in && or.memoryLevel.$in.includes(entry.memoryLevel)) return true;
        if (or.memoryLevel?.$exists === false && !entry.memoryLevel) return true;
        return false;
      };
      const matched = ors.some(matchesClause);
      if (!matched) return false;
    }
    return true;
  }

  const ownMemories = await enterpriseMemoryService.listMemories({ companyId: COMPANY_ID, userId: USER_ID, teamId: 'team-a', models: { MeetingMemory: Memory } });
  assert.ok(ownMemories.some((entry) => entry.title === 'Note perso'));
  assert.equal(ownMemories.some((entry) => entry.title === 'Note perso autre'), false);
  assert.ok(ownMemories.some((entry) => entry.title === 'Mémoire équipe A'));
  assert.equal(ownMemories.some((entry) => entry.title === 'Mémoire équipe B'), false);
  assert.ok(ownMemories.some((entry) => entry.title === 'Mémoire entreprise'));
  assert.ok(ownMemories.some((entry) => entry.title === 'Mémoire client'));

  const managerMemories = await enterpriseMemoryService.listMemories({ companyId: COMPANY_ID, userId: USER_ID, isManager: true, models: { MeetingMemory: Memory } });
  assert.ok(managerMemories.some((entry) => entry.title === 'Mémoire équipe B'));
  assert.equal(managerMemories.some((entry) => entry.title === 'Note perso autre'), false);

  const result = await enterpriseMemoryService.createMemory({
    companyId: COMPANY_ID,
    userId: USER_ID,
    input: { title: 'Information sensible', content: 'Coordonnées bancaires confidentielles', kind: 'important_info', memoryLevel: 'personal', sensitive: true },
    models: { MeetingMemory: Memory },
    env: ENV_KEY,
  });
  assert.equal(result.deduplicated, false);
  assert.equal(result.memory.encrypted, true);
  assert.equal(result.memory.memoryLevel, 'personal');
  assert.equal(result.memory.ownerId, String(USER_ID));
  assert.equal(result.memory.content, 'Coordonnées bancaires confidentielles');
  assert.notEqual(created[0].content, 'Coordonnées bancaires confidentielles');

  const duplicate = await enterpriseMemoryService.createMemory({
    companyId: COMPANY_ID,
    userId: USER_ID,
    input: { title: 'Information sensible', content: 'Coordonnées bancaires confidentielles', kind: 'important_info', memoryLevel: 'personal', sensitive: true },
    models: { MeetingMemory: Memory },
    env: ENV_KEY,
  });
  assert.equal(duplicate.deduplicated, true);
  assert.equal(created.length, 1);

  await assert.rejects(
    () => enterpriseMemoryService.updateMemory({
      companyId: COMPANY_ID,
      memoryId: allMemories[0]._id,
      userId: USER_ID,
      patch: { title: 'Hack' },
      models: { MeetingMemory: Memory },
    }),
    { code: 'MEMORY_ACCESS_DENIED', status: 403 }
  );

  const updated = await enterpriseMemoryService.updateMemory({
    companyId: COMPANY_ID,
    memoryId: result.memory._id,
    userId: USER_ID,
    patch: { title: 'Information sensible mise à jour', status: 'resolved' },
    models: { MeetingMemory: Memory },
    env: ENV_KEY,
  });
  assert.equal(updated.memory.title, 'Information sensible mise à jour');
  assert.equal(updated.memory.status, 'resolved');
  const archived = await enterpriseMemoryService.archiveMemory({
    companyId: COMPANY_ID,
    memoryId: result.memory._id,
    userId: USER_ID,
    models: { MeetingMemory: Memory },
  });
  assert.equal(archived.status, 'archived');

  await assert.rejects(
    () => enterpriseMemoryService.createMemory({
      companyId: COMPANY_ID,
      userId: USER_ID,
      input: { title: 'Sensible sans clé', content: 'Contenu confidentiel', kind: 'other', memoryLevel: 'company', sensitive: true },
      models: { MeetingMemory: Memory },
      env: {},
    }),
    { code: 'MEMORY_ENCRYPTION_CONFIGURATION_MISSING', status: 503 }
  );

  const levels = await enterpriseMemoryService.summarizeLevels({ companyId: COMPANY_ID, userId: USER_ID, isManager: true, models: { MeetingMemory: Memory } });
  assert.deepEqual(levels.levels, ['personal', 'team', 'company', 'client']);
  assert.equal(levels.total, 5);
  assert.equal(levels.encryptionNotice.includes('chiffrées'), true);
});

// ---------------------------------------------------------------------------
// Phase I — Smart Automation
// ---------------------------------------------------------------------------

test('Smart automations stay disabled until user approval or explicit company configuration, and never send external messages', async () => {
  const rules = [];
  const runs = [];
  const tasks = [];
  const notifications = [];
  let ruleUpdateCount = 0;
  const Rule = {
    find: (filter) => query(rules.filter((rule) => String(rule.companyId) === String(filter.companyId))),
    findOne: (filter) => query(rules.find((rule) => String(rule.companyId) === String(filter.companyId) && rule.type === filter.type && String(rule.userId || '') === String(filter.userId || '')) || null),
    findOneAndUpdate: async (filter, update) => {
      ruleUpdateCount += 1;
      const existing = rules.find((rule) => String(rule.companyId) === String(filter.companyId) && rule.type === filter.type && String(rule.userId || '') === String(filter.userId || ''));
      if (existing) {
        Object.assign(existing, update.$set || {});
        existing.runCount = (existing.runCount || 0) + (update.$inc?.runCount || 0);
        return existing;
      }
      const created = { _id: new mongoose.Types.ObjectId(), ...filter, ...(update.$set || {}), ...(update.$setOnInsert || {}), runCount: update.$inc?.runCount || 0 };
      rules.push(created);
      return created;
    },
  };
  const Run = {
    find: () => query(runs),
    findOne: (filter) => query(runs.find((run) => run.idempotencyKey && run.idempotencyKey === filter.idempotencyKey) || null),
    create: async (data) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...data };
      runs.push(doc);
      return doc;
    },
  };
  const Task = {
    find: () => query(tasks),
    findOne: (filter) => query(tasks.find((task) => task.title === filter.title) || null),
    create: async (data) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...data };
      tasks.push(doc);
      return doc;
    },
  };
  const NotificationModel = {
    find: () => query(notifications),
    findOne: (filter) => query(notifications.find((item) => item.idempotencyKey === filter.idempotencyKey) || null),
    create: async (data) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...data };
      notifications.push(doc);
      return doc;
    },
  };
  const models = { AIAutomationRule: Rule, AIAutomationRun: Run, BusinessTask: Task, Notification: NotificationModel, MeetingIntelligence: fakeModel({ find: [] }) };

  const configured = await smartAutomationService.configureRule({ companyId: COMPANY_ID, userId: USER_ID, type: 'task_creation', models });
  assert.equal(configured.active, false);
  assert.equal(configured.requiresApproval, true);
  assert.equal(configured.rule.approvalStatus, 'pending');

  const blockedRun = await smartAutomationService.runAutomation({
    companyId: COMPANY_ID,
    userId: USER_ID,
    type: 'task_creation',
    input: { tasks: [{ title: 'Créer une proposition', priority: 'high' }] },
    models,
  });
  assert.equal(blockedRun.executed, false);
  assert.equal(blockedRun.requiresApproval, true);
  assert.equal(blockedRun.run.status, 'awaiting_approval');
  assert.equal(tasks.length, 0);
  assert.equal(runs.length, 1);

  const approved = await smartAutomationService.approveRule({ companyId: COMPANY_ID, userId: USER_ID, type: 'task_creation', approved: true, models });
  assert.equal(approved.active, true);
  assert.equal(approved.rule.approvalStatus, 'approved');
  const activeRun = await smartAutomationService.runAutomation({
    companyId: COMPANY_ID,
    userId: USER_ID,
    type: 'task_creation',
    input: { tasks: [{ title: 'Créer une proposition', priority: 'high' }] },
    models,
    idempotencyKey: 'auto-key-1',
  });
  assert.equal(activeRun.executed, true);
  assert.equal(activeRun.requiresApproval, false);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].title, 'Créer une proposition');
  assert.equal(tasks[0].createdBy, USER_ID);

  const reused = await smartAutomationService.runAutomation({
    companyId: COMPANY_ID,
    userId: USER_ID,
    type: 'task_creation',
    input: { tasks: [{ title: 'Créer une proposition 2' }] },
    models,
    idempotencyKey: 'auto-key-1',
  });
  assert.equal(reused.reused, true);
  assert.equal(tasks.length, 1);

  const rejected = await smartAutomationService.approveRule({ companyId: COMPANY_ID, userId: USER_ID, type: 'task_creation', approved: false, models });
  assert.equal(rejected.active, false);
  assert.equal(rejected.rule.approvalStatus, 'rejected');

  await assert.rejects(
    () => smartAutomationService.configureCompanyRule({ companyId: COMPANY_ID, actorId: USER_ID, type: 'follow_up_reminder', enabled: true, explicitCompanyApproval: false, models }),
    { code: 'COMPANY_APPROVAL_REQUIRED', status: 400 }
  );
  const companyConfigured = await smartAutomationService.configureCompanyRule({ companyId: COMPANY_ID, actorId: USER_ID, type: 'follow_up_reminder', enabled: true, explicitCompanyApproval: true, models });
  assert.equal(companyConfigured.active, true);
  assert.equal(companyConfigured.rule.configuredByCompany, true);
  assert.equal(companyConfigured.rule.source, 'company');
  assert.equal(ruleUpdateCount >= 3, true);

  const reminderRun = await smartAutomationService.runAutomation({
    companyId: COMPANY_ID,
    userId: USER_ID,
    type: 'follow_up_reminder',
    input: { reminders: [{ title: 'Relance ACME', message: 'Relancer le devis ACME' }] },
    models,
  });
  assert.equal(reminderRun.executed, true);
  assert.equal(reminderRun.run.status, 'applied');
  assert.equal(reminderRun.output.externalSendPerformed, false);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].type, 'ai_reminder');
  assert.equal(notifications[0].metadata.externalSend, false);
  assert.equal(reminderRun.proposals[0].externalSend, false);

  const list = await smartAutomationService.listRules({ companyId: COMPANY_ID, userId: USER_ID, models });
  assert.equal(list.length, smartAutomationService.DEFAULT_RULES.length);
  assert.ok(list.every((rule) => 'active' in rule && 'requiresApproval' in rule));
});

// ---------------------------------------------------------------------------
// Phase J — Executive analytics
// ---------------------------------------------------------------------------

test('Executive analytics returns activity, sales, quality, commitments, trends, explanations and limits', async () => {
  const snapshot = baseSnapshot();
  const models = {
    MeetingSession: fakeModel({ find: snapshot.sessions }),
    MeetingIntelligence: fakeModel({ find: snapshot.intelligence }),
    BusinessTask: fakeModel({ find: snapshot.tasks }),
    MeetingMemory: fakeModel({ find: snapshot.memories }),
    Customer: fakeModel({ find: snapshot.customers }),
  };
  const result = await executiveAnalyticsService.buildExecutiveAnalytics({
    companyId: COMPANY_ID,
    userId: USER_ID,
    scope: 'company',
    periodDays: 30,
    models,
    isOwner: true,
    now: new Date('2026-12-17T12:00:00.000Z'),
  });
  assert.equal(result.scope, 'company');
  assert.deepEqual(result.availableScopes, ['user', 'team', 'company']);
  assert.equal(result.activity.meetingsTotal, 1);
  assert.equal(result.activity.tasksDone, 1);
  assert.equal(result.activity.tasksOpen, 2);
  assert.equal(result.activity.memoryCount, 2);
  assert.equal(result.salesPerformance.opportunitiesDetected, 1);
  assert.equal(result.salesPerformance.priorityCustomers, 1);
  assert.equal(result.meetingQuality.averageMeetingScore, 82);
  assert.equal(result.meetingQuality.sampleSize, 1);
  assert.equal(result.commitments.actionsTotal, 1);
  assert.ok(result.trends.length <= 30);
  assert.ok(result.trends.length >= 1);
  assert.ok(result.explanations.activity.calculation);
  assert.ok(result.explanations.salesPerformance.limits);
  assert.ok(result.explanations.meetingQuality.limits);
  assert.ok(result.limits.some((limit) => limit.includes('isolation multi-tenant')));
  assert.ok(result.disclaimer.includes('indicatifs'));

  await assert.rejects(
    () => executiveAnalyticsService.buildExecutiveAnalytics({
      companyId: COMPANY_ID,
      userId: USER_ID,
      scope: 'company',
      models,
      isOwner: false,
      access: { role: { key: 'staff', permissions: [] } },
    }),
    { code: 'ANALYTICS_SCOPE_DENIED', status: 403 }
  );
  await assert.rejects(
    () => executiveAnalyticsService.buildExecutiveAnalytics({ companyId: COMPANY_ID, scope: 'invalid', models, isOwner: true }),
    { code: 'INVALID_AI_EXPERIENCE_INPUT', status: 400 }
  );
});

// ---------------------------------------------------------------------------
// Phase L — Enterprise global search
// ---------------------------------------------------------------------------

test('Enterprise global search covers meetings, tasks, memory, CRM, documents, customers, companies and notes with filters', async () => {
  const snapshot = baseSnapshot();
  const models = {
    MeetingSession: fakeModel({ find: snapshot.sessions }),
    MeetingIntelligence: fakeModel({ find: snapshot.intelligence }),
    BusinessTask: fakeModel({ find: snapshot.tasks }),
    Customer: fakeModel({ find: snapshot.customers }),
    BusinessDocument: fakeModel({ find: snapshot.documents }),
    MeetingCRMInteraction: fakeModel({ find: snapshot.crm }),
    MeetingMemory: fakeModel({ find: snapshot.memories }),
    Company: fakeModel({ find: [{ _id: COMPANY_ID, name: 'ACME Corp', description: 'Entreprise de test', createdAt: new Date() }] }),
  };
  const all = await enterpriseSearchService.globalSearch({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: 'ACME',
    models,
    now: new Date('2026-12-17T08:00:00.000Z'),
  });
  const types = new Set(all.results.map((item) => item.type));
  assert.ok(types.has('meetings'));
  assert.ok(types.has('tasks'));
  assert.ok(types.has('customers'));
  assert.ok(types.has('documents'));
  assert.ok(types.has('memory'));
  assert.ok(types.has('crm'));
  assert.ok(types.has('notes') || types.has('customers'));
  assert.ok(all.total >= 4);
  assert.ok(all.privacy.memoryLevelsEnforced);

  const filtered = await enterpriseSearchService.globalSearch({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: '',
    filters: { types: ['tasks'], priority: 'urgent' },
    models,
  });
  assert.equal(filtered.results.length, 1);
  assert.equal(filtered.results[0].priority, 'urgent');
  assert.equal(filtered.results[0].title, 'Relancer devis ACME');

  const byProject = await enterpriseSearchService.globalSearch({
    companyId: COMPANY_ID,
    userId: USER_ID,
    query: 'devis',
    filters: { project: 'ACME' },
    models,
  });
  assert.ok(byProject.results.length >= 1);
  assert.ok(byProject.results.every((item) => JSON.stringify(item).toLowerCase().includes('acme')));

  await assert.rejects(
    () => enterpriseSearchService.globalSearch({
      companyId: COMPANY_ID,
      userId: USER_ID,
      query: 'ACME',
      filters: { companyId: String(new mongoose.Types.ObjectId()) },
      models,
    }),
    { code: 'TENANT_SCOPE_VIOLATION', status: 403 }
  );
  await assert.rejects(
    () => enterpriseSearchService.globalSearch({ companyId: COMPANY_ID, userId: USER_ID, query: '', filters: {}, models }),
    { code: 'INVALID_AI_EXPERIENCE_INPUT', status: 400 }
  );
});

// ---------------------------------------------------------------------------
// API routes: RBAC, feature flags, privacy, audit, outbox, errors
// ---------------------------------------------------------------------------

test('GET /ai/home enforces RBAC, emits an outbox event, audits and returns dashboard data', async (context) => {
  let capturedPermission = '';
  let capturedEvent = null;
  let capturedAudit = null;
  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ permission }) => {
    capturedPermission = permission;
    return ownerAccess();
  });
  context.mock.method(meetingFeatureFlagService, 'resolveMeetingFeatures', async () => ({ aiHome: { enabled: true } }));
  context.mock.method(privacyService, 'resolveRuntimePolicy', async () => privacyProfiles.normalizePolicy({ profileKey: 'standard' }));
  context.mock.method(privacyAccessService, 'authorizePrivacyAccess', async () => ({ allowed: true }));
  context.mock.method(aiHomeService, 'buildHomeDashboard', async () => ({ date: '2026-12-17', daySummary: { text: 'Journée chargée' } }));
  context.mock.method(meetingTransactionServiceForRoute(), 'executeMeetingAction', async ({ work, event }) => {
    const result = await work(null);
    capturedEvent = typeof event === 'function' ? event(result) : event;
    return { result, event: capturedEvent, events: capturedEvent ? [capturedEvent] : [] };
  });
  context.mock.method(auditLogService, 'logAuditEvent', async (_req, event) => { capturedAudit = event; return true; });

  const router = loadRouter();
  const handler = getHandler(router, '/home', 'get');
  const res = response();
  await handler({ method: 'GET', user: { uid: 'firebase-1' }, query: { companyId: String(COMPANY_ID) }, body: {}, headers: {}, get: () => '' }, res);
  assert.equal(capturedPermission, 'ai:home:read');
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.date, '2026-12-17');
  assert.equal(capturedEvent.eventType, 'ai.home.viewed');
  assert.equal(capturedEvent.payload.companyId, String(COMPANY_ID));
  assert.equal(capturedAudit.action, 'ai_home.view');
});

test('GET /ai/home returns 403 when feature is disabled and 403 when RBAC denies access', async (context) => {
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess());
  context.mock.method(meetingFeatureFlagService, 'resolveMeetingFeatures', async () => ({ aiHome: { enabled: false } }));
  context.mock.method(auditLogService, 'logAuditEvent', async () => true);
  let router = loadRouter();
  let res = response();
  await getHandler(router, '/home', 'get')({ method: 'GET', user: { uid: 'firebase-1' }, query: { companyId: String(COMPANY_ID) }, body: {}, headers: {}, get: () => '' }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'FEATURE_DISABLED');

  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ error: { status: 403, message: 'Permission insuffisante pour cette entreprise.' } }));
  router = loadRouter();
  res = response();
  await getHandler(router, '/home', 'get')({ method: 'GET', user: { uid: 'firebase-1' }, query: { companyId: String(COMPANY_ID) }, body: {}, headers: {}, get: () => '' }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, 'Permission insuffisante pour cette entreprise.');
});

test('POST /ai/brain/query enforces privacy, logs an outbox event and audits without leaking the question', async (context) => {
  let capturedEvent = null;
  let capturedAudit = null;
  let privacyCalled = false;
  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ permission }) => {
    assert.equal(permission, 'ai:brain:query');
    return ownerAccess();
  });
  context.mock.method(meetingFeatureFlagService, 'resolveMeetingFeatures', async () => ({ businessBrain: { enabled: true } }));
  context.mock.method(privacyService, 'resolveRuntimePolicy', async () => privacyProfiles.normalizePolicy({ profileKey: 'standard' }));
  context.mock.method(privacyAccessService, 'authorizePrivacyAccess', async (input) => {
    privacyCalled = input.action === 'summary.read';
    return { allowed: true };
  });
  context.mock.method(businessBrainService, 'answerBusinessQuestion', async () => ({
    intent: 'who_quote', answer: 'Marie devait envoyer le devis.', sources: [{ type: 'action', id: 'a1', title: 'Devis', excerpt: 'x' }],
    searchMode: 'keyword', aiUsed: false, completeness: { complete: true }, conversation: null,
  }));
  context.mock.method(meetingTransactionServiceForRoute(), 'executeMeetingAction', async ({ work, event }) => {
    const result = await work(null);
    capturedEvent = typeof event === 'function' ? event(result) : event;
    return { result };
  });
  context.mock.method(auditLogService, 'logAuditEvent', async (_req, event) => { capturedAudit = event; return true; });

  const router = loadRouter();
  const res = response();
  await getHandler(router, '/brain/query', 'post')({
    method: 'POST',
    user: { uid: 'firebase-1' },
    query: {},
    body: { companyId: String(COMPANY_ID), question: 'Qui devait envoyer le devis ?' },
    headers: {},
    get: () => '',
    ip: '127.0.0.1',
  }, res);
  assert.equal(privacyCalled, true);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.answer, 'Marie devait envoyer le devis.');
  assert.equal(capturedEvent.eventType, 'ai.brain.queried');
  assert.equal(JSON.stringify(capturedEvent).includes('Qui devait envoyer'), false);
  assert.equal(JSON.stringify(capturedAudit).includes('Qui devait envoyer'), false);
  assert.equal(capturedAudit.action, 'business_brain.query');
});

test('Pre/post/coach routes enforce session access, feature flags, outbox and validation errors', async (context) => {
  const session = { _id: SESSION_ID, companyId: COMPANY_ID, customerId: CUSTOMER_ID, title: 'Réunion ACME', language: 'fr', status: 'completed' };
  context.mock.method(MeetingSession, 'findById', async () => session);
  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ permission }) => ({ ...ownerAccess(), capturedPermission: permission }));
  context.mock.method(meetingFeatureFlagService, 'resolveMeetingFeatures', async () => ({
    preMeetingAssistant: { enabled: true },
    postMeetingAssistant: { enabled: true },
    realtimeCoach: { enabled: false },
  }));
  context.mock.method(privacyService, 'resolveRuntimePolicy', async () => privacyProfiles.normalizePolicy({ profileKey: 'standard' }));
  context.mock.method(privacyAccessService, 'authorizePrivacyAccess', async () => ({ allowed: true }));
  context.mock.method(preMeetingAssistantService, 'prepareMeeting', async () => ({ meeting: { id: String(SESSION_ID) }, completeness: { complete: true }, history: [] }));
  context.mock.method(postMeetingAssistantService, 'generatePostMeetingAssistant', async () => ({ actions: [], decisions: [], validation: { required: true } }));
  context.mock.method(postMeetingAssistantService, 'validateFollowUpDraft', async ({ approved }) => {
    if (typeof approved !== 'boolean') throw Object.assign(new Error('Validation explicite requise.'), { status: 400, code: 'VALIDATION_REQUIRED' });
    return { validation: { approved }, externalSendPerformed: false };
  });
  const events = [];
  context.mock.method(meetingTransactionServiceForRoute(), 'executeMeetingAction', async ({ work, event }) => {
    const result = await work(null);
    const resolved = typeof event === 'function' ? event(result) : event;
    if (resolved) events.push(resolved);
    return { result };
  });
  context.mock.method(auditLogService, 'logAuditEvent', async () => true);

  const router = loadRouter();
  let res = response();
  await getHandler(router, '/meetings/:meetingId/prepare', 'post')({
    method: 'POST', user: { uid: 'firebase-1' }, params: { meetingId: String(SESSION_ID) }, query: {}, body: {}, headers: {}, get: () => '', ip: '127.0.0.1',
  }, res);
  assert.equal(res.body.success, true);
  assert.equal(events[0].eventType, 'ai.meeting.prepared');

  res = response();
  await getHandler(router, '/meetings/:meetingId/post-meeting', 'post')({
    method: 'POST', user: { uid: 'firebase-1' }, params: { meetingId: String(SESSION_ID) }, query: {}, body: {}, headers: {}, get: () => '', ip: '127.0.0.1',
  }, res);
  assert.equal(res.body.success, true);
  assert.equal(events[1].eventType, 'ai.followup.generated');

  res = response();
  await getHandler(router, '/meetings/:meetingId/follow-up/validate', 'post')({
    method: 'POST', user: { uid: 'firebase-1' }, params: { meetingId: String(SESSION_ID) }, query: {}, body: { channel: 'email' }, headers: {}, get: () => '', ip: '127.0.0.1',
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'VALIDATION_REQUIRED');

  res = response();
  await getHandler(router, '/meetings/:meetingId/follow-up/validate', 'post')({
    method: 'POST', user: { uid: 'firebase-1' }, params: { meetingId: String(SESSION_ID) }, query: {}, body: { channel: 'email', approved: true }, headers: {}, get: () => '', ip: '127.0.0.1',
  }, res);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.externalSendPerformed, false);
  assert.equal(events[2].eventType, 'ai.followup.validated');

  res = response();
  await getHandler(router, '/meetings/:meetingId/coach/suggestions', 'post')({
    method: 'POST', user: { uid: 'firebase-1' }, params: { meetingId: String(SESSION_ID) }, query: {}, body: { consentConfirmed: true }, headers: {}, get: () => '', ip: '127.0.0.1',
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'FEATURE_DISABLED');
});

test('Memory and automation routes require RBAC, use outbox and return validation errors cleanly', async (context) => {
  const permissions = [];
  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ permission }) => {
    permissions.push(permission);
    return ownerAccess();
  });
  context.mock.method(meetingFeatureFlagService, 'resolveMeetingFeatures', async () => ({ enterpriseMemory: { enabled: true }, smartAutomation: { enabled: true } }));
  context.mock.method(privacyService, 'resolveRuntimePolicy', async () => privacyProfiles.normalizePolicy({ profileKey: 'standard' }));
  context.mock.method(privacyAccessService, 'authorizePrivacyAccess', async () => ({ allowed: true }));
  context.mock.method(enterpriseMemoryService, 'createMemory', async ({ input }) => ({
    memory: { _id: MEMORY_ID, title: input.title, content: input.content, memoryLevel: input.memoryLevel || 'company', sensitive: false, encrypted: false },
    deduplicated: false,
  }));
  context.mock.method(smartAutomationService, 'configureCompanyRule', async () => {
    throw Object.assign(new Error('Validation requise.'), { status: 400, code: 'COMPANY_APPROVAL_REQUIRED' });
  });
  const events = [];
  context.mock.method(meetingTransactionServiceForRoute(), 'executeMeetingAction', async ({ work, event }) => {
    const result = await work(null);
    const resolved = typeof event === 'function' ? event(result) : event;
    if (resolved) events.push(resolved);
    return { result };
  });
  context.mock.method(auditLogService, 'logAuditEvent', async () => true);

  const router = loadRouter();
  let res = response();
  await getHandler(router, '/memory', 'post')({
    method: 'POST', user: { uid: 'firebase-1' }, params: {}, query: {}, body: { companyId: String(COMPANY_ID), title: 'Note', content: 'Contenu', kind: 'other', memoryLevel: 'company' }, headers: {}, get: () => '', ip: '127.0.0.1',
  }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(permissions.includes('ai:memory:manage'), true);
  assert.equal(events[0].eventType, 'ai.memory.created');
  assert.equal(events[0].payload.data.memoryLevel, 'company');

  res = response();
  await getHandler(router, '/automations/company-config', 'post')({
    method: 'POST', user: { uid: 'firebase-1' }, params: {}, query: {}, body: { companyId: String(COMPANY_ID), type: 'follow_up_reminder', enabled: true }, headers: {}, get: () => '', ip: '127.0.0.1',
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'COMPANY_APPROVAL_REQUIRED');
});

test('AI Experience routes and services return controlled errors for invalid identifiers and missing data', async () => {
  await assert.rejects(
    () => aiHomeService.buildHomeDashboard({ companyId: 'bad', userId: USER_ID, models: snapshotModels() }),
    { status: 400 }
  );
  await assert.rejects(
    () => dailyBriefService.generateDailyBrief({ companyId: COMPANY_ID, userId: 'bad', models: snapshotModels() }),
    { status: 400, code: 'INVALID_AI_EXPERIENCE_INPUT' }
  );
  await assert.rejects(
    () => conversationalSearchService.executeNaturalLanguageSearch({ companyId: COMPANY_ID, userId: USER_ID, query: '   ', models: snapshotModels() }),
    { status: 400 }
  );
  await assert.rejects(
    () => postMeetingAssistantService.generatePostMeetingAssistant({ companyId: COMPANY_ID, userId: USER_ID, meetingId: SESSION_ID, models: { MeetingSession: fakeModel({ findOne: null }) } }),
    { status: 404, code: 'MEETING_NOT_FOUND' }
  );
  await assert.rejects(
    () => realTimeCoachService.generateRealtimeSuggestions({ companyId: COMPANY_ID, userId: USER_ID, meetingId: 'bad', consentGranted: true, models: {} }),
    { status: 400 }
  );
});

// ---------------------------------------------------------------------------
// Performance and bounded outputs
// ---------------------------------------------------------------------------

test('Dashboard and search outputs stay bounded with large datasets', async () => {
  const snapshot = baseSnapshot();
  snapshot.sessions = Array.from({ length: 300 }, (_, index) => ({
    _id: new mongoose.Types.ObjectId(),
    title: `Réunion ${index}`,
    status: 'scheduled',
    scheduledAt: new Date(`2026-12-17T${String(index % 24).padStart(2, '0')}:00:00.000Z`),
    startedAt: null,
    customerId: CUSTOMER_ID,
    ownerId: USER_ID,
  }));
  snapshot.tasks = Array.from({ length: 500 }, (_, index) => ({
    _id: new mongoose.Types.ObjectId(), title: `Tâche ${index}`, description: 'ACME', status: index % 5 === 0 ? 'done' : 'todo', priority: index % 4 === 0 ? 'urgent' : 'normal', dueAt: new Date(), createdBy: USER_ID, updatedAt: new Date(),
  }));
  snapshot.intelligence = [];
  snapshot.customers = Array.from({ length: 250 }, (_, index) => ({
    _id: new mongoose.Types.ObjectId(), name: `Client ${index}`, email: `client${index}@test.local`, status: 'active', tags: [], notes: '', createdBy: USER_ID, updatedAt: new Date('2026-11-01T00:00:00.000Z'),
  }));
  snapshot.documents = [];
  snapshot.memories = Array.from({ length: 300 }, (_, index) => ({
    _id: new mongoose.Types.ObjectId(), companyId: COMPANY_ID, memoryLevel: 'company', kind: 'other', title: `Mémoire ${index}`, content: `ACME contenu ${index}`, status: 'active', tags: [], createdAt: new Date(),
  }));
  const models = {
    MeetingSession: fakeModel({ find: snapshot.sessions }),
    MeetingIntelligence: fakeModel({ find: snapshot.intelligence }),
    MeetingMemory: fakeModel({ find: snapshot.memories }),
    BusinessTask: fakeModel({ find: snapshot.tasks }),
    Customer: fakeModel({ find: snapshot.customers }),
    BusinessDocument: fakeModel({ find: snapshot.documents }),
    Appointment: fakeModel({ find: [] }),
    Notification: fakeModel({ find: [] }),
    MeetingCRMInteraction: fakeModel({ find: [] }),
    Company: fakeModel({ find: [] }),
    AIExperiencePreference: fakeModel({ findOne: null, findOneAndUpdate: async () => null }),
  };
  const started = Date.now();
  const dashboard = await aiHomeService.buildHomeDashboard({ companyId: COMPANY_ID, userId: USER_ID, now: new Date('2026-12-17T08:00:00.000Z'), models });
  const search = await enterpriseSearchService.globalSearch({ companyId: COMPANY_ID, userId: USER_ID, query: 'ACME', models, limit: 25 });
  const elapsed = Date.now() - started;
  assert.equal(dashboard.nextMeetings.length <= 8, true);
  assert.equal(dashboard.urgentTasks.length <= 12, true);
  assert.equal(search.results.length <= 25, true);
  assert.ok(search.results.length <= search.total);
  assert.ok(elapsed < 2000, `dashboard/search took ${elapsed}ms`);
});

// Helper keeps the route module reference without requiring it before mocks are installed.
function meetingTransactionServiceForRoute() {
  return require('../services/meetingTransactionService');
}
