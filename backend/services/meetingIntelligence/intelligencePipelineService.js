const MeetingSession = require('../../models/MeetingSession');
const MeetingTranscript = require('../../models/MeetingTranscript');
const MeetingSpeaker = require('../../models/MeetingSpeaker');
const MeetingParticipant = require('../../models/MeetingParticipant');
const MeetingSettings = require('../../models/MeetingSettings');
const MeetingIntelligence = require('../../models/MeetingIntelligence');
const Customer = require('../../models/Customer');
const meetingJobService = require('../meetingJobService');
const eventOutboxService = require('../eventOutboxService');
const encryptionService = require('../encryptionService');
const privacyPolicyService = require('../privacy/privacyPolicyService');
const privacyEncryptionService = require('../privacy/privacyEncryptionService');
const { redactSegments, redactText, redactValue, encryptOriginalText, decryptOriginalText } = require('../privacy/dataRedactionService');
const { detectSensitiveData, summarizeSensitiveData } = require('../privacy/sensitiveDataService');
const { recordPrivacyEvent, PRIVACY_EVENT_TYPES } = require('../privacy/privacyAuditService');
const { preprocessTranscript } = require('./preprocessingService');
const { buildUnderstanding, normalizeUnderstanding, MEETING_TYPES } = require('./meetingUnderstandingService');
const { buildSummaries, normalizeSummaries } = require('./meetingSummaryService');
const { extractActions, normalizeActions } = require('./meetingActionService');
const { extractDecisions, normalizeDecisions } = require('./meetingDecisionService');
const { extractRisks, normalizeRisks } = require('./meetingRiskService');
const { extractOpportunities, normalizeOpportunities } = require('./meetingOpportunityService');
const { buildFollowUpDrafts } = require('./meetingFollowUpService');
const { buildCrmProposal, applyCrmProposal } = require('./meetingCRMService');
const { buildMemoryEntries, persistMemoryEntries } = require('./meetingMemoryBuilder');
const { buildCoach, normalizeCoach } = require('./meetingCoachService');
const { buildInsights, normalizeInsights } = require('./meetingInsightService');
const { isCostGuardError, runIntelligenceAiTask } = require('./aiIntelligenceService');
const {
  clampUnit,
  hashId,
  isValidObjectId,
  normalizeArray,
  normalizeNow,
  normalizeSummaryText,
  safeText,
} = require('./utils');

const STAGE_JOB_TYPES = Object.freeze([
  'SUMMARY_GENERATION',
  'ACTION_EXTRACTION',
  'DECISION_EXTRACTION',
  'RISK_ANALYSIS',
  'OPPORTUNITY_ANALYSIS',
  'CRM_UPDATE',
  'MEMORY_UPDATE',
  'MEETING_COACH',
]);

const INTELLIGENCE_JOB_TYPES = new Set([...STAGE_JOB_TYPES, 'TASK_EXTRACTION']);
const NEXT_STAGE = Object.freeze({
  SUMMARY_GENERATION: 'ACTION_EXTRACTION',
  ACTION_EXTRACTION: 'DECISION_EXTRACTION',
  DECISION_EXTRACTION: 'RISK_ANALYSIS',
  RISK_ANALYSIS: 'OPPORTUNITY_ANALYSIS',
  OPPORTUNITY_ANALYSIS: 'CRM_UPDATE',
  CRM_UPDATE: 'MEMORY_UPDATE',
  MEMORY_UPDATE: 'MEETING_COACH',
  MEETING_COACH: null,
});

const STAGE_EVENTS = Object.freeze({
  SUMMARY_GENERATION: 'meeting.summary.ready',
  ACTION_EXTRACTION: 'meeting.actions.generated',
  DECISION_EXTRACTION: 'meeting.decisions.generated',
  RISK_ANALYSIS: 'meeting.risks.detected',
  OPPORTUNITY_ANALYSIS: 'meeting.opportunities.detected',
  CRM_UPDATE: 'meeting.crm.updated',
  MEMORY_UPDATE: 'meeting.memory.updated',
  MEETING_COACH: 'meeting.coach.ready',
});

function normalizeStage(type) {
  const value = String(type || '').trim().toUpperCase();
  if (value === 'TASK_EXTRACTION') return 'ACTION_EXTRACTION';
  if (!STAGE_JOB_TYPES.includes(value)) return null;
  return value;
}

function jobKeyFor(meetingId, type) {
  return `intel:${type}:${meetingId}`;
}

async function enqueueStageJob({ companyId, meetingId, type, actorId = null, traceId = '', payload = {}, runAt = null, now = new Date(), force = false } = {}) {
  const stage = normalizeStage(type);
  if (!stage) {
    const error = new Error(`Type de job d’intelligence invalide : ${type}`);
    error.status = 400;
    error.code = 'INVALID_INTELLIGENCE_JOB';
    throw error;
  }
  if (!isValidObjectId(companyId) || !isValidObjectId(meetingId)) {
    const error = new Error('Identifiants entreprise/réunion invalides pour le job d’intelligence.');
    error.status = 400;
    error.code = 'INVALID_INTELLIGENCE_JOB';
    throw error;
  }
  const jobKey = jobKeyFor(meetingId, stage);
  if (!force) {
    const MeetingJob = require('../../models/MeetingJob');
    const active = await MeetingJob.findOne({
      companyId,
      meetingId,
      jobKey,
      status: { $in: ['queued', 'processing', 'retrying'] },
    });
    if (active) return { job: active, enqueued: false };
  }
  const job = await meetingJobService.enqueueMeetingJob({
    type: stage,
    companyId,
    meetingId,
    jobKey,
    runAt: runAt ? normalizeNow(runAt) : null,
    now: normalizeNow(now),
    payload: {
      ...payload,
      meetingId: String(meetingId),
      companyId: String(companyId),
      actorId: actorId ? String(actorId) : null,
      traceId: traceId || '',
      intelligence: true,
    },
  });
  return { job, enqueued: true };
}

async function enqueueIntelligencePipeline({ companyId, meetingId, actorId = null, traceId = '', force = false, now = new Date() } = {}) {
  if (!isValidObjectId(companyId) || !isValidObjectId(meetingId)) {
    const error = new Error('Identifiants entreprise/réunion invalides.');
    error.status = 400;
    error.code = 'INVALID_INTELLIGENCE_REQUEST';
    throw error;
  }
  if (!force) {
    const existing = await MeetingIntelligence.findOne({ companyId, meetingId }).lean();
    if (existing?.status === 'ready') {
      return { skipped: true, reason: 'ALREADY_READY', intelligenceId: String(existing._id) };
    }
  }
  const result = await enqueueStageJob({
    companyId,
    meetingId,
    type: 'SUMMARY_GENERATION',
    actorId,
    traceId,
    now,
    payload: { force: Boolean(force) },
    force,
  });
  return { skipped: false, ...result };
}

function decryptSegments(segments = [], env = process.env) {
  return normalizeArray(segments).map((raw) => {
    const segment = typeof raw?.toObject === 'function' ? raw.toObject() : { ...raw };
    if (segment.encrypted === true && typeof segment.text === 'string' && encryptionService.isEncrypted(segment.text)) {
      try {
        segment.text = encryptionService.decrypt(segment.text, { env });
      } catch (_) {
        segment.text = '';
      }
      segment.encrypted = false;
    }
    return segment;
  });
}

async function loadContext({ companyId, meetingId, env = process.env, now = new Date() } = {}) {
  const [session, transcript, speakers, participants, settings] = await Promise.all([
    MeetingSession.findOne({ _id: meetingId, companyId }).lean(),
    MeetingTranscript.findOne({ companyId, meetingId }).lean(),
    MeetingSpeaker.find({ companyId, meetingId }).lean(),
    MeetingParticipant.find({ companyId, meetingId }).lean(),
    MeetingSettings.findOne({ companyId }).lean(),
  ]);
  if (!session) {
    const error = new Error('Séance introuvable pour cette entreprise.');
    error.status = 404;
    error.code = 'MEETING_SESSION_NOT_FOUND';
    throw error;
  }
  const customer = session.customerId
    ? await Customer.findOne({ _id: session.customerId, companyId }).lean()
    : null;
  const transcriptData = transcript
    ? {
      ...transcript,
      segments: decryptSegments(transcript.segments, env),
    }
    : { segments: [], language: session.language || 'fr' };
  const normalizedSettings = settings || {};
  const privacyPolicy = await privacyPolicyService.resolveRuntimePolicy({
    companyId,
    meetingId,
    session,
    settings: normalizedSettings,
  });
  return {
    session,
    transcript: transcriptData,
    hasTranscript: Boolean(transcript && normalizeArray(transcript.segments).length),
    speakers,
    participants,
    settings: normalizedSettings,
    privacyPolicy,
    customer,
    env,
    now: normalizeNow(now),
  };
}

async function getOrCreateIntelligence({ companyId, meetingId, session, transcript, now = new Date() }) {
  const at = normalizeNow(now);
  let intelligence = await MeetingIntelligence.findOne({ companyId, meetingId });
  if (intelligence) {
    if (intelligence.status === 'failed') {
      intelligence.status = 'processing';
      intelligence.errorMessage = '';
    }
    return intelligence;
  }
  try {
    intelligence = await MeetingIntelligence.create({
      companyId,
      meetingId,
      customerId: session?.customerId || null,
      sourceTranscriptId: transcript?._id || null,
      sourceRecordingId: transcript?.recordingId || null,
      status: 'processing',
      language: transcript?.language || session?.language || 'fr',
      stages: {},
      eventsSent: [],
      generatedAt: at,
    });
  } catch (error) {
    if (error?.code === 11000) {
      intelligence = await MeetingIntelligence.findOne({ companyId, meetingId });
    } else {
      throw error;
    }
  }
  if (!intelligence) throw new Error('Impossible de charger l’intelligence de réunion.');
  if (intelligence.status === 'pending') intelligence.status = 'processing';
  return intelligence;
}

async function tryAi({ task, operation, input, ctx, options = {}, tokensInput, tokensOutput }) {
  try {
    const privacyPolicy = ctx.privacyPolicy || await privacyPolicyService.resolveRuntimePolicy({
      companyId: String(ctx.session.companyId || ctx.companyId),
      meetingId: String(ctx.session._id || ctx.transcript?.meetingId || ''),
      session: ctx.session,
      settings: ctx.settings || {},
    });
    const enforceConsent = privacyPolicy.source !== 'default'
      || Boolean(options.privacy?.enforceConsent)
      || privacyPolicyService.isDbConnected();
    const transcriptText = privacyPolicy.masking?.useRedactedTextForAi
      ? (ctx.redactedTranscriptText || (ctx.transcript?.segments?.map((segment) => segment.text).join(' ') || ''))
      : (ctx.transcript?.segments?.map((segment) => segment.text).join(' ') || '');
    const result = await runIntelligenceAiTask({
      task,
      operation,
      input,
      settings: ctx.settings || {},
      companyId: String(ctx.session.companyId || ctx.companyId),
      meetingId: String(ctx.session._id || ctx.transcript?.meetingId || ''),
      userId: ctx.session.ownerId || null,
      plan: options.plan || ctx.plan || 'free',
      transcriptText,
      tokensInput,
      tokensOutput,
      options: {
        ...options,
        privacy: {
          ...(options.privacy || {}),
          policy: privacyPolicy,
          session: ctx.session,
          settings: ctx.settings || {},
          enforceConsent,
          env: ctx.env,
          now: ctx.now,
        },
      },
      now: ctx.now,
    });
    return { ok: true, data: result.data, result };
  } catch (error) {
    return {
      ok: false,
      data: null,
      error,
      blocked: isCostGuardError(error),
      code: String(error?.code || 'AI_FALLBACK'),
    };
  }
}

async function emitStageEvent({ intelligence, stage, payload = {}, actorId = null, traceId = '', options = {} }) {
  const eventType = STAGE_EVENTS[stage];
  if (!eventType) return null;
  const outbox = options.outboxService || eventOutboxService;
  const eventsSent = normalizeArray(intelligence.eventsSent);
  if (eventsSent.includes(eventType)) return { duplicate: true, eventType };
  const eventId = `intel_${String(eventType).replace(/[^a-z0-9]/gi, '_')}_${intelligence.meetingId}`;
  try {
    const event = await outbox.createEvent({
      eventType,
      aggregateId: String(intelligence.meetingId),
      aggregateType: 'meeting',
      eventId,
      now: intelligence.generatedAt || new Date(),
      payload: {
        companyId: String(intelligence.companyId),
        meetingId: String(intelligence.meetingId),
        actorId: actorId ? String(actorId) : null,
        traceId: traceId || '',
        data: payload,
      },
    });
    intelligence.eventsSent = [...new Set([...eventsSent, eventType])];
    return event;
  } catch (error) {
    if (error?.code === 11000) {
      intelligence.eventsSent = [...new Set([...eventsSent, eventType])];
      return { duplicate: true, eventType };
    }
    throw error;
  }
}

async function ensurePreprocessing(intelligence, ctx, options = {}) {
  const policy = ctx.privacyPolicy || await privacyPolicyService.resolveRuntimePolicy({
    companyId: String(ctx.session?.companyId || ctx.companyId || ''),
    meetingId: String(ctx.session?._id || ctx.transcript?.meetingId || ''),
    session: ctx.session,
    settings: ctx.settings || {},
  });
  if (policy.encryptionRequired) {
    privacyEncryptionService.assertEncryptionReady(policy, { env: ctx.env });
  }
  if (intelligence.preprocessing?.cleanedText !== undefined && Array.isArray(intelligence.preprocessing?.segments)) {
    if (intelligence.privacy?.redactionApplied) ctx.redactedTranscriptText = intelligence.preprocessing.cleanedText;
    return intelligence.preprocessing;
  }
  const participants = [
    ...normalizeArray(ctx.participants),
    ...normalizeArray(ctx.session?.participants),
  ];
  let preprocessing = preprocessTranscript({
    segments: ctx.transcript?.segments || [],
    speakers: ctx.speakers || [],
    participants,
    language: ctx.transcript?.language || ctx.session?.language || 'fr',
    now: ctx.now,
    ...(options.preprocess || {}),
  });

  const originalText = preprocessing.cleanedText || '';
  const knownNames = [
    ...participants.map((participant) => participant?.name || participant?.displayName),
    ...normalizeArray(ctx.speakers).map((speaker) => speaker?.displayName),
    ...normalizeArray(preprocessing.participantNames),
    ...Object.values(preprocessing.speakerNames || {}),
  ].filter(Boolean);
  const sensitiveReport = detectSensitiveData(originalText, {
    knownNames,
    customCategories: policy.customCategories || {},
    handling: policy.masking?.handling || {},
    handlingMode: policy.masking?.mode || 'report',
  });
  const privacyMeta = {
    profileKey: policy.profileKey,
    aiMode: policy.aiMode,
    redactionApplied: false,
    redactionCount: 0,
    sensitiveSummary: summarizeSensitiveData(sensitiveReport),
    encryptionRequired: policy.encryptionRequired === true,
    processedAt: ctx.now.toISOString(),
  };

  const shouldRedactForProcessing = policy.masking?.enabled === true
    && ['mask', 'tokenize'].includes(policy.masking.mode)
    && policy.masking.useRedactedTextForAi !== false;
  if (shouldRedactForProcessing) {
    const redactionConfig = {
      ...policy.masking,
      enabled: true,
      mode: policy.masking.mode === 'tokenize' ? 'tokenize' : 'mask',
      customCategories: policy.customCategories || {},
      knownNames,
      participants,
    };
    const redaction = redactSegments(preprocessing.segments || [], redactionConfig);
    const redactedSegments = redaction.segments;
    const redactedText = redactedSegments.map((segment) => segment.text).join(' ').trim();
    const redactedTopics = normalizeArray(preprocessing.topics).map((topic) => ({
      ...topic,
      title: redactText(topic.title || '', redactionConfig).redactedText,
      text: redactText(topic.text || '', redactionConfig).redactedText,
      keywords: normalizeArray(topic.keywords).map((keyword) => redactText(keyword, redactionConfig).redactedText),
    }));
    preprocessing = {
      ...preprocessing,
      cleanedText: redactedText,
      segments: redactedSegments,
      topics: redactedTopics,
      wordCount: safeText(redactedText, 200000).split(/\s+/).filter(Boolean).length,
    };
    ctx.redactedTranscriptText = redactedText;
    privacyMeta.redactionApplied = redaction.count > 0;
    privacyMeta.redactionCount = redaction.count;
    privacyMeta.redactionTokens = redaction.tokens || {};
  } else {
    ctx.redactedTranscriptText = originalText;
  }

  if ((policy.encryptionRequired || policy.masking?.keepOriginalEncrypted) && originalText) {
    try {
      privacyEncryptionService.assertEncryptionReady(policy, { env: ctx.env });
      const encrypted = encryptOriginalText(originalText, { env: ctx.env });
      privacyMeta.encryptedOriginal = encrypted.envelope;
      privacyMeta.originalEncryption = encrypted.algorithm;
    } catch (error) {
      if (policy.encryptionRequired) throw error;
    }
  }

  intelligence.privacy = { ...(intelligence.privacy || {}), ...privacyMeta };
  intelligence.markModified('privacy');
  // Store only the enriched (and redacted when required) version; the original transcript stays untouched.
  intelligence.preprocessing = preprocessing;
  intelligence.sourceTranscriptId = ctx.transcript?._id || intelligence.sourceTranscriptId || null;
  intelligence.sourceRecordingId = ctx.transcript?.recordingId || intelligence.sourceRecordingId || null;
  intelligence.language = preprocessing.language || intelligence.language;
  intelligence.markModified('preprocessing');
  if (privacyMeta.redactionApplied && policy.access?.logAllAccess) {
    await recordPrivacyEvent({
      companyId: ctx.session?.companyId || ctx.companyId,
      meetingId: ctx.session?._id || ctx.transcript?.meetingId || null,
      eventType: PRIVACY_EVENT_TYPES.REDACTION_APPLIED,
      action: 'meeting.intelligence.redaction',
      resourceType: 'meeting_intelligence',
      resourceId: String(intelligence.meetingId || ctx.session?._id || ''),
      entityType: 'meeting_intelligence',
      entityId: String(intelligence.meetingId || ctx.session?._id || ''),
      outcome: 'recorded',
      profileKey: policy.profileKey,
      aiMode: policy.aiMode,
      message: 'Version masquée utilisée pour le traitement d’intelligence.',
      metadata: { redactionCount: privacyMeta.redactionCount, categories: privacyMeta.sensitiveSummary?.categories || {} },
    });
  }
  return preprocessing;
}

async function ensureUnderstanding(intelligence, ctx, preprocessing) {
  if (intelligence.understanding?.mainTopic && intelligence.understanding?.objective) {
    return intelligence.understanding;
  }
  const understanding = buildUnderstanding({
    preprocessing,
    session: ctx.session,
    now: ctx.now,
  });
  intelligence.understanding = understanding;
  intelligence.markModified('understanding');
  return understanding;
}

async function recordStage(intelligence, stage, { status = 'completed', fallback = false, ai = null, error = null } = {}) {
  const stages = intelligence.stages && typeof intelligence.stages === 'object' ? { ...intelligence.stages } : {};
  stages[stage] = {
    status,
    at: new Date().toISOString(),
    fallback: Boolean(fallback),
    provider: ai?.result?.provider || null,
    model: ai?.result?.model || null,
    costUsd: ai?.result?.costUsd ?? 0,
    errorCode: error ? String(error.code || 'ERROR') : null,
    errorMessage: error ? String(error.message || error).slice(0, 300) : null,
  };
  intelligence.stages = stages;
  intelligence.markModified('stages');
  intelligence.status = status === 'failed' ? 'failed' : 'processing';
  if (error) intelligence.errorMessage = String(error.message || error).slice(0, 500);
}

function buildPromptInput(ctx, preprocessing, extra = {}) {
  return {
    meeting: {
      title: ctx.session?.title || '',
      kind: ctx.session?.kind || '',
      date: ctx.session?.startedAt || ctx.session?.scheduledAt || null,
      objectives: ctx.session?.objectives || '',
      language: preprocessing?.language || ctx.session?.language || 'fr',
      participants: normalizeArray(ctx.participants).map((participant) => participant.name || participant.email).filter(Boolean),
      customer: ctx.customer?.name || '',
    },
    transcript: preprocessing?.cleanedText || '',
    topics: normalizeArray(preprocessing?.topics).map((topic) => topic.title),
    ...extra,
  };
}

async function runSummaryStage({ job, ctx, intelligence, options = {} }) {
  const preprocessing = await ensurePreprocessing(intelligence, ctx, options);
  const heuristicUnderstanding = buildUnderstanding({ preprocessing, session: ctx.session, now: ctx.now });
  let understanding = heuristicUnderstanding;
  let ai = await tryAi({
    task: 'analysis',
    operation: 'analysis',
    input: buildPromptInput(ctx, preprocessing, {
      instruction: 'Analyse la réunion et retourne un JSON avec mainTopic, context, objective, outcome, confidence, tone, sentiment, urgency, meetingType (commercial, support, recrutement, medical, juridique, interne, projet, personnel, autre), keywords et topics.',
    }),
    ctx,
    options,
  });
  if (ai.ok) {
    understanding = normalizeUnderstanding(ai.data, heuristicUnderstanding);
    understanding.generatedAt = ctx.now.toISOString();
  }
  intelligence.understanding = understanding;
  intelligence.markModified('understanding');

  const heuristicSummaries = buildSummaries({ preprocessing, understanding, session: ctx.session });
  const summaryAi = await tryAi({
    task: 'summary',
    operation: 'summary',
    input: buildPromptInput(ctx, preprocessing, {
      understanding,
      instruction: 'Génère un JSON summaries avec les clés executive, detailed, chronological, sales, client, technical, quick. Chaque résumé doit être adapté à son usage.',
    }),
    ctx,
    options,
  });
  if (summaryAi.ok) {
    intelligence.summaries = normalizeSummaries(summaryAi.data, heuristicSummaries);
    ai = summaryAi;
  } else {
    intelligence.summaries = heuristicSummaries;
  }
  if (ctx.privacyPolicy?.encryptionRequired) {
    const encryptedSummaries = privacyEncryptionService.encryptSummaries(intelligence.summaries, ctx.privacyPolicy, { env: ctx.env });
    if (encryptedSummaries.encrypted) {
      intelligence.summaries = encryptedSummaries.summaries;
      intelligence.privacy = { ...(intelligence.privacy || {}), summariesEncrypted: true };
      intelligence.markModified('privacy');
    }
  }
  intelligence.markModified('summaries');
  intelligence.provider = ai?.ok ? ai.result.provider : '';
  intelligence.model = ai?.ok ? ai.result.model : '';
  intelligence.confidence = understanding.confidence;
  intelligence.insights = buildInsights({
    preprocessing,
    understanding,
    actions: intelligence.actions,
    decisions: intelligence.decisions,
    risks: intelligence.risks,
    opportunities: intelligence.opportunities,
    now: ctx.now,
  });
  intelligence.markModified('insights');
  intelligence.generatedAt = ctx.now;
  await recordStage(intelligence, 'SUMMARY_GENERATION', {
    fallback: !summaryAi.ok || !ai?.ok,
    ai: summaryAi.ok ? summaryAi : (ai?.ok ? ai : null),
    error: !summaryAi.ok ? summaryAi.error : null,
  });
  intelligence.status = 'processing';
  await emitStageEvent({
    intelligence,
    stage: 'SUMMARY_GENERATION',
    actorId: job.payload?.actorId || ctx.session.ownerId,
    traceId: job.payload?.traceId || ctx.session.traceId || '',
    options,
    payload: {
      meetingId: String(intelligence.meetingId),
      summary: intelligence.summaries,
      understanding,
      confidence: understanding.confidence,
      readiness: { summary: true, language: preprocessing.language, segments: preprocessing.segments.length },
    },
  });
  await intelligence.save();

  const next = NEXT_STAGE.SUMMARY_GENERATION;
  const enqueueNext = options.enqueueNext !== false;
  if (enqueueNext) {
    await enqueueStageJob({
      companyId: String(intelligence.companyId),
      meetingId: String(intelligence.meetingId),
      type: next,
      actorId: job.payload?.actorId || ctx.session.ownerId,
      traceId: job.payload?.traceId || ctx.session.traceId || '',
      now: ctx.now,
    });
  }
  return {
    stage: 'SUMMARY_GENERATION',
    status: 'completed',
    fallback: !summaryAi.ok || !ai?.ok,
    summaryKinds: Object.keys(intelligence.summaries || {}),
    meetingType: understanding.meetingType,
    nextJobType: next,
  };
}

async function runActionStage({ job, ctx, intelligence, options = {} }) {
  const preprocessing = await ensurePreprocessing(intelligence, ctx, options);
  const understanding = await ensureUnderstanding(intelligence, ctx, preprocessing);
  const fallback = extractActions({
    preprocessing,
    session: ctx.session,
    speakers: ctx.speakers || [],
    participants: [...normalizeArray(ctx.participants), ...normalizeArray(ctx.session?.participants)],
    now: ctx.now,
  });
  const ai = await tryAi({
    task: 'task_extraction',
    operation: 'task_extraction',
    input: buildPromptInput(ctx, preprocessing, {
      understanding,
      instruction: 'Extrais les actions dans un JSON { actions: [{ task, owner, deadline, dueAt, priority (low|normal|high|urgent), status (todo|in_progress|blocked|done|cancelled), confidence, evidence }] }.',
    }),
    ctx,
    options,
  });
  intelligence.actions = normalizeActions(ai.ok ? ai.data : [], fallback, { now: ctx.now });
  await recordStage(intelligence, 'ACTION_EXTRACTION', {
    fallback: !ai.ok,
    ai: ai.ok ? ai : null,
    error: ai.ok ? null : ai.error,
  });
  intelligence.status = 'processing';
  await emitStageEvent({
    intelligence,
    stage: 'ACTION_EXTRACTION',
    actorId: job.payload?.actorId || ctx.session.ownerId,
    traceId: job.payload?.traceId || ctx.session.traceId || '',
    options,
    payload: {
      meetingId: String(intelligence.meetingId),
      count: intelligence.actions.length,
      actions: intelligence.actions,
    },
  });
  await intelligence.save();
  const enqueueNext = options.enqueueNext !== false;
  if (enqueueNext) {
    await enqueueStageJob({
      companyId: String(intelligence.companyId),
      meetingId: String(intelligence.meetingId),
      type: NEXT_STAGE.ACTION_EXTRACTION,
      actorId: job.payload?.actorId || ctx.session.ownerId,
      traceId: job.payload?.traceId || ctx.session.traceId || '',
      now: ctx.now,
    });
  }
  return {
    stage: 'ACTION_EXTRACTION',
    status: 'completed',
    fallback: !ai.ok,
    count: intelligence.actions.length,
    nextJobType: NEXT_STAGE.ACTION_EXTRACTION,
  };
}

async function runDecisionStage({ job, ctx, intelligence, options = {} }) {
  const preprocessing = await ensurePreprocessing(intelligence, ctx, options);
  const understanding = await ensureUnderstanding(intelligence, ctx, preprocessing);
  const fallback = extractDecisions({
    preprocessing,
    session: ctx.session,
    speakers: ctx.speakers || [],
    participants: [...normalizeArray(ctx.participants), ...normalizeArray(ctx.session?.participants)],
    now: ctx.now,
  });
  const ai = await tryAi({
    task: 'analysis',
    operation: 'decision_extraction',
    input: buildPromptInput(ctx, preprocessing, {
      understanding,
      instruction: 'Extrais les décisions prises dans un JSON { decisions: [{ decision, date, confidence, participants, evidence }] }.',
    }),
    ctx,
    options,
  });
  intelligence.decisions = normalizeDecisions(ai.ok ? ai.data : [], fallback, { now: ctx.now });
  await recordStage(intelligence, 'DECISION_EXTRACTION', {
    fallback: !ai.ok,
    ai: ai.ok ? ai : null,
    error: ai.ok ? null : ai.error,
  });
  intelligence.status = 'processing';
  await emitStageEvent({
    intelligence,
    stage: 'DECISION_EXTRACTION',
    actorId: job.payload?.actorId || ctx.session.ownerId,
    traceId: job.payload?.traceId || ctx.session.traceId || '',
    options,
    payload: {
      meetingId: String(intelligence.meetingId),
      count: intelligence.decisions.length,
      decisions: intelligence.decisions,
    },
  });
  await intelligence.save();
  const enqueueNext = options.enqueueNext !== false;
  if (enqueueNext) {
    await enqueueStageJob({
      companyId: String(intelligence.companyId),
      meetingId: String(intelligence.meetingId),
      type: NEXT_STAGE.DECISION_EXTRACTION,
      actorId: job.payload?.actorId || ctx.session.ownerId,
      traceId: job.payload?.traceId || ctx.session.traceId || '',
      now: ctx.now,
    });
  }
  return {
    stage: 'DECISION_EXTRACTION',
    status: 'completed',
    fallback: !ai.ok,
    count: intelligence.decisions.length,
    nextJobType: NEXT_STAGE.DECISION_EXTRACTION,
  };
}

async function runRiskStage({ job, ctx, intelligence, options = {} }) {
  const preprocessing = await ensurePreprocessing(intelligence, ctx, options);
  const understanding = await ensureUnderstanding(intelligence, ctx, preprocessing);
  const fallback = extractRisks({ preprocessing });
  const ai = await tryAi({
    task: 'analysis',
    operation: 'risk_analysis',
    input: buildPromptInput(ctx, preprocessing, {
      understanding,
      instruction: 'Détecte les risques dans un JSON { risks: [{ category (budget|retard|conflit|juridique|insatisfaction_client|blocage_technique|dependance|risque_financier|autre), description, severity (low|medium|high|critical), impact, confidence, evidence }] }.',
    }),
    ctx,
    options,
  });
  intelligence.risks = normalizeRisks(ai.ok ? ai.data : [], fallback);
  await recordStage(intelligence, 'RISK_ANALYSIS', {
    fallback: !ai.ok,
    ai: ai.ok ? ai : null,
    error: ai.ok ? null : ai.error,
  });
  intelligence.status = 'processing';
  await emitStageEvent({
    intelligence,
    stage: 'RISK_ANALYSIS',
    actorId: job.payload?.actorId || ctx.session.ownerId,
    traceId: job.payload?.traceId || ctx.session.traceId || '',
    options,
    payload: {
      meetingId: String(intelligence.meetingId),
      count: intelligence.risks.length,
      risks: intelligence.risks,
    },
  });
  await intelligence.save();
  const enqueueNext = options.enqueueNext !== false;
  if (enqueueNext) {
    await enqueueStageJob({
      companyId: String(intelligence.companyId),
      meetingId: String(intelligence.meetingId),
      type: NEXT_STAGE.RISK_ANALYSIS,
      actorId: job.payload?.actorId || ctx.session.ownerId,
      traceId: job.payload?.traceId || ctx.session.traceId || '',
      now: ctx.now,
    });
  }
  return {
    stage: 'RISK_ANALYSIS',
    status: 'completed',
    fallback: !ai.ok,
    count: intelligence.risks.length,
    nextJobType: NEXT_STAGE.RISK_ANALYSIS,
  };
}

async function runOpportunityStage({ job, ctx, intelligence, options = {} }) {
  const preprocessing = await ensurePreprocessing(intelligence, ctx, options);
  const understanding = await ensureUnderstanding(intelligence, ctx, preprocessing);
  const plainSummaries = privacyEncryptionService.decryptSummaries(intelligence.summaries || {}, { env: ctx.env });
  const fallback = extractOpportunities({ preprocessing });
  const ai = await tryAi({
    task: 'analysis',
    operation: 'opportunity_analysis',
    input: buildPromptInput(ctx, preprocessing, {
      understanding,
      instruction: 'Détecte les opportunités dans un JSON { opportunities: [{ type (vente|upsell|partenariat|nouveau_projet|fidelisation|recommandation|expansion|autre), description, potentialValue, confidence, evidence }] }.',
    }),
    ctx,
    options,
  });
  intelligence.opportunities = normalizeOpportunities(ai.ok ? ai.data : [], fallback);
  intelligence.followUps = buildFollowUpDrafts({
    meeting: { ...ctx.session, customerName: ctx.customer?.name || '' },
    customer: ctx.customer,
    understanding,
    summaries: plainSummaries,
    actions: intelligence.actions || [],
    decisions: intelligence.decisions || [],
    risks: intelligence.risks || [],
    opportunities: intelligence.opportunities || [],
    now: ctx.now,
    language: preprocessing.language || ctx.session?.language || 'fr',
  });
  intelligence.markModified('followUps');
  await recordStage(intelligence, 'OPPORTUNITY_ANALYSIS', {
    fallback: !ai.ok,
    ai: ai.ok ? ai : null,
    error: ai.ok ? null : ai.error,
  });
  intelligence.status = 'processing';
  await emitStageEvent({
    intelligence,
    stage: 'OPPORTUNITY_ANALYSIS',
    actorId: job.payload?.actorId || ctx.session.ownerId,
    traceId: job.payload?.traceId || ctx.session.traceId || '',
    options,
    payload: {
      meetingId: String(intelligence.meetingId),
      count: intelligence.opportunities.length,
      opportunities: intelligence.opportunities,
      followUpsReady: true,
    },
  });
  await intelligence.save();
  const enqueueNext = options.enqueueNext !== false;
  if (enqueueNext) {
    await enqueueStageJob({
      companyId: String(intelligence.companyId),
      meetingId: String(intelligence.meetingId),
      type: NEXT_STAGE.OPPORTUNITY_ANALYSIS,
      actorId: job.payload?.actorId || ctx.session.ownerId,
      traceId: job.payload?.traceId || ctx.session.traceId || '',
      now: ctx.now,
    });
  }
  return {
    stage: 'OPPORTUNITY_ANALYSIS',
    status: 'completed',
    fallback: !ai.ok,
    count: intelligence.opportunities.length,
    nextJobType: NEXT_STAGE.OPPORTUNITY_ANALYSIS,
  };
}

async function runCrmStage({ job, ctx, intelligence, options = {}, loadCtx }) {
  const preprocessing = await ensurePreprocessing(intelligence, ctx, options);
  const understanding = await ensureUnderstanding(intelligence, ctx, preprocessing);
  const plainSummaries = privacyEncryptionService.decryptSummaries(intelligence.summaries || {}, { env: ctx.env });
  const proposal = buildCrmProposal({
    meeting: { ...ctx.session, customerName: ctx.customer?.name || '' },
    customer: ctx.customer,
    understanding,
    summaries: plainSummaries,
    actions: intelligence.actions || [],
    decisions: intelligence.decisions || [],
    opportunities: intelligence.opportunities || [],
    risks: intelligence.risks || [],
    now: ctx.now,
  });
  const autoApply = Boolean(
    job.payload?.autoApply === true
    || ctx.settings?.crmAutoApply === true
    || options.crmAutoApply === true
  );
  let applied = null;
  let applyError = null;
  if (autoApply) {
    try {
      applied = await applyCrmProposal({
        companyId: String(intelligence.companyId),
        meetingId: String(intelligence.meetingId),
        proposal,
        actorId: job.payload?.actorId || ctx.session.ownerId,
        autoApplied: true,
        now: ctx.now,
        env: ctx.env,
      });
      intelligence.customerId = isValidObjectId(applied.customerId) ? applied.customerId : intelligence.customerId;
    } catch (error) {
      applyError = error;
    }
  }
  intelligence.crm = {
    status: applied ? 'applied' : 'proposed',
    autoApplied: Boolean(applied),
    requireValidation: !applied,
    proposal,
    applied: applied || null,
    appliedAt: applied?.appliedAt || null,
    error: applyError ? String(applyError.message || applyError).slice(0, 300) : '',
    updatedAt: ctx.now.toISOString(),
  };
  intelligence.markModified('crm');
  await recordStage(intelligence, 'CRM_UPDATE', {
    fallback: true,
    error: applyError,
  });
  intelligence.status = 'processing';
  await emitStageEvent({
    intelligence,
    stage: 'CRM_UPDATE',
    actorId: job.payload?.actorId || ctx.session.ownerId,
    traceId: job.payload?.traceId || ctx.session.traceId || '',
    options,
    payload: {
      meetingId: String(intelligence.meetingId),
      status: intelligence.crm.status,
      autoApplied: intelligence.crm.autoApplied,
      customerId: intelligence.customerId || null,
      proposalId: proposal.proposalId,
      tasks: proposal.tasks.length,
      opportunities: proposal.opportunities.length,
    },
  });
  await intelligence.save();
  const enqueueNext = options.enqueueNext !== false;
  if (enqueueNext) {
    await enqueueStageJob({
      companyId: String(intelligence.companyId),
      meetingId: String(intelligence.meetingId),
      type: NEXT_STAGE.CRM_UPDATE,
      actorId: job.payload?.actorId || ctx.session.ownerId,
      traceId: job.payload?.traceId || ctx.session.traceId || '',
      now: ctx.now,
    });
  }
  return {
    stage: 'CRM_UPDATE',
    status: 'completed',
    crmStatus: intelligence.crm.status,
    autoApplied: intelligence.crm.autoApplied,
    nextJobType: NEXT_STAGE.CRM_UPDATE,
  };
}

async function runMemoryStage({ job, ctx, intelligence, options = {} }) {
  const preprocessing = await ensurePreprocessing(intelligence, ctx, options);
  const understanding = await ensureUnderstanding(intelligence, ctx, preprocessing);
  const plainSummaries = privacyEncryptionService.decryptSummaries(intelligence.summaries || {}, { env: ctx.env });
  const entries = buildMemoryEntries({
    companyId: String(intelligence.companyId),
    meetingId: String(intelligence.meetingId),
    customerId: intelligence.customerId || ctx.session?.customerId || null,
    meeting: { ...ctx.session, customerName: ctx.customer?.name || '' },
    understanding,
    preprocessing,
    summaries: plainSummaries,
    actions: intelligence.actions || [],
    decisions: intelligence.decisions || [],
    risks: intelligence.risks || [],
    opportunities: intelligence.opportunities || [],
    participants: [...normalizeArray(ctx.participants), ...normalizeArray(ctx.session?.participants)],
    now: ctx.now,
  });
  const persisted = await persistMemoryEntries({
    entries,
    companyId: String(intelligence.companyId),
    meetingId: String(intelligence.meetingId),
    customerId: intelligence.customerId || ctx.session?.customerId || null,
    env: ctx.env || options.env || process.env,
    models: options.models || {},
  });
  intelligence.memoryIds = persisted.ids.map((id) => (isValidObjectId(id) ? id : null)).filter(Boolean);
  // Persisted memory entries are stored separately; keep IDs even when mocks return non ObjectId strings.
  intelligence.memoryIdsRaw = persisted.ids;
  intelligence.markModified('memoryIds');
  await recordStage(intelligence, 'MEMORY_UPDATE', {
    fallback: true,
    ai: null,
  });
  intelligence.status = 'processing';
  await emitStageEvent({
    intelligence,
    stage: 'MEMORY_UPDATE',
    actorId: job.payload?.actorId || ctx.session.ownerId,
    traceId: job.payload?.traceId || ctx.session.traceId || '',
    options,
    payload: {
      meetingId: String(intelligence.meetingId),
      memoryCount: persisted.ids.length,
      created: persisted.created.length,
      existing: persisted.existing.length,
      encrypted: persisted.encrypted,
      memoryIds: persisted.ids,
    },
  });
  await intelligence.save();
  const enqueueNext = options.enqueueNext !== false;
  if (enqueueNext) {
    await enqueueStageJob({
      companyId: String(intelligence.companyId),
      meetingId: String(intelligence.meetingId),
      type: NEXT_STAGE.MEMORY_UPDATE,
      actorId: job.payload?.actorId || ctx.session.ownerId,
      traceId: job.payload?.traceId || ctx.session.traceId || '',
      now: ctx.now,
    });
  }
  return {
    stage: 'MEMORY_UPDATE',
    status: 'completed',
    memoryCount: persisted.ids.length,
    created: persisted.created.length,
    existing: persisted.existing.length,
    encrypted: persisted.encrypted,
    nextJobType: NEXT_STAGE.MEMORY_UPDATE,
  };
}

async function runCoachStage({ job, ctx, intelligence, options = {} }) {
  const preprocessing = await ensurePreprocessing(intelligence, ctx, options);
  const understanding = await ensureUnderstanding(intelligence, ctx, preprocessing);
  const plainSummaries = privacyEncryptionService.decryptSummaries(intelligence.summaries || {}, { env: ctx.env });
  const insights = buildInsights({
    preprocessing,
    understanding,
    actions: intelligence.actions || [],
    decisions: intelligence.decisions || [],
    risks: intelligence.risks || [],
    opportunities: intelligence.opportunities || [],
    now: ctx.now,
  });
  const fallback = buildCoach({
    understanding,
    summaries: plainSummaries,
    actions: intelligence.actions || [],
    decisions: intelligence.decisions || [],
    risks: intelligence.risks || [],
    opportunities: intelligence.opportunities || [],
    insights,
    preprocessing,
    now: ctx.now,
  });
  const coachEnabled = ctx.settings?.coachEnabled !== false;
  let coach = fallback;
  let ai = { ok: false, data: null };
  if (coachEnabled) {
    ai = await tryAi({
      task: 'coach',
      operation: 'coach',
      input: buildPromptInput(ctx, preprocessing, {
        understanding,
        insights: {
          decisionsCount: insights.decisionsCount,
          actionsCount: insights.actionsCount,
          participationLevel: insights.participationLevel,
          speakingTime: insights.speakingTime,
          meetingScore: insights.meetingScore,
        },
        instruction: 'Génère un JSON de coaching : summary, strengths, mistakes, improvements, missedObjections, questionsToAsk, recommendations, confidence. Formule chaque élément comme une suggestion, jamais comme une certitude.',
      }),
      ctx,
      options,
    });
    if (ai.ok) {
      coach = normalizeCoach(ai.data, fallback);
      coach.generatedAt = ctx.now.toISOString();
    }
  }
  intelligence.insights = normalizeInsights(ai.ok ? ai.data : {}, insights);
  intelligence.markModified('insights');
  intelligence.coach = coach;
  intelligence.markModified('coach');
  intelligence.confidence = clampUnit(
    ((understanding.confidence || 0.6) + (intelligence.actions.length || intelligence.decisions.length ? 0.75 : 0.55)) / 2,
    understanding.confidence || 0.6
  );
  intelligence.status = 'ready';
  intelligence.completedAt = ctx.now;
  intelligence.errorMessage = '';
  await recordStage(intelligence, 'MEETING_COACH', {
    fallback: !ai.ok,
    ai: ai.ok ? ai : null,
    error: ai.ok || !coachEnabled ? null : ai.error,
  });
  intelligence.status = 'ready';
  await emitStageEvent({
    intelligence,
    stage: 'MEETING_COACH',
    actorId: job.payload?.actorId || ctx.session.ownerId,
    traceId: job.payload?.traceId || ctx.session.traceId || '',
    options,
    payload: {
      meetingId: String(intelligence.meetingId),
      coach: {
        strengthsCount: coach.strengths.length,
        mistakesCount: coach.mistakes.length,
        recommendationsCount: coach.recommendations.length,
        certainty: 'suggestion',
      },
      insights: {
        meetingScore: intelligence.insights.meetingScore,
        decisionsCount: intelligence.insights.decisionsCount,
        actionsCount: intelligence.insights.actionsCount,
        participationLevel: intelligence.insights.participationLevel,
      },
      notifications: {
        draft: true,
        notification: intelligence.followUps?.notification || null,
      },
    },
  });
  await intelligence.save();
  return {
    stage: 'MEETING_COACH',
    status: 'completed',
    fallback: !ai.ok,
    meetingScore: intelligence.insights.meetingScore,
    nextJobType: null,
  };
}

const STAGE_RUNNERS = Object.freeze({
  SUMMARY_GENERATION: runSummaryStage,
  ACTION_EXTRACTION: runActionStage,
  DECISION_EXTRACTION: runDecisionStage,
  RISK_ANALYSIS: runRiskStage,
  OPPORTUNITY_ANALYSIS: runOpportunityStage,
  CRM_UPDATE: runCrmStage,
  MEMORY_UPDATE: runMemoryStage,
  MEETING_COACH: runCoachStage,
});

async function processIntelligenceJob(job, options = {}) {
  if (!job || typeof job !== 'object') {
    const error = new Error('Job d’intelligence invalide.');
    error.status = 400;
    error.code = 'INVALID_INTELLIGENCE_JOB';
    throw error;
  }
  const stage = normalizeStage(job.type);
  if (!stage) {
    const error = new Error(`Type de job d’intelligence invalide : ${job?.type}`);
    error.status = 400;
    error.code = 'INVALID_INTELLIGENCE_JOB';
    throw error;
  }
  const companyId = String(job.companyId || job.payload?.companyId || '').trim();
  const meetingId = String(job.meetingId || job.payload?.meetingId || '').trim();
  if (!isValidObjectId(companyId) || !isValidObjectId(meetingId)) {
    const error = new Error('Identifiants entreprise/réunion invalides pour le job d’intelligence.');
    error.status = 400;
    error.code = 'INVALID_INTELLIGENCE_JOB';
    throw error;
  }
  const now = options.now ? normalizeNow(options.now) : normalizeNow(new Date());
  try {
    const ctx = await loadContext({ companyId, meetingId, env: options.env || process.env, now });
    ctx.companyId = companyId;
    ctx.plan = options.plan || 'free';
    let intelligence = await getOrCreateIntelligence({
      companyId,
      meetingId,
      session: ctx.session,
      transcript: ctx.transcript,
      now,
    });
    if (!ctx.hasTranscript) {
      const error = new Error('Aucune transcription disponible pour lancer l’intelligence de réunion.');
      error.status = 409;
      error.code = 'MEETING_TRANSCRIPT_REQUIRED';
      throw error;
    }
    const runner = STAGE_RUNNERS[stage];
    const result = await runner({ job, ctx, intelligence, options: { ...options, now }, loadCtx: ctx });
    return { ...result, meetingId, companyId };
  } catch (error) {
    // Mark the aggregate as failed for terminal errors (retries handled by the job service).
    try {
      const intelligence = await MeetingIntelligence.findOne({ companyId, meetingId });
      if (intelligence && !isCostGuardError(error)) {
        intelligence.status = 'failed';
        intelligence.errorMessage = String(error?.message || error).slice(0, 500);
        await intelligence.save();
      }
    } catch (_) {}
    throw error;
  }
}

module.exports = {
  INTELLIGENCE_JOB_TYPES,
  NEXT_STAGE,
  STAGE_EVENTS,
  STAGE_JOB_TYPES,
  STAGE_RUNNERS,
  emitStageEvent,
  enqueueIntelligencePipeline,
  enqueueStageJob,
  getOrCreateIntelligence,
  loadContext,
  normalizeStage,
  processIntelligenceJob,
  runActionStage,
  runCoachStage,
  runCrmStage,
  runDecisionStage,
  runMemoryStage,
  runOpportunityStage,
  runRiskStage,
  runSummaryStage,
  tryAi,
};
