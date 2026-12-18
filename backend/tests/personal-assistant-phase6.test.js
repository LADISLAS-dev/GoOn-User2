const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.MEETING_ENCRYPTION_KEY = process.env.MEETING_ENCRYPTION_KEY || 'a'.repeat(64);

const personalAssistantService = require('../services/personalAssistantService');
const personalMemoryService = require('../services/personalMemoryService');
const meetingCompanionService = require('../services/meetingCompanionService');
const dailyCompanionService = require('../services/dailyCompanionService');
const personalCoachService = require('../services/personalCoachService');
const personalSuggestionService = require('../services/personalSuggestionService');
const personalMeetingCaptureService = require('../services/personalMeetingCaptureService');
const { runPersonalAssistantSweep } = require('../workers/personalAssistantWorker');
const eventBusService = require('../services/eventBusService');
const { guardPersonalAICost, resolveModels } = require('../services/personalAssistant/personalCore');

const USER_A = new mongoose.Types.ObjectId().toString();
const USER_B = new mongoose.Types.ObjectId().toString();
const COMPANY_ID = new mongoose.Types.ObjectId().toString();
const OTHER_COMPANY_ID = new mongoose.Types.ObjectId().toString();

function clone(value) {
  if (value === undefined || value === null) return value;
  try { return structuredClone(value); } catch (_) { return JSON.parse(JSON.stringify(value)); }
}

function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === '$or') return Array.isArray(expected) && expected.some((item) => matches(doc, item));
    if (key === '$and') return Array.isArray(expected) && expected.every((item) => matches(doc, item));
    const value = doc[key];
    if (expected && typeof expected === 'object' && !(expected instanceof Date) && !Array.isArray(expected)) {
      if (Array.isArray(expected.$in)) {
        return expected.$in.some((item) => String(item) === String(value));
      }
      if (Object.prototype.hasOwnProperty.call(expected, '$ne')) return String(value) !== String(expected.$ne);
      if (expected.$gt !== undefined || expected.$gte !== undefined || expected.$lt !== undefined || expected.$lte !== undefined) {
        const left = new Date(value || 0).getTime();
        if (expected.$gt !== undefined && left <= new Date(expected.$gt).getTime()) return false;
        if (expected.$gte !== undefined && left < new Date(expected.$gte).getTime()) return false;
        if (expected.$lt !== undefined && left >= new Date(expected.$lt).getTime()) return false;
        if (expected.$lte !== undefined && left > new Date(expected.$lte).getTime()) return false;
        return true;
      }
    }
    if (expected instanceof Date || value instanceof Date) {
      return new Date(value || 0).getTime() === new Date(expected || 0).getTime();
    }
    return String(value ?? '') === String(expected ?? '');
  });
}

function createFakeModel(initial = []) {
  const docs = initial.map((item) => ({ _id: new mongoose.Types.ObjectId().toString(), ...clone(item) }));
  const query = (run) => {
    const state = { sort: null, limit: null };
    const promise = Promise.resolve().then(() => {
      let rows = clone(run());
      if (state.sort) {
        const [[key, direction]] = Object.entries(state.sort);
        rows = rows.sort((a, b) => {
          const left = a[key] instanceof Date ? a[key].getTime() : a[key];
          const right = b[key] instanceof Date ? b[key].getTime() : b[key];
          if (left === right) return 0;
          return (left > right ? 1 : -1) * (Number(direction) < 0 ? -1 : 1);
        });
      }
      if (state.limit) rows = rows.slice(0, Number(state.limit));
      return rows;
    });
    promise.sort = (spec) => { state.sort = spec; return promise; };
    promise.limit = (count) => { state.limit = count; return promise; };
    promise.lean = () => promise;
    promise.select = () => promise;
    return promise;
  };
  const model = {
    docs,
    async create(data) {
      const now = new Date();
      const doc = { _id: data._id ? String(data._id) : new mongoose.Types.ObjectId().toString(), ...clone(data), createdAt: clone(data.createdAt || now), updatedAt: clone(data.updatedAt || now) };
      docs.push(doc);
      return clone(doc);
    },
    find(filter = {}) {
      return query(() => docs.filter((doc) => matches(doc, filter)));
    },
    findOne(filter = {}) {
      const found = docs.find((doc) => matches(doc, filter));
      const promise = Promise.resolve().then(() => (found ? clone(found) : null));
      promise.sort = () => promise;
      promise.limit = () => promise;
      promise.lean = () => promise;
      promise.select = () => promise;
      return promise;
    },
    findById(id) {
      const found = docs.find((doc) => String(doc._id) === String(id));
      const promise = Promise.resolve().then(() => (found ? clone(found) : null));
      promise.sort = () => promise;
      promise.limit = () => promise;
      promise.lean = () => promise;
      promise.select = () => promise;
      return promise;
    },
    async countDocuments(filter = {}) {
      return docs.filter((doc) => matches(doc, filter)).length;
    },
    async findOneAndUpdate(filter = {}, update = {}, options = {}) {
      let index = docs.findIndex((doc) => matches(doc, filter));
      if (index === -1) {
        if (!options.upsert) return null;
        const seed = { _id: new mongoose.Types.ObjectId().toString() };
        for (const [key, value] of Object.entries(filter)) {
          if (!key.startsWith('$')) seed[key] = clone(value);
        }
        const now = new Date();
        const doc = {
          ...seed,
          ...clone(update.$setOnInsert || {}),
          ...clone(update.$set || {}),
          createdAt: clone(update.$setOnInsert?.createdAt || now),
          updatedAt: clone(update.$set?.updatedAt || now),
        };
        docs.push(doc);
        return clone(doc);
      }
      const next = { ...docs[index] };
      if (update.$set) Object.assign(next, clone(update.$set));
      if (update.$inc) {
        for (const [key, value] of Object.entries(update.$inc)) next[key] = Number(next[key] || 0) + Number(value || 0);
      }
      next.updatedAt = new Date();
      docs[index] = next;
      return clone(next);
    },
    async updateOne(filter = {}, update = {}) {
      let modifiedCount = 0;
      docs.forEach((doc, index) => {
        if (!matches(doc, filter)) return;
        const next = { ...doc, ...clone(update.$set || {}), updatedAt: new Date() };
        docs[index] = next;
        modifiedCount += 1;
      });
      return { modifiedCount };
    },
    async deleteMany(filter = {}) {
      const before = docs.length;
      for (let index = docs.length - 1; index >= 0; index -= 1) {
        if (matches(docs[index], filter)) docs.splice(index, 1);
      }
      return { deletedCount: before - docs.length };
    },
    async deleteOne(filter = {}) {
      const index = docs.findIndex((doc) => matches(doc, filter));
      if (index === -1) return { deletedCount: 0 };
      docs.splice(index, 1);
      return { deletedCount: 1 };
    },
    async findOneAndDelete(filter = {}) {
      const index = docs.findIndex((doc) => matches(doc, filter));
      if (index === -1) return null;
      const [deleted] = docs.splice(index, 1);
      return clone(deleted);
    },
  };
  return model;
}

function createModels() {
  const names = [
    'PersonalAIAssistant', 'PersonalMemory', 'DailyPersonalBrief', 'MeetingPreparationBrief',
    'LiveMeetingInsight',     'PersonalSuggestion', 'PersonalCoachReport', 'Appointment',
    'PersonalAppointment', 'BusinessTask', 'BusinessDocument', 'Customer', 'MeetingTranscript',
    'MeetingSession', 'MeetingConsent', 'MeetingRecording', 'MeetingJob',
  ];
  return Object.fromEntries(names.map((name) => [name, createFakeModel()]));
}

test('Phase 6 — profile, user isolation and privacy permissions', async () => {
  const models = createModels();
  const assistantA = await personalAssistantService.getOrCreateAssistant({ userId: USER_A, models });
  const assistantB = await personalAssistantService.getOrCreateAssistant({ userId: USER_B, models });
  assert.equal(assistantA.permissions.allowMeetingListening, false);
  assert.equal(assistantA.permissions.allowPersonalMemory, true);
  assert.equal(assistantA.privacyMode, 'private');
  await personalAssistantService.updateAssistant({ userId: USER_A, updates: { goals: ['Gagner du temps'], language: 'en', communicationStyle: 'bullet_points' }, models });
  const updatedA = await personalAssistantService.getOrCreateAssistant({ userId: USER_A, models });
  const untouchedB = await personalAssistantService.getOrCreateAssistant({ userId: USER_B, models });
  assert.deepEqual(updatedA.goals, ['Gagner du temps']);
  assert.equal(updatedA.language, 'en');
  assert.deepEqual(untouchedB.goals, []);
  assert.equal(assistantB.language, 'fr');

  await assert.rejects(
    () => meetingCompanionService.createLiveInsights({ userId: USER_A, text: 'Le prix est trop cher.', consentGranted: true, models }),
    (error) => error.code === 'PERSONAL_MEETING_LISTENING_NOT_ALLOWED' && error.status === 403,
  );
  await personalAssistantService.updatePrivacySettings({ userId: USER_A, permissions: { allowMeetingListening: true }, models });
  await assert.rejects(
    () => meetingCompanionService.createLiveInsights({ userId: USER_A, text: 'Le prix est trop cher.', consentGranted: false, models }),
    (error) => error.code === 'PERSONAL_MEETING_CONSENT_REQUIRED',
  );
  await personalAssistantService.updatePrivacySettings({ userId: USER_A, permissions: { allowPersonalMemory: false }, models });
  await assert.rejects(
    () => personalMemoryService.createPersonalMemory({ userId: USER_A, input: { title: 'Préférence', content: 'Emails courts' }, models }),
    (error) => error.code === 'PERSONAL_MEMORY_DISABLED',
  );
  await personalAssistantService.updatePrivacySettings({ userId: USER_A, permissions: { allowPersonalMemory: true, allowMeetingListening: false }, models });
});

test('Phase 6 — RBAC company context and private by default', async () => {
  const denied = personalAssistantService.resolvePersonalCompanyAccess({
    firebaseUid: 'firebase-a',
    companyId: COMPANY_ID,
    rbac: { resolveCompanyAccess: async () => ({ error: { status: 403, message: 'Permission insuffisante.' } }) },
  });
  await assert.rejects(denied, (error) => error.status === 403);
  const allowed = await personalAssistantService.resolvePersonalCompanyAccess({
    firebaseUid: 'firebase-a',
    companyId: COMPANY_ID,
    rbac: { resolveCompanyAccess: async () => ({ user: { _id: USER_A }, company: { _id: COMPANY_ID }, isOwner: true }) },
  });
  assert.equal(allowed.companyId, COMPANY_ID);
  const personalOnly = await personalAssistantService.resolvePersonalCompanyAccess({ firebaseUid: 'firebase-a', companyId: '' });
  assert.equal(personalOnly.companyId, null);
});

test('Phase 6 — personal memory levels, retrieval, search citations and isolation', async () => {
  const models = createModels();
  const preference = await personalMemoryService.createPersonalMemory({
    userId: USER_A,
    input: { title: 'Préférence email', content: 'L’utilisateur préfère des emails courts.', level: 'long_term', category: 'preference', importance: 0.9 },
    models,
  });
  await personalMemoryService.createPersonalMemory({
    userId: USER_A,
    input: { title: 'Projet actif', content: 'Préparer le devis du client Jean.', level: 'working', category: 'project' },
    models,
  });
  await personalMemoryService.createPersonalMemory({
    userId: USER_B,
    input: { title: 'Secret B', content: 'Donnée privée de l’utilisateur B.', level: 'long_term' },
    models,
  });
  const listA = await personalMemoryService.listPersonalMemories({ userId: USER_A, models });
  assert.equal(listA.total, 2);
  assert.equal(listA.memories.every((memory) => memory.userId === USER_A), true);
  const longTermA = await personalMemoryService.listPersonalMemories({ userId: USER_A, level: 'long_term', models });
  assert.equal(longTermA.memories.length, 1);
  assert.equal(longTermA.memories[0].id, preference.id);
  const retrieved = await personalMemoryService.retrieveRelevantMemories({ userId: USER_A, query: 'emails courts', models });
  assert.equal(retrieved.memories[0].title, 'Préférence email');
  const search = await personalMemoryService.searchPersonalKnowledge({ userId: USER_A, query: 'emails courts', models });
  assert.ok(search.results.length >= 1);
  assert.ok(search.citations.includes('[memory] Préférence email'));
  assert.equal(search.results.every((hit) => hit.title !== 'Secret B'), true);
  assert.equal(search.cost.guardApplied, true);
  await assert.rejects(
    () => personalMemoryService.deletePersonalMemory({ userId: USER_B, memoryId: preference.id, models }),
    (error) => error.status === 404,
  );
  const cleared = await personalMemoryService.clearPersonalMemories({ userId: USER_A, models });
  assert.equal(cleared.deletedCount, 2);
  const listB = await personalMemoryService.listPersonalMemories({ userId: USER_B, models });
  assert.equal(listB.total, 1);
});

test('Phase 6 — pre-meeting brief, live insights and personal meeting report', async () => {
  const models = createModels();
  const appointment = {
    id: 'appointment-1',
    title: 'Meeting client X',
    personName: 'Client X',
    startAt: '2026-12-18T14:00:00.000Z',
    notes: 'Le client hésite sur le budget et veut un devis.',
  };
  const brief = await meetingCompanionService.prepareMeetingBrief({
    userId: USER_A,
    appointment,
    history: [{ summary: 'Premier échange sur le projet' }],
    decisions: [{ decision: 'Envoyer une proposition' }],
    models,
  });
  assert.equal(brief.kind, 'preparation_brief');
  assert.match(brief.personSummary, /Client X/);
  assert.ok(brief.objectives.length >= 2);
  assert.ok(brief.recommendedQuestions.length >= 2);
  assert.ok(brief.risks.length >= 1);
  assert.equal(brief.cost.guardApplied, true);
  const briefAgain = await meetingCompanionService.prepareMeetingBrief({ userId: USER_A, appointment, history: [{ summary: 'Deuxième échange' }], models });
  assert.equal(briefAgain.referenceKey, brief.referenceKey);
  assert.equal(models.MeetingPreparationBrief.docs.filter((row) => row.userId === USER_A).length, 1);
  const briefsB = await meetingCompanionService.listPreparationBriefs({ userId: USER_B, models });
  assert.equal(briefsB.length, 0);

  await personalAssistantService.updatePrivacySettings({ userId: USER_A, permissions: { allowMeetingListening: true }, models });
  const live = await meetingCompanionService.createLiveInsights({
    userId: USER_A,
    appointmentId: appointment.id,
    consentGranted: true,
    text: 'Le client hésite sur le prix. Je vais envoyer le document promis. Une décision doit être validée.',
    models,
  });
  assert.ok(live.count >= 3);
  assert.ok(live.insights.some((insight) => insight.category === 'objection' && /prix/i.test(insight.suggestion)));
  assert.ok(live.insights.some((insight) => insight.category === 'promised_task'));
  assert.ok(live.insights.some((insight) => insight.category === 'decision'));
  assert.equal(live.insights.every((insight) => insight.consentGranted === true), true);

  const report = await meetingCompanionService.generateMeetingReport({
    userId: USER_A,
    appointment,
    transcript: 'Le client hésite sur le budget. Nous avons décidé de proposer une remise. Je vais envoyer le devis demain. Le client doit valider le contrat. Opportunité de vente supplémentaire.',
    models,
  });
  assert.equal(report.kind, 'meeting_report');
  assert.ok(report.summary.whatHappened);
  assert.ok(report.decisions.length >= 1);
  assert.ok(report.myActions.length >= 1);
  assert.ok(report.othersActions.length >= 1);
  assert.ok(report.opportunities.length >= 1);
  assert.ok(report.risks.length >= 1);
  assert.ok(report.recommendations.length >= 1);
  assert.equal(report.cost.guardApplied, true);
  const reportsA = await meetingCompanionService.listMeetingReports({ userId: USER_A, models });
  assert.equal(reportsA.length, 1);
  const reportsB = await meetingCompanionService.listMeetingReports({ userId: USER_B, models });
  assert.equal(reportsB.length, 0);
});

test('Phase 6 — suggestions require user validation and use the existing Action Engine', async () => {
  const models = createModels();
  const rejected = await personalSuggestionService.createPersonalSuggestion({
    userId: USER_A,
    input: { type: 'follow_up', title: 'Relancer Jean', message: 'Envoyer un point au client Jean.' },
    models,
  });
  assert.equal(rejected.status, 'pending');
  const rejectResult = await personalSuggestionService.decidePersonalSuggestion({ userId: USER_A, suggestionId: rejected.id, decision: 'reject', models });
  assert.equal(rejectResult.approved, false);
  assert.equal(rejectResult.suggestion.status, 'rejected');
  assert.equal(rejectResult.externalSendTriggered, false);

  const reminder = await personalSuggestionService.createPersonalSuggestion({
    userId: USER_A,
    companyId: COMPANY_ID,
    input: { type: 'reminder', title: 'Relancer le devis', message: 'Rappeler le client demain.', dueAt: '2026-12-19T09:00:00.000Z' },
    models,
  });
  const calls = [];
  const planActions = async (input) => {
    calls.push(input);
    return { actions: [{ _id: 'action-1', actionType: input.actionType, status: 'waiting_approval' }], createdCount: 1 };
  };
  const approved = await personalSuggestionService.decidePersonalSuggestion({
    userId: USER_A,
    suggestionId: reminder.id,
    decision: 'approve',
    models,
    planActions,
  });
  assert.equal(approved.approved, true);
  assert.equal(approved.externalSendTriggered, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].actionType, 'create_reminder');
  assert.equal(calls[0].source, 'personal_assistant');
  assert.equal(calls[0].sourceId, reminder.id);
  assert.equal(calls[0].autoApprove, false);
  assert.equal(approved.suggestion.status, 'approved');
  assert.equal(approved.actionPlan.createdCount, 1);
  await assert.rejects(
    () => personalSuggestionService.decidePersonalSuggestion({ userId: USER_A, suggestionId: reminder.id, decision: 'approve', models, planActions }),
    (error) => error.status === 409,
  );
  const withoutCompany = await personalSuggestionService.createPersonalSuggestion({
    userId: USER_A,
    input: { type: 'learning', title: 'Préparer avec des bullet points', message: 'Utiliser des listes courtes.' },
    models,
  });
  const noCompanyResult = await personalSuggestionService.decidePersonalSuggestion({ userId: USER_A, suggestionId: withoutCompany.id, decision: 'approve', models, planActions });
  assert.equal(noCompanyResult.approved, true);
  assert.equal(noCompanyResult.actionPlan, null);
  assert.equal(noCompanyResult.externalSendTriggered, false);
  const listB = await personalSuggestionService.listPersonalSuggestions({ userId: USER_B, models });
  assert.equal(listB.total, 0);
});

test('Phase 6 — daily brief, reflection, personal coach and AI cost guard', async () => {
  const models = createModels();
  const now = new Date('2026-12-18T09:00:00.000Z');
  const brief = await dailyCompanionService.generateDailyPersonalBrief({
    userId: USER_A,
    userName: 'Ladislas',
    appointments: [{ id: 'p1', title: 'Meeting client', startAt: '2026-12-18T10:30:00.000Z' }],
    tasks: [{ id: 't1', title: 'Envoyer le devis', status: 'todo', dueAt: '2026-12-17T09:00:00.000Z' }],
    followUps: ['Relancer Jean'],
    opportunities: ['Vente additionnelle'],
    models,
    now,
  });
  assert.match(brief.greeting, /Ladislas/);
  assert.equal(brief.counts.appointments, 1);
  assert.equal(brief.counts.tasks, 1);
  assert.ok(brief.priorities.length >= 2);
  const reflection = await dailyCompanionService.generateDailyReflection({
    userId: USER_A,
    meetingsCompleted: ['Meeting client'],
    goalsReached: ['Devis envoyé'],
    tasksCompleted: ['Relancer Jean'],
    blockers: ['Attente validation'],
    models,
    now,
  });
  assert.match(reflection.summary, /1 réunion/);
  assert.ok(reflection.recommendations.length >= 1);

  const coach = await personalCoachService.generateCoachReport({
    userId: USER_A,
    meetings: [{ status: 'completed', durationMinutes: 56, followUpDone: false }, { status: 'completed', durationMinutes: 56, followUpDone: false }],
    tasks: [{ status: 'todo', priority: 'high' }],
    suggestions: [{ status: 'pending' }],
    models,
    now,
  });
  assert.equal(coach.metrics.avgDurationMinutes, 56);
  assert.equal(coach.metrics.followUpRate, 0);
  assert.ok(coach.metrics.productivityScore <= 100);
  assert.ok(coach.improvements.some((item) => /relancer/i.test(item)));
  assert.ok(coach.improvements.some((item) => /40%/.test(item)));
  assert.equal(coach.cost.guardApplied, true);
  const latest = await personalCoachService.getLatestCoachReport({ userId: USER_A, models });
  assert.ok(latest);
  assert.equal(await personalCoachService.getLatestCoachReport({ userId: USER_B, models }), null);

  assert.throws(
    () => guardPersonalAICost({ operation: 'cost_test', tokensInput: 100000, tokensOutput: 100000, provider: 'openai', model: 'gpt-4o', maxCostUsd: 0.000001 }),
    (error) => error.status === 429 && error.code === 'PERSONAL_AI_COST_LIMIT_EXCEEDED',
  );
  const localCost = guardPersonalAICost({ operation: 'cost_test' });
  assert.equal(localCost.guardApplied, true);
  assert.equal(localCost.estimatedCostUsd, 0);
});

test('Phase 6 — data deletion removes only the user personal layer', async () => {
  const models = createModels();
  await personalMemoryService.createPersonalMemory({ userId: USER_A, input: { title: 'Mémoire A', content: 'Contenu A' }, models });
  await personalMemoryService.createPersonalMemory({ userId: USER_B, input: { title: 'Mémoire B', content: 'Contenu B' }, models });
  await dailyCompanionService.generateDailyPersonalBrief({ userId: USER_A, appointments: [], tasks: [], models });
  await personalSuggestionService.createPersonalSuggestion({ userId: USER_A, input: { type: 'reminder', title: 'Rappel A', message: 'Faire A' }, models });
  await personalCoachService.generateCoachReport({ userId: USER_A, meetings: [], tasks: [], suggestions: [], models });
  await meetingCompanionService.generateMeetingReport({ userId: USER_A, title: 'Meeting A', transcript: 'Je vais envoyer le devis.', models });

  const deleted = await personalAssistantService.deletePersonalData({ userId: USER_A, models });
  assert.ok(deleted.totalDeleted >= 5);
  assert.equal(deleted.externalActionsTriggered, false);
  assert.equal(models.PersonalMemory.docs.filter((row) => row.userId === USER_A).length, 0);
  assert.equal(models.DailyPersonalBrief.docs.filter((row) => row.userId === USER_A).length, 0);
  assert.equal(models.PersonalSuggestion.docs.filter((row) => row.userId === USER_A).length, 0);
  assert.equal(models.PersonalCoachReport.docs.filter((row) => row.userId === USER_A).length, 0);
  assert.equal(models.PersonalMemory.docs.filter((row) => row.userId === USER_B).length, 1);
  const assistantA = await personalAssistantService.getOrCreateAssistant({ userId: USER_A, models });
  assert.ok(assistantA.lastDataDeletedAt);
});

test('Phase 6 — worker prepares brief/preparation once and outbox accepts personal events', async () => {
  const models = createModels();
  const now = new Date('2026-12-18T09:00:00.000Z');
  await personalAssistantService.getOrCreateAssistant({ userId: USER_A, models, now });
  await models.PersonalAppointment.create({
    userId: USER_A,
    title: 'Meeting client',
    startAt: new Date('2026-12-18T09:30:00.000Z'),
    status: 'planned',
  });
  const notifications = [];
  const notifyUser = async (payload) => { notifications.push(payload); return payload; };
  const first = await runPersonalAssistantSweep({ now, models, notifyUser });
  assert.equal(first.checked, 1);
  assert.equal(first.briefs, 1);
  assert.equal(first.preparations, 1);
  assert.ok(first.notifications >= 2);
  assert.ok(notifications.some((item) => item.data.personalSection === 'today'));
  assert.ok(notifications.some((item) => item.data.personalSection === 'meetings'));
  const second = await runPersonalAssistantSweep({ now, models, notifyUser });
  assert.equal(second.briefs, 0);
  assert.equal(second.preparations, 0);

  const event = personalAssistantService.buildPersonalOutboxEvent({
    eventType: 'personal.meeting.prepared',
    aggregateId: 'brief-1',
    userId: USER_A,
    companyId: COMPANY_ID,
    data: { appointmentId: 'appointment-1' },
  });
  assert.equal(event.aggregateType, 'personal_assistant');
  assert.equal(event.payload.actorId, USER_A);
  assert.equal(event.eventType, 'personal.meeting.prepared');
  assert.equal(eventBusService.normalizeEventType('personal.meeting.prepared'), 'personal.meeting.prepared');
  for (const key of [
    'personal.assistant.updated', 'personal.privacy.updated', 'personal.brief.generated',
    'personal.reflection.generated', 'personal.report.generated', 'personal.insight.created',
    'personal.memory.created', 'personal.memory.deleted', 'personal.suggestion.created',
    'personal.suggestion.approved', 'personal.suggestion.rejected', 'personal.coach.generated',
    'personal.search.executed', 'personal.data.deleted',
  ]) {
    assert.equal(eventBusService.normalizeEventType(key), key);
  }
});
