const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const mongoose = require('mongoose');

const MeetingIntelligence = require('../models/MeetingIntelligence');
const MeetingCRMInteraction = require('../models/MeetingCRMInteraction');
const MeetingJob = require('../models/MeetingJob');
const MeetingSession = require('../models/MeetingSession');
const MeetingTranscript = require('../models/MeetingTranscript');
const MeetingSpeaker = require('../models/MeetingSpeaker');
const MeetingParticipant = require('../models/MeetingParticipant');
const MeetingSettings = require('../models/MeetingSettings');
const MeetingMemory = require('../models/MeetingMemory');
const Customer = require('../models/Customer');
const BusinessTask = require('../models/BusinessTask');
const meetingJobService = require('../services/meetingJobService');
const eventBusService = require('../services/eventBusService');
const aiCostGuardService = require('../services/aiCostGuardService');
const aiProviderService = require('../services/ai/aiProviderService');
const aiRequestLogService = require('../services/aiRequestLogService');
const meetingMetricsService = require('../services/meetingMetricsService');
const meetingAnalyticsService = require('../services/meetingAnalyticsService');
const { preprocessTranscript, detectLanguageFromText, cleanSegmentText } = require('../services/meetingIntelligence/preprocessingService');
const { buildUnderstanding, normalizeUnderstanding, detectMeetingType, detectSentiment } = require('../services/meetingIntelligence/meetingUnderstandingService');
const { buildSummaries, normalizeSummaries, SUMMARY_KINDS } = require('../services/meetingIntelligence/meetingSummaryService');
const { extractActions, normalizeActions, resolveDeadline } = require('../services/meetingIntelligence/meetingActionService');
const { extractDecisions, normalizeDecisions } = require('../services/meetingIntelligence/meetingDecisionService');
const { extractRisks, normalizeRisks } = require('../services/meetingIntelligence/meetingRiskService');
const { extractOpportunities, normalizeOpportunities } = require('../services/meetingIntelligence/meetingOpportunityService');
const { buildFollowUpDrafts } = require('../services/meetingIntelligence/meetingFollowUpService');
const { buildCrmProposal, applyCrmProposal } = require('../services/meetingIntelligence/meetingCRMService');
const { buildMemoryEntries, persistMemoryEntries } = require('../services/meetingIntelligence/meetingMemoryBuilder');
const { buildCoach, normalizeCoach } = require('../services/meetingIntelligence/meetingCoachService');
const { buildInsights } = require('../services/meetingIntelligence/meetingInsightService');
const { runIntelligenceAiTask, isCostGuardError } = require('../services/meetingIntelligence/aiIntelligenceService');
const pipeline = require('../services/meetingIntelligence/intelligencePipelineService');
const { handleTranscriptionCompleted, registerIntelligenceEventListeners, resetIntelligenceEventListenersForTests } = require('../services/meetingIntelligence/intelligenceEventListeners');
const { defaultMeetingJobHandler } = require('../workers/meetingJobWorker');
const encryptionService = require('../services/encryptionService');
const meetingMemoryService = require('../services/meetingMemoryService');

const oid = () => new mongoose.Types.ObjectId();
const COMPANY_ID = oid().toString();
const MEETING_ID = oid().toString();
const USER_ID = oid().toString();
const CUSTOMER_ID = oid().toString();
const ENV = { MEETING_ENCRYPTION_KEY: 'a'.repeat(64) };
const NOW = new Date('2026-12-17T10:00:00.000Z');

function richTranscript() {
  return [
    { speakerId: 'speaker_1', startTime: 0, endTime: 8, text: 'euh Bonjour, jean, nous allons signer avec AWS.', confidence: 0.92 },
    { speakerId: 'speaker_1', startTime: 8.5, endTime: 16, text: 'Jean envoie le contrat vendredi. Merci beaucoup, c’est parfait.', confidence: 0.9 },
    { speakerId: 'speaker_2', startTime: 17, endTime: 26, text: 'Marie prépare la présentation demain, c’est urgent.', confidence: 0.88 },
    { speakerId: 'speaker_2', startTime: 27, endTime: 38, text: 'Attention, le budget est un risque majeur et nous sommes en retard.', confidence: 0.9 },
    { speakerId: 'speaker_1', startTime: 39, endTime: 52, text: 'Le client est satisfait, c’est une opportunité de vente et de fidélisation avec 5000 € de budget.', confidence: 0.91 },
    { speakerId: 'speaker_2', startTime: 53, endTime: 64, text: 'Il faut un support juridique car le contrat est un problème juridique.', confidence: 0.87 },
    { speakerId: 'speaker_1', startTime: 65, endTime: 76, text: 'Je préfère un suivi par email. Il est obligatoire de respecter le RGPD.', confidence: 0.9 },
  ];
}

function richContext(overrides = {}) {
  return {
    companyId: COMPANY_ID,
    plan: 'pro',
    session: {
      _id: MEETING_ID,
      companyId: COMPANY_ID,
      ownerId: USER_ID,
      title: 'Réunion commerciale AWS',
      kind: 'call',
      status: 'completed',
      language: 'fr',
      objectives: 'Finaliser la signature du contrat AWS.',
      customerId: CUSTOMER_ID,
      participants: [],
      traceId: 'trace-phase25',
    },
    transcript: {
      _id: oid().toString(),
      meetingId: MEETING_ID,
      recordingId: oid().toString(),
      language: 'fr',
      segments: richTranscript(),
    },
    hasTranscript: true,
    speakers: [
      { speakerId: 'speaker_1', displayName: 'Jean' },
      { speakerId: 'speaker_2', displayName: 'Marie' },
    ],
    participants: [
      { participantKey: 'p1', name: 'Jean' },
      { participantKey: 'p2', name: 'Marie' },
    ],
    settings: { provider: 'openai', model: 'gpt-4o-mini', maxTokens: 1200 },
    customer: { _id: CUSTOMER_ID, name: 'ACME', email: 'contact@acme.test', phone: '+33123456789', tags: ['client'], notes: '' },
    env: ENV,
    now: NOW,
    ...overrides,
  };
}

function fakeIntelligence(overrides = {}) {
  return {
    _id: oid(),
    companyId: COMPANY_ID,
    meetingId: MEETING_ID,
    customerId: null,
    sourceTranscriptId: null,
    sourceRecordingId: null,
    status: 'pending',
    language: 'fr',
    preprocessing: {},
    understanding: {},
    summaries: {},
    actions: [],
    decisions: [],
    risks: [],
    opportunities: [],
    followUps: {},
    crm: {},
    coach: {},
    insights: {},
    memoryIds: [],
    stages: {},
    eventsSent: [],
    generatedAt: null,
    completedAt: null,
    errorMessage: '',
    markModified() {},
    async save() { this.savedCount = (this.savedCount || 0) + 1; return this; },
    ...overrides,
  };
}

function mockDisabledAi(t) {
  t.mock.method(aiCostGuardService, 'blockExpensiveOperation', async () => ({
    allowed: true,
    estimatedCostUsd: 0.0002,
    estimate: { totalCostUsd: 0.0002 },
  }));
  t.mock.method(aiProviderService, 'resolveMeetingAiConfig', () => ({ provider: 'openai', model: 'gpt-4o-mini', maxTokens: 1200 }));
  const executeTask = t.mock.method(aiProviderService, 'executeTask', async () => {
    const error = new Error('AI provider disabled');
    error.code = 'AI_PROVIDER_UNAVAILABLE';
    throw error;
  });
  t.mock.method(aiRequestLogService, 'recordAIRequest', async () => ({}));
  t.mock.method(meetingMetricsService, 'recordAIMetric', async () => ({}));
  t.mock.method(meetingAnalyticsService, 'recordMeetingAnalytics', async () => ({}));
  return executeTask;
}

function outboxMock(t) {
  const events = [];
  const outboxService = {
    async createEvent(event) {
      events.push(event);
      return { _id: oid(), ...event };
    },
  };
  return { events, outboxService };
}

// ---------------------------------------------------------------------------
// Audit / architecture / events / jobs
// ---------------------------------------------------------------------------

test('Phase 2.5 models, jobs, events and audit whitelists are registered', async () => {
  const intelIndexes = MeetingIntelligence.schema.indexes();
  assert.ok(intelIndexes.some(([fields, options]) => fields.companyId === 1 && fields.meetingId === 1 && options.unique === true));
  const crmIndexes = MeetingCRMInteraction.schema.indexes();
  assert.ok(crmIndexes.some(([fields, options]) => fields.companyId === 1 && fields.interactionKey === 1 && options.unique === true));

  const jobTypes = MeetingJob.schema.path('type').enumValues;
  for (const type of ['ACTION_EXTRACTION', 'DECISION_EXTRACTION', 'RISK_ANALYSIS', 'OPPORTUNITY_ANALYSIS', 'CRM_UPDATE', 'MEETING_COACH']) {
    assert.ok(jobTypes.includes(type), `missing job type ${type}`);
    assert.ok(meetingJobService.JOB_TYPES.includes(type), `missing service job type ${type}`);
  }
  for (const type of ['SUMMARY_GENERATION', 'MEMORY_UPDATE']) {
    assert.ok(jobTypes.includes(type));
    assert.ok(pipeline.STAGE_JOB_TYPES.includes(type));
  }
  assert.equal(pipeline.STAGE_JOB_TYPES.length, 8);

  const events = [
    'meeting.summary.ready',
    'meeting.actions.generated',
    'meeting.decisions.generated',
    'meeting.risks.detected',
    'meeting.opportunities.detected',
    'meeting.memory.updated',
    'meeting.crm.updated',
    'meeting.coach.ready',
  ];
  for (const type of events) {
    assert.equal(eventBusService.normalizeEventType(type), type);
    const event = eventBusService.publishMeetingEvent(type, { companyId: COMPANY_ID, meetingId: MEETING_ID, payload: { ok: true } }, { persist: false });
    assert.equal(event.type, type);
  }
  assert.throws(() => eventBusService.publishMeetingEvent('meeting.unknown.event', {}, { persist: false }), { code: 'INVALID_MEETING_EVENT' });

  const auditSource = await fs.readFile(path.join(__dirname, '..', 'services', 'auditLogService.js'), 'utf8');
  for (const token of ['meeting_intelligence.run', 'meeting_crm.apply', 'meeting_crm.reject', 'meeting_intelligence', 'meeting_crm_interaction']) {
    assert.ok(auditSource.includes(token), `audit whitelist missing ${token}`);
  }
  const serverSource = await fs.readFile(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(serverSource.includes('registerIntelligenceEventListeners()'));
  assert.ok(serverSource.includes('meetingWorkerManager.startWorkers({ autoRegisterDefaults: true })'));
});

test('No intelligence service calls AI providers directly', async () => {
  const dir = path.join(__dirname, '..', 'services', 'meetingIntelligence');
  const files = (await fs.readdir(dir)).filter((file) => file.endsWith('.js'));
  assert.ok(files.length >= 12);
  for (const file of files) {
    const source = await fs.readFile(path.join(dir, file), 'utf8');
    assert.doesNotMatch(source, /api\.openai\.com|generativelanguage\.googleapis|api\.anthropic\.com|api\.deepseek\.com/, `${file} contains a direct provider endpoint`);
    assert.doesNotMatch(source, /\bfetch\s*\(/, `${file} contains a direct fetch call`);
    if (file !== 'aiIntelligenceService.js') {
      assert.doesNotMatch(source, /aiProviderService\.executeTask/, `${file} bypasses aiIntelligenceService`);
    }
  }
  const aiSource = await fs.readFile(path.join(dir, 'aiIntelligenceService.js'), 'utf8');
  assert.ok(aiSource.includes('aiCostGuardService.blockExpensiveOperation'));
  assert.ok(aiSource.includes('aiProviderService.executeTask'));
  assert.ok(aiSource.includes('aiRequestLogService.recordAIRequest'));
  assert.ok(aiSource.includes('meetingMetricsService.recordAIMetric'));
});

// ---------------------------------------------------------------------------
// Phase A - Preprocessing
// ---------------------------------------------------------------------------

test('Preprocessing cleans, merges, attributes speakers, detects language/topics and never mutates the original transcript', () => {
  const segments = [
    { speakerId: 'speaker_1', startTime: 0, endTime: 4, text: 'euh bonjour  jean ,  hum on commence' },
    { speakerId: 'speaker_1', startTime: 4.4, endTime: 8, text: 'le projet avance bien' },
    { speakerId: 'speaker_2', startTime: 40, endTime: 46, text: 'the client budget is ready for the new contract' },
    { speakerId: 'speaker_2', startTime: 47, endTime: 50, text: 'we will sign tomorrow' },
  ];
  const original = JSON.parse(JSON.stringify(segments));
  const result = preprocessTranscript({
    segments,
    speakers: [
      { speakerId: 'speaker_1', displayName: 'Jean', participantKey: 'p1' },
      { speakerId: 'speaker_2', displayName: 'Speaker 2', participantKey: 'p2' },
    ],
    participants: [{ participantKey: 'p1', name: 'Jean' }, { participantKey: 'p2', name: 'Marie' }],
    language: 'fr',
    now: NOW,
  });
  assert.deepEqual(segments, original, 'original transcript segments must not be mutated');
  assert.equal(result.originalSegmentCount, 4);
  assert.ok(result.segmentsMerged >= 1);
  assert.ok(result.noiseRemoved >= 2);
  assert.equal(result.segments[0].speakerName, 'Jean');
  assert.ok(result.segments.some((segment) => segment.speakerName === 'Marie'));
  assert.ok(result.cleanedText.includes('Jean'));
  assert.ok(!/\beuh\b|\bhum\b/i.test(result.cleanedText));
  assert.ok(/^[A-Z]/.test(result.cleanedText));
  assert.equal(result.language, 'en');
  assert.ok(Array.isArray(result.topics));
  assert.ok(result.topics.length >= 1);
  assert.ok(result.topics[0].title.length > 0);
  assert.ok(result.wordCount > 10);
  assert.equal(cleanSegmentText('euh  hello ,world').text, 'Hello, world.');
  assert.equal(detectLanguageFromText('the client and the project decision', 'fr'), 'en');
});

// ---------------------------------------------------------------------------
// Phase B - Understanding
// ---------------------------------------------------------------------------

test('Meeting understanding detects meeting type, sentiment, urgency, objective, outcome and confidence', () => {
  const preprocessing = preprocessTranscript({ segments: richTranscript(), language: 'fr', now: NOW });
  const understanding = buildUnderstanding({
    preprocessing,
    session: { title: 'Réunion commerciale AWS', objectives: 'Finaliser la signature du contrat AWS.' },
    now: NOW,
  });
  assert.equal(understanding.meetingType, 'commercial');
  assert.ok(understanding.mainTopic.length > 0);
  assert.equal(understanding.objective, 'Finaliser la signature du contrat AWS.');
  assert.ok(understanding.outcome.length > 0);
  assert.ok(understanding.confidence >= 0 && understanding.confidence <= 1);
  assert.equal(understanding.sentiment, 'positive');
  assert.ok(['low', 'medium', 'high'].includes(understanding.urgency));
  assert.ok(understanding.keywords.length > 0);
  assert.equal(understanding.generatedAt, NOW.toISOString());

  assert.equal(detectMeetingType('Le patient a un symptôme, ordonnance et traitement'), 'medical');
  assert.equal(detectMeetingType('Entretien avec un candidat pour un poste, CV et expérience'), 'recrutement');
  assert.equal(detectMeetingType('Un ticket bug et une panne assistance'), 'support');
  assert.equal(detectMeetingType('Clause juridique, avocat et conformité RGPD'), 'juridique');
  assert.equal(detectMeetingType('Sprint projet, livrable et planning'), 'projet');
  assert.equal(detectMeetingType('bonjour tout le monde'), 'autre');
  assert.equal(detectSentiment('Ce problème est un échec, nous sommes mécontents').sentiment, 'negative');
  assert.equal(detectSentiment('Merci, parfait, très satisfait').sentiment, 'positive');
  assert.equal(detectSentiment('Nous parlons du dossier').sentiment, 'neutral');

  const normalized = normalizeUnderstanding({ meetingType: 'inconnu', confidence: 4, urgency: 'high' }, understanding);
  assert.equal(normalized.meetingType, understanding.meetingType);
  assert.equal(normalized.confidence, 1);
  assert.equal(normalized.urgency, 'high');
});

// ---------------------------------------------------------------------------
// Phase C - Smart summaries
// ---------------------------------------------------------------------------

test('Smart summaries produce all seven tailored summaries and normalize AI values', () => {
  const preprocessing = preprocessTranscript({ segments: richTranscript(), language: 'fr', now: NOW });
  const understanding = buildUnderstanding({ preprocessing, session: { title: 'Réunion AWS' }, now: NOW });
  const summaries = buildSummaries({ preprocessing, understanding, session: { title: 'Réunion AWS' } });
  assert.deepEqual(Object.keys(summaries).sort(), [...SUMMARY_KINDS].sort());
  for (const kind of SUMMARY_KINDS) {
    assert.ok(summaries[kind] && summaries[kind].length > 5, `summary ${kind} is empty`);
  }
  assert.ok(summaries.quick.length <= 500);
  assert.ok(summaries.chronological.includes('['));
  assert.match(summaries.sales, /client|contrat|vente|budget|signature/i);
  assert.match(summaries.technical, /Aucun détail technique|RGPD|contrat|AWS/i);
  assert.ok(summaries.detailed.length >= summaries.executive.length);

  const ai = normalizeSummaries({ executive: 'Résumé IA exécutif', summaries: { quick: 'Rapide IA' } }, summaries);
  assert.equal(ai.executive, 'Résumé IA exécutif');
  assert.equal(ai.quick, 'Rapide IA');
  assert.equal(ai.detailed, summaries.detailed);
  assert.equal(normalizeSummaries(null, summaries).client, summaries.client);
});

// ---------------------------------------------------------------------------
// Phase D/E/F/G - Extraction
// ---------------------------------------------------------------------------

test('Action extraction identifies task, owner, deadline, priority, status and confidence', () => {
  const preprocessing = preprocessTranscript({ segments: richTranscript(), language: 'fr', now: NOW });
  const actions = extractActions({
    preprocessing,
    session: { title: 'Réunion AWS' },
    speakers: [{ displayName: 'Jean' }, { displayName: 'Marie' }],
    participants: [{ name: 'Jean' }, { name: 'Marie' }],
    now: NOW,
  });
  assert.ok(actions.length >= 1);
  const sendContract = actions.find((action) => /contrat/i.test(action.task));
  assert.ok(sendContract, 'contract action should be extracted');
  assert.equal(sendContract.owner, 'Jean');
  assert.equal(sendContract.deadline, 'vendredi');
  assert.ok(sendContract.dueAt instanceof Date);
  assert.equal(sendContract.status, 'todo');
  assert.ok(sendContract.confidence >= 0.5 && sendContract.confidence <= 1);

  const urgent = actions.find((action) => /présentation/i.test(action.task));
  assert.ok(urgent);
  assert.equal(urgent.owner, 'Marie');
  assert.equal(urgent.deadline, 'demain');
  assert.equal(urgent.priority, 'urgent');

  const deadline = resolveDeadline('à faire avant le 24/12', NOW);
  assert.ok(deadline.dueAt instanceof Date);
  assert.equal(deadline.deadline, '24/12');

  const direct = extractActions({
    preprocessing: { cleanedText: 'Jean envoie le contrat vendredi.' },
    speakers: [], participants: [{ name: 'Jean' }], now: NOW,
  });
  assert.equal(direct[0].owner, 'Jean');
  assert.match(direct[0].task, /Envoie le contrat/i);
  assert.ok(direct[0].confidence > 0.6);

  const duplicates = normalizeActions(
    [{ task: 'Envoyer contrat', owner: 'Jean', confidence: 2 }, { task: 'envoyer contrat', owner: 'Jean' }],
    [],
    { now: NOW }
  );
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].confidence, 1);
});

test('Decision extraction detects decisions with confidence, date and participants', () => {
  const preprocessing = preprocessTranscript({ segments: richTranscript(), language: 'fr', now: NOW });
  const decisions = extractDecisions({
    preprocessing,
    session: { title: 'Réunion AWS' },
    speakers: [{ displayName: 'Jean' }, { displayName: 'Marie' }],
    participants: [{ name: 'Jean' }, { name: 'Marie' }],
    now: NOW,
  });
  const decision = decisions.find((item) => /signer avec AWS/i.test(item.decision));
  assert.ok(decision, 'AWS decision should be extracted');
  assert.equal(decision.decision, 'Signer avec AWS');
  assert.ok(decision.date instanceof Date);
  assert.ok(decision.confidence >= 0.7);
  assert.ok(Array.isArray(decision.participants));

  const direct = extractDecisions({
    preprocessing: { cleanedText: 'Jean: Nous allons signer avec AWS.' },
    speakers: [{ displayName: 'Jean' }], participants: [{ name: 'Jean' }], now: NOW,
  });
  assert.equal(direct[0].decision, 'Signer avec AWS');
  assert.ok(direct[0].participants.includes('Jean'));

  const normalized = normalizeDecisions(
    { decisions: [{ decision: 'Signer avec AWS', confidence: 0.9 }, { decision: 'signer avec aws', confidence: 0.8 }] },
    [],
    { now: NOW }
  );
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].confidence, 0.9);
});

test('Risk detection covers all eight categories with severity, impact and confidence', () => {
  const text = [
    'Le budget risque un dépassement.',
    'Nous sommes en retard sur le délai.',
    'Il y a un conflit et un désaccord dans l’équipe.',
    'Un problème juridique avec avocat et clause de conformité.',
    'Le client est insatisfait et a fait une plainte.',
    'Un bug critique bloque le serveur, incident technique.',
    'Nous dépendons d’un fournisseur externe sous-traitant.',
    'La trésorerie et les impayés créent un risque financier.',
  ].join(' ');
  const preprocessing = preprocessTranscript({ segments: [{ speakerId: 's', startTime: 0, endTime: 30, text }], language: 'fr', now: NOW });
  const risks = extractRisks({ preprocessing });
  const categories = new Set(risks.map((risk) => risk.category));
  for (const category of ['budget', 'retard', 'conflit', 'juridique', 'insatisfaction_client', 'blocage_technique', 'dependance', 'risque_financier']) {
    assert.ok(categories.has(category), `missing risk category ${category}`);
  }
  for (const risk of risks) {
    assert.ok(['low', 'medium', 'high', 'critical'].includes(risk.severity));
    assert.ok(risk.impact.length > 0);
    assert.ok(risk.confidence >= 0 && risk.confidence <= 1);
    assert.ok(risk.riskId.startsWith('rsk_'));
  }
  const normalized = normalizeRisks({ risks: [{ category: 'juridique', description: 'Clause risquée', severity: 'critical' }, { category: 'juridique', description: 'clause risquée' }] }, []);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].severity, 'critical');
});

test('Opportunity detection covers seven opportunity types and normalizes values', () => {
  const text = [
    'Le client veut acheter et signer un devis de 5000 €.',
    'Nous pouvons proposer une option supplémentaire en upsell.',
    'Un partenariat avec un revendeur est possible.',
    'Un nouveau projet pour la prochaine phase arrive.',
    'Le client satisfait est prêt pour le renouvellement et la fidélisation.',
    'Il peut faire une recommandation et un témoignage.',
    'Une expansion sur le nouveau marché international est envisagée.',
  ].join(' ');
  const preprocessing = preprocessTranscript({ segments: [{ speakerId: 's', startTime: 0, endTime: 30, text }], language: 'fr', now: NOW });
  const opportunities = extractOpportunities({ preprocessing });
  const types = new Set(opportunities.map((item) => item.type));
  for (const type of ['vente', 'upsell', 'partenariat', 'nouveau_projet', 'fidelisation', 'recommandation', 'expansion']) {
    assert.ok(types.has(type), `missing opportunity type ${type}`);
  }
  assert.ok(opportunities.some((item) => item.potentialValue.includes('5000')));
  for (const item of opportunities) {
    assert.ok(item.opportunityId.startsWith('opp_'));
    assert.ok(item.confidence >= 0 && item.confidence <= 1);
  }
  const normalized = normalizeOpportunities({ opportunities: [{ type: 'fidélisation', description: 'Renouveler le client' }, { type: 'fidelisation', description: 'renouveler le client' }] }, []);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].type, 'fidelisation');
});

// ---------------------------------------------------------------------------
// Phase H/I/J/K/L - Follow-up, CRM, memory, coach, analytics
// ---------------------------------------------------------------------------

test('Follow-up generator produces validated drafts only with email, SMS, notification, reminder, next meeting and checklist', () => {
  const followUps = buildFollowUpDrafts({
    meeting: { title: 'Réunion AWS', customerName: 'ACME' },
    customer: { name: 'ACME', email: 'contact@acme.test', phone: '+33123456789' },
    understanding: { mainTopic: 'Signature AWS', objective: 'Signer', outcome: 'Accord obtenu', meetingType: 'commercial' },
    summaries: { quick: 'Le client valide le contrat AWS.', executive: 'Résumé détaillé de la réunion AWS.' },
    actions: [{ task: 'Envoyer le contrat', owner: 'Jean', deadline: 'vendredi' }],
    decisions: [{ decision: 'Signer avec AWS' }],
    risks: [{ description: 'Budget serré' }],
    opportunities: [{ description: 'Extension possible', type: 'upgrade' }],
    language: 'fr',
    now: NOW,
  });
  assert.equal(followUps.validated, false);
  assert.equal(followUps.requiresValidation, true);
  assert.equal(followUps.autoSend, false);
  assert.equal(followUps.email.draft, true);
  assert.equal(followUps.email.status, 'draft');
  assert.ok(followUps.email.subject.includes('Réunion AWS'));
  assert.ok(followUps.email.body.includes('Signer avec AWS'));
  assert.ok(followUps.email.body.includes('Envoyer le contrat'));
  assert.ok(followUps.sms.body.length <= 320);
  assert.equal(followUps.sms.status, 'draft');
  assert.equal(followUps.notification.draft, true);
  assert.equal(followUps.reminder.draft, true);
  assert.ok(followUps.nextMeeting.agenda.length >= 2);
  assert.ok(followUps.nextMeeting.suggestedAt);
  assert.ok(followUps.checklist.length >= 1);
  assert.ok(followUps.checklist.every((item) => item.done === false));
});

test('CRM proposal proposes before applying and applies idempotently with customer, tasks and interactions', async (t) => {
  const meeting = { _id: MEETING_ID, companyId: COMPANY_ID, ownerId: USER_ID, title: 'Réunion AWS', customerId: CUSTOMER_ID };
  const proposal = buildCrmProposal({
    meeting,
    customer: { _id: CUSTOMER_ID, name: 'ACME', email: 'contact@acme.test', tags: ['client'], notes: 'Note existante' },
    understanding: { mainTopic: 'Signature AWS', meetingType: 'commercial', keywords: ['aws', 'contrat'] },
    summaries: { executive: 'Le client valide le contrat AWS.' },
    actions: [{ actionId: 'act_1', task: 'Envoyer le contrat', owner: 'Jean', priority: 'high', status: 'todo', confidence: 0.9 }],
    decisions: [{ decisionId: 'dec_1', decision: 'Signer avec AWS' }],
    opportunities: [{ opportunityId: 'opp_1', type: 'vente', description: 'Extension', confidence: 0.8 }],
    risks: [{ riskId: 'rsk_1', category: 'budget', severity: 'high', description: 'Budget serré' }],
    now: NOW,
  });
  assert.equal(proposal.status, 'proposed');
  assert.equal(proposal.autoApplied, false);
  assert.equal(proposal.customerId, CUSTOMER_ID);
  assert.equal(proposal.tasks.length, 1);
  assert.equal(proposal.opportunities.length, 1);
  assert.ok(proposal.interactions.length >= 2);
  assert.ok(proposal.changes.some((change) => change.field === 'tags'));
  const newCustomerProposal = buildCrmProposal({ meeting: { title: 'Nouveau' }, understanding: { mainTopic: 'Nouveau' }, now: NOW });
  assert.equal(newCustomerProposal.createCustomer, true);
  assert.equal(newCustomerProposal.customerUpdates.createNew, true);

  // Apply with in-memory fake models.
  const existingInteractions = new Map();
  const existingTasks = new Map();
  const savedCustomer = { _id: CUSTOMER_ID, companyId: COMPANY_ID, name: 'ACME', email: 'contact@acme.test', phone: '', tags: ['client'], notes: 'Note existante', saveCount: 0, async save() { this.saveCount += 1; return this; } };
  const intel = fakeIntelligence({ customerId: CUSTOMER_ID, crm: { proposal, status: 'proposed' } });

  let intelligenceFilter = null;
  t.mock.method(MeetingIntelligence, 'findOne', async (filter) => { intelligenceFilter = filter; return intel; });
  t.mock.method(MeetingSession, 'findOne', () => ({ lean: async () => meeting }));
  t.mock.method(Customer, 'findOne', async () => savedCustomer);
  t.mock.method(MeetingCRMInteraction, 'findOne', async (filter) => existingInteractions.get(filter.interactionKey) || null);
  t.mock.method(MeetingCRMInteraction, 'create', async ([doc]) => {
    const created = { _id: oid(), ...doc };
    existingInteractions.set(doc.interactionKey, created);
    return [created];
  });
  t.mock.method(MeetingCRMInteraction, 'findOneAndUpdate', async (filter, update) => {
    if (existingInteractions.has(filter.interactionKey)) return existingInteractions.get(filter.interactionKey);
    const created = { _id: oid(), ...(update.$setOnInsert || {}) };
    existingInteractions.set(filter.interactionKey, created);
    return created;
  });
  const taskCreate = t.mock.method(BusinessTask, 'create', async ([doc]) => {
    const created = { _id: oid(), ...doc };
    existingTasks.set(String(created._id), created);
    return [created];
  });
  t.mock.method(BusinessTask, 'findOne', (filter) => ({ lean: async () => existingTasks.get(String(filter._id)) || null }));

  const first = await applyCrmProposal({ companyId: COMPANY_ID, meetingId: MEETING_ID, proposal, actorId: USER_ID, autoApplied: false, now: NOW });
  assert.equal(intelligenceFilter.companyId, COMPANY_ID);
  assert.equal(intelligenceFilter.meetingId, MEETING_ID);
  assert.equal(first.status, 'applied');
  assert.equal(first.customerUpdated, true);
  assert.equal(first.tasksCreated.length, 1);
  assert.equal(first.tasksExisting.length, 0);
  assert.ok(first.interactions.length >= 2);
  assert.equal(savedCustomer.saveCount, 1);
  assert.equal(taskCreate.mock.callCount(), 1);
  assert.equal(intel.crm.status, 'applied');
  assert.equal(intel.crm.autoApplied, false);
  assert.equal(proposal.autoApplied, false, 'proposal object must not be mutated');

  // Re-apply with the stored applied proposal: no new task, no duplicate interaction.
  const beforeInteractions = existingInteractions.size;
  const second = await applyCrmProposal({ companyId: COMPANY_ID, meetingId: MEETING_ID, actorId: USER_ID, autoApplied: false, now: NOW });
  assert.equal(second.tasksCreated.length, 0);
  assert.equal(second.tasksExisting.length, 1);
  assert.equal(taskCreate.mock.callCount(), 1);
  assert.equal(existingInteractions.size, beforeInteractions);
  assert.equal(second.interactions.length, first.interactions.length);
});

test('Memory builder enriches client memory without touching the transcript and encrypts persisted entries', async () => {
  const preprocessing = preprocessTranscript({ segments: richTranscript(), language: 'fr', now: NOW });
  const understanding = buildUnderstanding({ preprocessing, session: { title: 'Réunion AWS' }, now: NOW });
  const summaries = buildSummaries({ preprocessing, understanding, session: { title: 'Réunion AWS' } });
  const actions = extractActions({ preprocessing, participants: [{ name: 'Jean' }, { name: 'Marie' }], now: NOW });
  const decisions = extractDecisions({ preprocessing, speakers: [{ displayName: 'Jean' }], now: NOW });
  const risks = extractRisks({ preprocessing });
  const opportunities = extractOpportunities({ preprocessing });
  const original = JSON.stringify(preprocessing);

  const entries = buildMemoryEntries({
    companyId: COMPANY_ID,
    meetingId: MEETING_ID,
    customerId: CUSTOMER_ID,
    meeting: { title: 'Réunion AWS' },
    understanding,
    preprocessing,
    summaries,
    actions,
    decisions,
    risks,
    opportunities,
    participants: [{ name: 'Jean' }, { name: 'Marie' }],
    now: NOW,
  });
  assert.equal(JSON.stringify(preprocessing), original, 'preprocessing must not be mutated');
  const tags = new Set(entries.flatMap((entry) => entry.tags || []));
  assert.ok(tags.has('historique'));
  assert.ok(tags.has('preference'));
  assert.ok(tags.has('contrainte'));
  assert.ok(tags.has('decision'));
  assert.ok(tags.has('promesse'));
  assert.ok(tags.has('sujet_recurrent'));
  assert.ok(entries.some((entry) => entry.kind === 'summary'));
  assert.ok(entries.some((entry) => entry.kind === 'decision'));
  assert.ok(entries.some((entry) => entry.kind === 'preference'));
  assert.ok(entries.some((entry) => entry.kind === 'task'));

  // Fake persisted collection implementing contentHash dedupe.
  const stored = [];
  const fakeMemoryModel = {
    async findOne(filter) {
      return stored.find((item) => item.companyId === filter.companyId && item.meetingId === String(filter.meetingId) && item.contentHash === filter.contentHash) || null;
    },
    async create(doc) {
      const record = { _id: oid(), ...doc };
      stored.push(record);
      return record;
    },
  };
  const first = await persistMemoryEntries({ entries, companyId: COMPANY_ID, meetingId: MEETING_ID, customerId: CUSTOMER_ID, env: ENV, models: { MeetingMemory: fakeMemoryModel } });
  assert.equal(first.encrypted, true);
  assert.equal(first.created.length, entries.length);
  assert.equal(first.ids.length, entries.length);
  assert.ok(stored.every((item) => item.encrypted === true));
  assert.ok(stored.every((item) => item.content.startsWith('goonenc:v1:')));
  const firstStored = stored.find((item) => item.kind === 'summary');
  const decrypted = encryptionService.decrypt(firstStored.content, { env: ENV });
  assert.ok(decrypted.length > 5);
  const decryptedEntry = meetingMemoryService.decryptMeetingMemoryEntry(firstStored, { env: ENV });
  assert.equal(decryptedEntry.content, decrypted);
  assert.equal(decryptedEntry.encrypted, false);

  // Replay: same content hashes must not create duplicates.
  const second = await persistMemoryEntries({ entries, companyId: COMPANY_ID, meetingId: MEETING_ID, customerId: CUSTOMER_ID, env: ENV, models: { MeetingMemory: fakeMemoryModel } });
  assert.equal(second.created.length, 0);
  assert.equal(second.existing.length, entries.length);
  assert.equal(stored.length, entries.length);
});

test('AI Coach formulates every finding as a suggestion, never a certainty', () => {
  const preprocessing = preprocessTranscript({ segments: richTranscript(), language: 'fr', now: NOW });
  const understanding = buildUnderstanding({ preprocessing, session: { title: 'Réunion AWS' }, now: NOW });
  const insights = buildInsights({
    preprocessing,
    understanding,
    actions: [{ actionId: 'a', task: 'Envoyer', owner: '', deadline: '', confidence: 0.6 }],
    decisions: [],
    risks: [{ riskId: 'r', description: 'Budget', severity: 'high' }],
    opportunities: [{ opportunityId: 'o', description: 'Vente', type: 'vente' }],
    now: NOW,
  });
  const coach = buildCoach({
    understanding: { ...understanding, meetingType: 'commercial', sentiment: 'neutral', urgency: 'high' },
    summaries: { quick: 'Résumé' },
    actions: [{ actionId: 'a', task: 'Envoyer', owner: '', deadline: '', confidence: 0.6 }],
    decisions: [],
    risks: [{ riskId: 'r', description: 'Budget serré', severity: 'high', description: 'Budget serré' }],
    opportunities: [{ opportunityId: 'o', description: 'Vente', type: 'vente' }],
    insights,
    preprocessing,
    now: NOW,
  });
  assert.equal(coach.certainty, 'suggestion');
  assert.ok(coach.disclaimer.length > 10);
  assert.ok(coach.summary.startsWith('Suggestion'));
  for (const key of ['strengths', 'mistakes', 'improvements', 'missedObjections', 'questionsToAsk', 'recommendations']) {
    assert.ok(Array.isArray(coach[key]), `${key} must be an array`);
    assert.ok(coach[key].length <= 8);
  }
  const allItems = [...coach.strengths, ...coach.mistakes, ...coach.improvements, ...coach.missedObjections, ...coach.questionsToAsk, ...coach.recommendations];
  assert.ok(allItems.length > 0);
  for (const item of allItems) {
    assert.match(item, /^(Suggestion|Vous pourriez|Tu pourrais|Il pourrait|Peut-être|Essayez)/i, `not phrased as suggestion: ${item}`);
  }
  assert.ok(coach.missedObjections.some((item) => /budget|délai|concurrence/i.test(item)));
  assert.ok(coach.mistakes.some((item) => /responsable|échéance/i.test(item)));

  const normalized = normalizeCoach({ mistakes: ['Il faut nommer un responsable'], strengths: ['Bonne dynamique'] }, coach);
  assert.ok(normalized.mistakes[0].startsWith('Suggestion'));
  assert.ok(normalized.strengths[0].startsWith('Suggestion'));
});

test('Meeting insights compute speaking time, participation, speaking rate, topics and a bounded score', () => {
  const preprocessing = preprocessTranscript({ segments: richTranscript(), language: 'fr', now: NOW });
  const understanding = buildUnderstanding({ preprocessing, session: { title: 'Réunion AWS' }, now: NOW });
  const actions = extractActions({ preprocessing, participants: [{ name: 'Jean' }, { name: 'Marie' }], now: NOW });
  const decisions = extractDecisions({ preprocessing, now: NOW });
  const risks = extractRisks({ preprocessing });
  const opportunities = extractOpportunities({ preprocessing });
  const insights = buildInsights({ preprocessing, understanding, actions, decisions, risks, opportunities, now: NOW });
  assert.ok(insights.durationSec > 60);
  assert.equal(insights.decisionsCount, decisions.length);
  assert.equal(insights.actionsCount, actions.length);
  assert.equal(insights.risksCount, risks.length);
  assert.equal(insights.opportunitiesCount, opportunities.length);
  assert.equal(insights.speakingTime.length, 2);
  const totalPercentage = insights.speakingTime.reduce((sum, item) => sum + item.percentage, 0);
  assert.ok(Math.abs(totalPercentage - 100) <= 0.3);
  for (const speaker of insights.speakingTime) {
    assert.ok(speaker.talkTimeSec > 0);
    assert.ok(speaker.wordCount > 0);
    assert.ok(speaker.speakingRateWpm > 0);
  }
  assert.ok(insights.speakingRateWpm > 0);
  assert.ok(['faible', 'moyenne', 'élevée'].includes(insights.participationLevel));
  assert.ok(insights.topics.length >= 1);
  assert.ok(insights.meetingScore >= 0 && insights.meetingScore <= 100);
  assert.equal(insights.generatedAt, NOW.toISOString());
});

// ---------------------------------------------------------------------------
// AI provider service integration, cost guard and logging
// ---------------------------------------------------------------------------

test('Intelligence AI calls go through cost guard, provider service, request logs, metrics and analytics', async (t) => {
  const guard = t.mock.method(aiCostGuardService, 'blockExpensiveOperation', async () => ({
    allowed: true,
    estimatedCostUsd: 0.00123,
    estimate: { totalCostUsd: 0.00123 },
  }));
  t.mock.method(aiProviderService, 'resolveMeetingAiConfig', () => ({ provider: 'openai', model: 'gpt-4o-mini', maxTokens: 800 }));
  const execute = t.mock.method(aiProviderService, 'executeTask', async () => ({
    task: 'analysis',
    provider: 'openai',
    model: 'gpt-4o-mini',
    role: 'primary',
    result: '```json\n{"risks":[{"category":"budget","description":"Budget serré","confidence":0.8}]}\n```',
    attempts: 1,
    failures: [],
  }));
  const logs = [];
  const metrics = [];
  t.mock.method(aiRequestLogService, 'recordAIRequest', async (input) => { logs.push(input); return {}; });
  t.mock.method(meetingMetricsService, 'recordAIMetric', async (input) => { metrics.push(input); return {}; });
  const analytics = [];
  t.mock.method(meetingAnalyticsService, 'recordMeetingAnalytics', async (input) => { analytics.push(input); return {}; });

  const result = await runIntelligenceAiTask({
    task: 'analysis',
    operation: 'risk_analysis',
    input: { transcript: 'Budget serré' },
    settings: { provider: 'openai', model: 'gpt-4o-mini' },
    companyId: COMPANY_ID,
    meetingId: MEETING_ID,
    userId: USER_ID,
    plan: 'pro',
    now: NOW,
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.risks[0].category, 'budget');
  assert.equal(result.provider, 'openai');
  assert.equal(guard.mock.callCount(), 1);
  assert.equal(execute.mock.callCount(), 1);
  const guardCall = guard.mock.calls[0].arguments[0];
  assert.equal(guardCall.companyId, COMPANY_ID);
  assert.equal(guardCall.operation, 'analysis', 'operations are mapped to supported metric operations');
  assert.equal(guardCall.provider, 'openai');
  assert.equal(logs.length, 1);
  assert.equal(logs[0].status, 'success');
  assert.equal(logs[0].operation, 'analysis');
  assert.equal(logs[0].cost, 0.00123);
  assert.equal(metrics[0].success, true);
  assert.equal(metrics[0].operation, 'analysis');
  assert.equal(analytics[0].aiCostUsd, 0.00123);
});

test('Cost guard blocks intelligence AI calls before provider execution and the error is recognized', async (t) => {
  const guardError = new Error('Quota IA dépassé');
  guardError.code = 'AI_USAGE_LIMIT_EXCEEDED';
  guardError.status = 403;
  t.mock.method(aiCostGuardService, 'blockExpensiveOperation', async () => { throw guardError; });
  t.mock.method(aiProviderService, 'resolveMeetingAiConfig', () => ({ provider: 'openai', model: 'gpt-4o-mini', maxTokens: 800 }));
  const execute = t.mock.method(aiProviderService, 'executeTask', async () => ({ result: '{}' }));
  const logs = [];
  const metrics = [];
  t.mock.method(aiRequestLogService, 'recordAIRequest', async (input) => { logs.push(input); return {}; });
  t.mock.method(meetingMetricsService, 'recordAIMetric', async (input) => { metrics.push(input); return {}; });

  await assert.rejects(
    () => runIntelligenceAiTask({
      task: 'summary', input: { transcript: 'test' }, settings: {}, companyId: COMPANY_ID, meetingId: MEETING_ID, plan: 'free', now: NOW,
    }),
    (error) => error.code === 'AI_USAGE_LIMIT_EXCEEDED'
  );
  assert.equal(isCostGuardError(guardError), true);
  assert.equal(isCostGuardError(new Error('other')), false);
  assert.equal(execute.mock.callCount(), 0);
  assert.equal(logs[0].status, 'blocked');
  assert.equal(metrics[0].success, false);
});

test('Provider failures are logged and returned as failed metrics', async (t) => {
  t.mock.method(aiCostGuardService, 'blockExpensiveOperation', async () => ({ allowed: true, estimatedCostUsd: 0, estimate: { totalCostUsd: 0 } }));
  t.mock.method(aiProviderService, 'resolveMeetingAiConfig', () => ({ provider: 'openai', model: 'gpt-4o-mini', maxTokens: 800 }));
  const providerError = new Error('Tous les fournisseurs sont indisponibles');
  providerError.code = 'AI_PROVIDER_UNAVAILABLE';
  t.mock.method(aiProviderService, 'executeTask', async () => { throw providerError; });
  const logs = [];
  const metrics = [];
  t.mock.method(aiRequestLogService, 'recordAIRequest', async (input) => { logs.push(input); return {}; });
  t.mock.method(meetingMetricsService, 'recordAIMetric', async (input) => { metrics.push(input); return {}; });

  await assert.rejects(
    () => runIntelligenceAiTask({ task: 'coach', input: { transcript: 'test' }, settings: {}, companyId: COMPANY_ID, meetingId: MEETING_ID, now: NOW }),
    (error) => error.code === 'AI_PROVIDER_UNAVAILABLE'
  );
  assert.equal(logs[0].status, 'failed');
  assert.equal(logs[0].operation, 'coach');
  assert.equal(metrics[0].success, false);
});

// ---------------------------------------------------------------------------
// Pipeline, worker chain, events, retries, idempotence, performance
// ---------------------------------------------------------------------------

test('Full intelligence pipeline chains all stages, produces every output, emits 8 outbox events and does not mutate the transcript', async (t) => {
  const executeTask = mockDisabledAi(t);
  const ctx = richContext();
  const transcriptBefore = JSON.stringify(ctx.transcript);
  const intel = fakeIntelligence({ crm: {} });
  const { events, outboxService } = outboxMock(t);
  const options = { outboxService, enqueueNext: false, env: ENV, plan: 'pro', now: NOW };

  // Memory persistence is mocked through MeetingMemory.
  const memoryCreated = [];
  t.mock.method(MeetingMemory, 'findOne', async () => null);
  t.mock.method(MeetingMemory, 'create', async (doc) => {
    const record = { _id: oid(), ...doc };
    memoryCreated.push(record);
    return record;
  });

  const job = { type: 'SUMMARY_GENERATION', companyId: COMPANY_ID, meetingId: MEETING_ID, payload: { actorId: USER_ID, traceId: 'trace-phase25' } };
  let result = await pipeline.runSummaryStage({ job, ctx, intelligence: intel, options });
  assert.equal(result.stage, 'SUMMARY_GENERATION');
  assert.equal(result.nextJobType, 'ACTION_EXTRACTION');
  assert.equal(result.fallback, true);
  assert.equal(executeTask.mock.callCount(), 2, 'AI attempts must go through the provider service before deterministic fallback');

  result = await pipeline.runActionStage({ job: { ...job, type: 'ACTION_EXTRACTION' }, ctx, intelligence: intel, options });
  assert.equal(result.nextJobType, 'DECISION_EXTRACTION');
  result = await pipeline.runDecisionStage({ job: { ...job, type: 'DECISION_EXTRACTION' }, ctx, intelligence: intel, options });
  assert.equal(result.nextJobType, 'RISK_ANALYSIS');
  result = await pipeline.runRiskStage({ job: { ...job, type: 'RISK_ANALYSIS' }, ctx, intelligence: intel, options });
  assert.equal(result.nextJobType, 'OPPORTUNITY_ANALYSIS');
  result = await pipeline.runOpportunityStage({ job: { ...job, type: 'OPPORTUNITY_ANALYSIS' }, ctx, intelligence: intel, options });
  assert.equal(result.nextJobType, 'CRM_UPDATE');
  result = await pipeline.runCrmStage({ job: { ...job, type: 'CRM_UPDATE' }, ctx, intelligence: intel, options });
  assert.equal(result.nextJobType, 'MEMORY_UPDATE');
  assert.equal(result.crmStatus, 'proposed');
  result = await pipeline.runMemoryStage({ job: { ...job, type: 'MEMORY_UPDATE' }, ctx, intelligence: intel, options });
  assert.equal(result.nextJobType, 'MEETING_COACH');
  assert.ok(result.memoryCount > 0);
  assert.equal(result.encrypted, true);
  result = await pipeline.runCoachStage({ job: { ...job, type: 'MEETING_COACH' }, ctx, intelligence: intel, options });
  assert.equal(result.nextJobType, null);

  assert.equal(JSON.stringify(ctx.transcript), transcriptBefore, 'original transcript must remain untouched');
  assert.equal(intel.status, 'ready');
  assert.ok(intel.completedAt instanceof Date);
  assert.ok(intel.understanding.mainTopic.length > 0);
  assert.equal(intel.understanding.meetingType, 'commercial');
  for (const kind of SUMMARY_KINDS) assert.ok(intel.summaries[kind] && intel.summaries[kind].length > 5);
  assert.ok(intel.actions.length >= 1);
  assert.ok(intel.actions.some((action) => action.owner && action.deadline && action.confidence > 0));
  assert.ok(intel.decisions.some((decision) => /Signer avec AWS/i.test(decision.decision)));
  assert.ok(intel.risks.length >= 1);
  assert.ok(intel.risks.every((risk) => risk.severity && risk.confidence <= 1));
  assert.ok(intel.opportunities.length >= 1);
  assert.ok(intel.followUps.requiresValidation === true);
  assert.equal(intel.followUps.autoSend, false);
  assert.equal(intel.crm.status, 'proposed');
  assert.equal(intel.crm.autoApplied, false);
  assert.ok(intel.crm.proposal);
  assert.ok(intel.memoryIds.length > 0);
  assert.ok(memoryCreated.length > 0);
  assert.ok(memoryCreated.every((record) => record.encrypted === true));
  assert.ok(intel.coach.certainty === 'suggestion');
  assert.ok(intel.coach.recommendations.length >= 1);
  assert.ok(intel.insights.meetingScore >= 0 && intel.insights.meetingScore <= 100);
  assert.ok(intel.insights.speakingTime.length >= 1);
  assert.deepEqual(
    [...intel.eventsSent].sort(),
    [
      'meeting.actions.generated', 'meeting.coach.ready', 'meeting.crm.updated', 'meeting.decisions.generated',
      'meeting.memory.updated', 'meeting.opportunities.detected', 'meeting.risks.detected', 'meeting.summary.ready',
    ].sort()
  );
  assert.equal(events.length, 8);
  assert.equal(new Set(events.map((event) => event.eventId)).size, 8);
  for (const event of events) {
    assert.ok(event.eventId.startsWith('intel_'));
    assert.equal(event.payload.companyId, COMPANY_ID);
    assert.equal(event.payload.meetingId, MEETING_ID);
  }
  assert.ok(Object.keys(intel.stages).length === 8);

  // Re-running a stage is idempotent for events and content.
  result = await pipeline.runCoachStage({ job: { ...job, type: 'MEETING_COACH' }, ctx, intelligence: intel, options });
  assert.equal(result.stage, 'MEETING_COACH');
  assert.equal(events.length, 8, 'duplicate stage event must not be emitted twice');
});

test('Pipeline uses AI provider results when available and normalizes structured outputs', async (t) => {
  t.mock.method(aiCostGuardService, 'blockExpensiveOperation', async () => ({ allowed: true, estimatedCostUsd: 0.0004, estimate: { totalCostUsd: 0.0004 } }));
  t.mock.method(aiProviderService, 'resolveMeetingAiConfig', () => ({ provider: 'openai', model: 'gpt-4o-mini', maxTokens: 900 }));
  t.mock.method(aiRequestLogService, 'recordAIRequest', async () => ({}));
  t.mock.method(meetingMetricsService, 'recordAIMetric', async () => ({}));
  t.mock.method(meetingAnalyticsService, 'recordMeetingAnalytics', async () => ({}));
  const responses = new Map([
    ['analysis', { mainTopic: 'Signature AWS', context: 'Réunion client', objective: 'Signer', outcome: 'Accord donné', confidence: 0.88, tone: 'positif', sentiment: 'positive', urgency: 'high', meetingType: 'commercial', keywords: ['aws'], topics: ['Signature'] }],
    ['summary', { summaries: { executive: 'Résumé IA exécutif', detailed: 'Résumé IA détaillé', chronological: 'Chronologie IA', sales: 'Résumé commercial IA', client: 'Résumé client IA', technical: 'Résumé technique IA', quick: 'Résumé rapide IA' } }],
  ]);
  const executeTask = t.mock.method(aiProviderService, 'executeTask', async (task) => ({
    task,
    provider: 'openai',
    model: 'gpt-4o-mini',
    role: 'primary',
    result: JSON.stringify(responses.get(task) || {}),
    attempts: 1,
    failures: [],
  }));
  const ctx = richContext();
  const intel = fakeIntelligence();
  const { outboxService } = outboxMock(t);
  const result = await pipeline.runSummaryStage({
    job: { type: 'SUMMARY_GENERATION', companyId: COMPANY_ID, meetingId: MEETING_ID, payload: { actorId: USER_ID } },
    ctx,
    intelligence: intel,
    options: { outboxService, enqueueNext: false, env: ENV, plan: 'pro', now: NOW },
  });
  assert.equal(result.fallback, false);
  assert.equal(executeTask.mock.callCount(), 2);
  assert.equal(intel.understanding.mainTopic, 'Signature AWS');
  assert.equal(intel.understanding.meetingType, 'commercial');
  assert.equal(intel.understanding.confidence, 0.88);
  assert.equal(intel.summaries.executive, 'Résumé IA exécutif');
  assert.equal(intel.summaries.quick, 'Résumé rapide IA');
  assert.equal(intel.provider, 'openai');
  assert.equal(intel.model, 'gpt-4o-mini');
  assert.equal(intel.stages.SUMMARY_GENERATION.provider, 'openai');
  assert.ok(intel.savedCount >= 1);
});

test('Pipeline falls back deterministically when the cost guard blocks AI', async (t) => {
  const guardError = new Error('Quota IA dépassé');
  guardError.code = 'AI_USAGE_LIMIT_EXCEEDED';
  t.mock.method(aiCostGuardService, 'blockExpensiveOperation', async () => { throw guardError; });
  t.mock.method(aiProviderService, 'resolveMeetingAiConfig', () => ({ provider: 'openai', model: 'gpt-4o-mini', maxTokens: 800 }));
  const execute = t.mock.method(aiProviderService, 'executeTask', async () => ({ result: '{}' }));
  t.mock.method(aiRequestLogService, 'recordAIRequest', async () => ({}));
  t.mock.method(meetingMetricsService, 'recordAIMetric', async () => ({}));
  const ctx = richContext();
  const intel = fakeIntelligence();
  const { outboxService } = outboxMock(t);
  const result = await pipeline.runActionStage({
    job: { type: 'ACTION_EXTRACTION', companyId: COMPANY_ID, meetingId: MEETING_ID, payload: { actorId: USER_ID } },
    ctx,
    intelligence: intel,
    options: { outboxService, enqueueNext: false, env: ENV, plan: 'pro', now: NOW },
  });
  assert.equal(execute.mock.callCount(), 0);
  assert.equal(result.fallback, true);
  assert.equal(result.status, 'completed');
  assert.ok(intel.actions.length >= 1, 'deterministic fallback still extracts actions');
});

test('Pipeline creates chained jobs with stable keys and skips already-ready meetings unless forced', async (t) => {
  const createdJobs = [];
  t.mock.method(MeetingJob, 'findOne', async () => null);
  t.mock.method(MeetingJob, 'create', async (doc) => {
    const job = { _id: oid(), ...doc };
    createdJobs.push(job);
    return job;
  });
  const enqueued = await pipeline.enqueueStageJob({
    companyId: COMPANY_ID, meetingId: MEETING_ID, type: 'ACTION_EXTRACTION', actorId: USER_ID, traceId: 'trace', now: NOW,
  });
  assert.equal(enqueued.enqueued, true);
  assert.equal(createdJobs.length, 1);
  assert.equal(createdJobs[0].type, 'ACTION_EXTRACTION');
  assert.equal(createdJobs[0].jobKey, `intel:ACTION_EXTRACTION:${MEETING_ID}`);
  assert.equal(createdJobs[0].payload.intelligence, true);
  assert.equal(createdJobs[0].payload.meetingId, MEETING_ID);

  // Active job exists: no duplicate enqueue.
  t.mock.method(MeetingJob, 'findOne', async () => ({ _id: oid(), jobKey: `intel:ACTION_EXTRACTION:${MEETING_ID}`, status: 'queued' }));
  const duplicate = await pipeline.enqueueStageJob({ companyId: COMPANY_ID, meetingId: MEETING_ID, type: 'TASK_EXTRACTION', now: NOW });
  assert.equal(duplicate.enqueued, false);
  assert.equal(createdJobs.length, 1);

  // Ready intelligence is skipped unless forced.
  t.mock.method(MeetingIntelligence, 'findOne', () => ({ lean: async () => ({ _id: oid(), status: 'ready' }) }));
  const skipped = await pipeline.enqueueIntelligencePipeline({ companyId: COMPANY_ID, meetingId: MEETING_ID, now: NOW });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.reason, 'ALREADY_READY');
  assert.equal(createdJobs.length, 1);

  // Forced run enqueues SUMMARY_GENERATION.
  t.mock.method(MeetingJob, 'findOne', async () => null);
  const forced = await pipeline.enqueueIntelligencePipeline({ companyId: COMPANY_ID, meetingId: MEETING_ID, force: true, now: NOW });
  assert.equal(forced.skipped, false);
  assert.equal(createdJobs[createdJobs.length - 1].type, 'SUMMARY_GENERATION');
});

test('Intelligence jobs reject invalid identifiers and missing transcripts; context is scoped by company', async (t) => {
  await assert.rejects(
    () => pipeline.processIntelligenceJob({ type: 'SUMMARY_GENERATION', companyId: 'bad', meetingId: MEETING_ID }),
    (error) => error.code === 'INVALID_INTELLIGENCE_JOB'
  );
  await assert.rejects(
    () => pipeline.processIntelligenceJob({ type: 'UNKNOWN', companyId: COMPANY_ID, meetingId: MEETING_ID }),
    (error) => error.code === 'INVALID_INTELLIGENCE_JOB'
  );
  await assert.rejects(() => pipeline.enqueueStageJob({ companyId: 'bad', meetingId: MEETING_ID, type: 'SUMMARY_GENERATION' }), (error) => error.code === 'INVALID_INTELLIGENCE_JOB');
  await assert.rejects(() => pipeline.enqueueIntelligencePipeline({ companyId: 'bad', meetingId: 'bad' }), (error) => error.code === 'INVALID_INTELLIGENCE_REQUEST');

  const filters = [];
  t.mock.method(MeetingSession, 'findOne', (filter) => {
    filters.push(filter);
    return { lean: async () => ({ _id: MEETING_ID, companyId: COMPANY_ID, ownerId: USER_ID, title: 'Sans transcript', language: 'fr' }) };
  });
  t.mock.method(MeetingTranscript, 'findOne', () => ({ lean: async () => null }));
  t.mock.method(MeetingSpeaker, 'find', () => ({ lean: async () => [] }));
  t.mock.method(MeetingParticipant, 'find', () => ({ lean: async () => [] }));
  t.mock.method(MeetingSettings, 'findOne', () => ({ lean: async () => null }));
  t.mock.method(MeetingIntelligence, 'findOne', async () => null);
  t.mock.method(MeetingIntelligence, 'create', async (doc) => fakeIntelligence(doc));
  const failingIntel = fakeIntelligence();
  t.mock.method(MeetingIntelligence, 'findOne', async () => failingIntel);

  await assert.rejects(
    () => pipeline.processIntelligenceJob({ type: 'SUMMARY_GENERATION', companyId: COMPANY_ID, meetingId: MEETING_ID }, { now: NOW }),
    (error) => error.code === 'MEETING_TRANSCRIPT_REQUIRED'
  );
  assert.ok(filters.length >= 1);
  assert.equal(filters[filters.length - 1].companyId, COMPANY_ID);
  assert.equal(filters[filters.length - 1]._id, MEETING_ID);
  assert.equal(failingIntel.status, 'failed');
});

test('Meeting job worker routes intelligence jobs to the pipeline and keeps the legacy disabled guard', async (t) => {
  const processed = t.mock.method(pipeline, 'processIntelligenceJob', async (job) => ({ stage: job.type, status: 'completed' }));
  const outcome = await defaultMeetingJobHandler({ type: 'DECISION_EXTRACTION', companyId: COMPANY_ID, meetingId: MEETING_ID });
  assert.equal(processed.mock.callCount(), 1);
  assert.equal(outcome.stage, 'DECISION_EXTRACTION');
  await assert.rejects(
    () => defaultMeetingJobHandler({ type: 'SUMMARY_GENERATION' }),
    (error) => error.code === 'AI_EXECUTION_DISABLED' && error.status === 503
  );
  await assert.rejects(
    () => defaultMeetingJobHandler({ type: 'TRANSCRIPTION', companyId: 'c', meetingId: 'm', payload: {} }),
    (error) => error.code === 'AI_EXECUTION_DISABLED'
  );
  assert.equal(pipeline.normalizeStage('TASK_EXTRACTION'), 'ACTION_EXTRACTION');
  assert.equal(pipeline.normalizeStage('CRM_UPDATE'), 'CRM_UPDATE');
  assert.equal(pipeline.normalizeStage('NOPE'), null);
});

test('Transcription completed listener enqueues the pipeline and protects against invalid events', async () => {
  const calls = [];
  const result = await handleTranscriptionCompleted(
    { companyId: COMPANY_ID, meetingId: MEETING_ID, actorId: USER_ID, traceId: 'trace-1', payload: { transcriptId: 't1' } },
    { enqueue: async (input) => { calls.push(input); return { job: { _id: 'job1', type: 'SUMMARY_GENERATION' }, enqueued: true }; } }
  );
  assert.equal(result.skipped, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].companyId, COMPANY_ID);
  assert.equal(calls[0].meetingId, MEETING_ID);
  assert.equal(calls[0].actorId, USER_ID);
  assert.equal(calls[0].traceId, 'trace-1');

  const invalid = await handleTranscriptionCompleted({ companyId: 'bad', meetingId: MEETING_ID }, { enqueue: async () => { throw new Error('should not run'); } });
  assert.equal(invalid.skipped, true);
  assert.equal(invalid.reason, 'INVALID_EVENT_IDS');

  const failed = await handleTranscriptionCompleted(
    { companyId: COMPANY_ID, meetingId: MEETING_ID },
    { enqueue: async () => { throw new Error('db down'); } }
  );
  assert.equal(failed.skipped, true);
  assert.equal(failed.reason, 'ENQUEUE_FAILED');

  resetIntelligenceEventListenersForTests();
  const subscriptions = [];
  const unsubscribe = registerIntelligenceEventListeners({
    subscribe: (type, listener) => {
      subscriptions.push({ type, listener });
      return () => {};
    },
    enqueue: async () => ({ skipped: false }),
  });
  assert.equal(subscriptions.length, 1);
  assert.equal(subscriptions[0].type, 'meeting.transcription.completed');
  assert.equal(typeof unsubscribe, 'function');
  // Second registration is a no-op while listeners are active.
  registerIntelligenceEventListeners({ subscribe: (type) => subscriptions.push({ type }) });
  assert.equal(subscriptions.length, 1);
  await subscriptions[0].listener({ companyId: COMPANY_ID, meetingId: MEETING_ID, payload: {} });
  resetIntelligenceEventListenersForTests();
});

// ---------------------------------------------------------------------------
// API, RBAC, frontend
// ---------------------------------------------------------------------------

test('Intelligence API exposes documented read endpoints, a manual run endpoint and guarded CRM apply/reject', async () => {
  const source = await fs.readFile(path.join(__dirname, '..', 'routes', 'meetingAiRoutes.js'), 'utf8');
  for (const route of [
    "router.get('/sessions/:sessionId/intelligence'",
    "router.get('/sessions/:sessionId/summaries'",
    "router.get('/sessions/:sessionId/actions'",
    "router.get('/sessions/:sessionId/decisions'",
    "router.get('/sessions/:sessionId/risks'",
    "router.get('/sessions/:sessionId/opportunities'",
    "router.get('/sessions/:sessionId/follow-ups'",
    "router.get('/sessions/:sessionId/coach'",
    "router.get('/sessions/:sessionId/analytics'",
    "router.get('/sessions/:sessionId/memory'",
    "router.get('/sessions/:sessionId/timeline'",
    "router.post('/sessions/:sessionId/intelligence/run'",
    "router.post('/sessions/:sessionId/crm/apply'",
    "router.post('/sessions/:sessionId/crm/reject'",
  ]) {
    assert.ok(source.includes(route), `missing route ${route}`);
  }
  assert.ok(source.includes("resolveSession(req, res, 'meetings:read')"));
  assert.ok(source.includes("resolveSession(req, res, 'meetings:manage')"));
  assert.ok(source.includes("action: 'meeting.crm.apply'"));
  assert.ok(source.includes("action: 'meeting_crm.apply'"));
  assert.ok(source.includes("action: 'meeting_crm.reject'"));
  assert.ok(source.includes("action: 'meeting_intelligence.run'"));
  assert.ok(source.includes('companyId: session.companyId'));
  assert.ok(source.includes('meetingId: session._id'));
  assert.ok(source.includes('meetingMemoryService.decryptMeetingMemoryEntry'));
  assert.doesNotMatch(source, /eventOutboxService\.createEvent/);
  assert.ok(source.includes('requiresValidation: true'));
});

test('Frontend exposes the eight meeting intelligence screens and API calls', async () => {
  const screens = [
    'MeetingSummaryScreen.js',
    'MeetingActionsScreen.js',
    'MeetingDecisionsScreen.js',
    'MeetingCoachScreen.js',
    'MeetingAnalyticsScreen.js',
    'MeetingMemoryScreen.js',
    'MeetingTimelineScreen.js',
    'MeetingFollowUpScreen.js',
  ];
  for (const screenshot of screens) {
    const source = await fs.readFile(path.join(__dirname, '..', '..', 'frontend', 'screens', screenshot), 'utf8');
    assert.ok(source.includes('MeetingScreenShell'), `${screenshot} must reuse the meeting UI shell`);
    assert.ok(source.includes('useFocusEffect'));
  }
  const navigatorSource = await fs.readFile(path.join(__dirname, '..', '..', 'frontend', 'navigation', 'AppNavigator.js'), 'utf8');
  for (const [route, screen] of [
    ['MeetingSummary', 'MeetingSummaryScreen'],
    ['MeetingActions', 'MeetingActionsScreen'],
    ['MeetingDecisions', 'MeetingDecisionsScreen'],
    ['MeetingCoach', 'MeetingCoachScreen'],
    ['MeetingAnalytics', 'MeetingAnalyticsScreen'],
    ['MeetingMemory', 'MeetingMemoryScreen'],
    ['MeetingTimeline', 'MeetingTimelineScreen'],
    ['MeetingFollowUp', 'MeetingFollowUpScreen'],
  ]) {
    assert.ok(navigatorSource.includes(`name="${route}"`), `missing route ${route}`);
    assert.ok(navigatorSource.includes(screen), `missing screen import ${screen}`);
  }
  const apiSource = await fs.readFile(path.join(__dirname, '..', '..', 'frontend', 'services', 'api.js'), 'utf8');
  for (const fn of [
    'getMeetingIntelligence', 'runMeetingIntelligence', 'getMeetingSummaries', 'getMeetingActions', 'getMeetingDecisions',
    'getMeetingRisks', 'getMeetingOpportunities', 'getMeetingFollowUps', 'getMeetingCoach', 'getMeetingAnalytics',
    'getMeetingMemory', 'getMeetingTimeline', 'applyMeetingCRMProposal', 'rejectMeetingCRMProposal',
  ]) {
    assert.ok(apiSource.includes(`export const ${fn}`), `missing API function ${fn}`);
  }
});

test('Intelligence pipeline supports a large transcript within a reasonable time budget', () => {
  const segments = [];
  for (let index = 0; index < 160; index += 1) {
    const speaker = index % 2 === 0 ? 'speaker_1' : 'speaker_2';
    segments.push({
      speakerId: speaker,
      startTime: index * 5,
      endTime: index * 5 + 4.5,
      text: `Point ${index} : Jean prépare le contrat ${index % 20 === 0 ? 'vendredi' : 'cette semaine'}, le budget est un risque important et le client est satisfait.`,
      confidence: 0.9,
    });
  }
  const startedAt = Date.now();
  const preprocessing = preprocessTranscript({ segments, speakers: [{ speakerId: 'speaker_1', displayName: 'Jean' }, { speakerId: 'speaker_2', displayName: 'Marie' }], language: 'fr', now: NOW });
  const understanding = buildUnderstanding({ preprocessing, session: { title: 'Grande réunion' }, now: NOW });
  const summaries = buildSummaries({ preprocessing, understanding });
  const actions = extractActions({ preprocessing, participants: [{ name: 'Jean' }], now: NOW });
  const decisions = extractDecisions({ preprocessing, now: NOW });
  const risks = extractRisks({ preprocessing });
  const opportunities = extractOpportunities({ preprocessing });
  const insights = buildInsights({ preprocessing, understanding, actions, decisions, risks, opportunities, now: NOW });
  const elapsedMs = Date.now() - startedAt;
  assert.ok(preprocessing.segments.length >= 1);
  assert.ok(summaries.executive.length > 0);
  assert.ok(insights.meetingScore >= 0 && insights.meetingScore <= 100);
  assert.ok(elapsedMs < 3000, `pipeline heuristic took ${elapsedMs}ms`);
});
