const aiProviderService = require('../ai/aiProviderService');
const aiCostGuardService = require('../aiCostGuardService');
const aiRequestLogService = require('../aiRequestLogService');
const meetingMetricsService = require('../meetingMetricsService');
const meetingAnalyticsService = require('../meetingAnalyticsService');
const privacyPolicyService = require('../privacy/privacyPolicyService');
const privacyConsentService = require('../privacy/privacyConsentService');
const { resolveAiProviderAuthorization, normalizePolicy } = require('../privacy/privacyProfiles');
const { redactText, redactValue } = require('../privacy/dataRedactionService');
const { recordPrivacyEvent, PRIVACY_EVENT_TYPES } = require('../privacy/privacyAuditService');
const { clampUnit, countWords, normalizeNow, parseJsonValue, round } = require('./utils');

const COST_GUARD_ERROR_CODES = new Set([
  'AI_USAGE_LIMIT_EXCEEDED',
  'AI_COST_LIMIT_EXCEEDED',
  'MEETING_DURATION_EXCEEDED',
  'MAX_TRANSCRIPTION_MINUTES_EXCEEDED',
  'AI_RATE_LIMIT_PER_USER_EXCEEDED',
  'AI_RATE_LIMIT_PER_COMPANY_EXCEEDED',
  'AI_PROVIDER_LIMIT_EXCEEDED',
  'AI_INPUT_TOKEN_LIMIT_EXCEEDED',
  'AI_OUTPUT_TOKEN_LIMIT_EXCEEDED',
  'INVALID_AI_GUARD_INPUT',
  'INVALID_MEETING_PLAN',
  'AI_GUARD_CONFIG_INVALID',
]);

const TASK_METRIC_OPERATIONS = Object.freeze({
  summary: 'summary',
  task_extraction: 'task_extraction',
  analysis: 'analysis',
  coach: 'coach',
  memory_update: 'memory_update',
  transcription: 'transcription',
});
const ALLOWED_METRIC_OPERATIONS = new Set(['transcription', 'summary', 'task_extraction', 'analysis', 'coach', 'memory_update', 'other']);

function normalizeMetricOperation(operation, task) {
  const requested = String(operation || TASK_METRIC_OPERATIONS[task] || 'analysis').trim().toLowerCase();
  if (ALLOWED_METRIC_OPERATIONS.has(requested)) return requested;
  return TASK_METRIC_OPERATIONS[task] || 'analysis';
}

function isCostGuardError(error) {
  return Boolean(error && COST_GUARD_ERROR_CODES.has(String(error.code || '')));
}

async function safeCall(fn) {
  try {
    await fn();
  } catch (_) {
    // Logging and metrics must never change the pipeline result.
  }
}

function estimateTokensInput(input, transcriptText) {
  const raw = transcriptText !== undefined ? String(transcriptText || '') : JSON.stringify(input || {});
  const words = countWords(raw);
  return Math.min(200000, Math.max(64, Math.ceil(Math.max(raw.length / 4, words * 1.3))));
}

function resolveAiSettings(settings = {}, options = {}) {
  const source = settings && typeof settings === 'object' ? settings : {};
  const env = options.env || process.env;
  const resolved = {
    provider: source.provider || env.MEETING_AI_PROVIDER || 'openai',
    model: source.model || env.MEETING_AI_MODEL || '',
    fallbackProvider: source.fallbackProvider || env.MEETING_AI_FALLBACK_PROVIDER || '',
    fallbackModel: source.fallbackModel || env.MEETING_AI_FALLBACK_MODEL || '',
    temperature: source.temperature,
    maxTokens: source.maxTokens,
    language: source.language || env.MEETING_AI_LANGUAGE || 'fr',
  };
  return resolved;
}

// Every intelligence AI call goes through:
// aiCostGuardService -> aiProviderService -> MeetingAIRequestLog + MeetingAIMetrics + MeetingAnalytics.
async function runIntelligenceAiTask({
  task,
  operation = null,
  input = {},
  settings = {},
  companyId,
  meetingId = null,
  userId = null,
  plan = 'free',
  transcriptText = '',
  tokensInput = null,
  tokensOutput = null,
  options = {},
  now = new Date(),
} = {}) {
  const env = options.env || process.env;
  const at = normalizeNow(now);
  const resolvedSettings = resolveAiSettings(settings, options);
  const metricOperation = normalizeMetricOperation(operation, task);
  const privacyContext = options.privacy && typeof options.privacy === 'object' ? options.privacy : {};
  const privacyPolicy = privacyContext.policy || options.privacyPolicy
    ? normalizePolicy(privacyContext.policy || options.privacyPolicy)
    : await privacyPolicyService.resolveRuntimePolicy({
      companyId,
      meetingId,
      session: privacyContext.session || null,
      settings,
      models: privacyContext.models || null,
    });
  const privacyEventBase = {
    companyId,
    meetingId,
    actorId: userId,
    profileKey: privacyPolicy.profileKey,
    aiMode: privacyPolicy.aiMode,
    resourceType: 'meeting_ai_request',
    resourceId: String(meetingId || companyId || ''),
    entityType: 'meeting_intelligence',
    entityId: String(meetingId || companyId || ''),
  };
  let aiConfig;
  try {
    aiConfig = aiProviderService.resolveMeetingAiConfig(resolvedSettings, env);
  } catch (error) {
    throw error;
  }
  const providersToCheck = [aiConfig.provider, aiConfig.fallbackProvider].filter(Boolean);
  for (const providerName of providersToCheck) {
    const authorization = resolveAiProviderAuthorization(privacyPolicy, providerName);
    if (!authorization.allowed) {
      const privacyError = new Error(authorization.message);
      privacyError.code = authorization.code;
      privacyError.status = 403;
      privacyError.profileKey = privacyPolicy.profileKey;
      privacyError.aiMode = privacyPolicy.aiMode;
      await recordPrivacyEvent({
        ...privacyEventBase,
        provider: providerName,
        eventType: PRIVACY_EVENT_TYPES.AI_BLOCKED,
        action: 'meeting.ai.provider_blocked',
        outcome: 'blocked',
        reasonCode: authorization.code,
        message: authorization.message,
        metadata: { operation: metricOperation, task, provider: providerName },
      }, { models: privacyContext.models || {} });
      throw privacyError;
    }
  }
  const shouldVerifyConsent = privacyContext.enforceConsent === true
    || privacyContext.enforce === true
    || privacyContext.consents !== undefined
    || privacyContext.participants !== undefined;
  if (shouldVerifyConsent) {
    await privacyConsentService.verifyProcessing({
      companyId,
      meetingId,
      action: 'ai',
      provider: aiConfig.provider,
      session: privacyContext.session || null,
      settings,
      policy: privacyPolicy,
      consents: privacyContext.consents,
      participants: privacyContext.participants,
      models: privacyContext.models || null,
      req: privacyContext.req || null,
      actorId: userId,
      now: at,
      audit: privacyContext.audit !== false,
      resourceType: 'meeting_ai_request',
      resourceId: String(meetingId || companyId || ''),
      metadata: { operation: metricOperation, task },
    });
  } else if (privacyPolicy.profileKey !== 'standard' && privacyContext.audit !== false) {
    await recordPrivacyEvent({
      ...privacyEventBase,
      provider: aiConfig.provider,
      eventType: PRIVACY_EVENT_TYPES.AI_ALLOWED,
      action: 'meeting.ai.allowed',
      outcome: 'allowed',
      message: 'Appel IA autorisé selon la politique de confidentialité.',
      metadata: { operation: metricOperation, task, provider: aiConfig.provider },
    }, { models: privacyContext.models || {} });
  }
  let providerInput = input;
  let providerTranscriptText = transcriptText;
  if (privacyPolicy.masking?.useRedactedTextForAi) {
    const redactionConfig = {
      ...privacyPolicy.masking,
      mode: privacyPolicy.masking.mode === 'report' ? 'mask' : privacyPolicy.masking.mode,
      customCategories: privacyPolicy.customCategories || {},
      knownNames: privacyContext.knownNames || [],
    };
    providerInput = redactValue(input, redactionConfig);
    providerTranscriptText = redactText(transcriptText, redactionConfig).redactedText;
  }
  const estimatedInput = tokensInput !== null && tokensInput !== undefined
    ? Math.max(0, Number(tokensInput) || 0)
    : estimateTokensInput(providerInput, providerTranscriptText);
  const estimatedOutput = tokensOutput !== null && tokensOutput !== undefined
    ? Math.max(0, Number(tokensOutput) || 0)
    : Math.min(32000, Math.max(64, Number(aiConfig.maxTokens) || 1200));
  const startedMs = Date.now();

  let guard;
  try {
    guard = await aiCostGuardService.blockExpensiveOperation({
      companyId,
      userId,
      plan,
      operation: metricOperation,
      provider: aiConfig.provider,
      model: aiConfig.model,
      tokensInput: estimatedInput,
      tokensOutput: estimatedOutput,
      env,
      now: at,
      ...(options.guard || {}),
    });
  } catch (error) {
    await safeCall(() => aiRequestLogService.recordAIRequest({
      companyId,
      meetingId,
      userId,
      provider: aiConfig.provider,
      model: aiConfig.model,
      operation: metricOperation,
      tokensInput: estimatedInput,
      tokensOutput: 0,
      duration: 0,
      cost: 0,
      status: 'blocked',
      error: String(error?.code || error?.message || 'blocked').slice(0, 500),
    }));
    await safeCall(() => meetingMetricsService.recordAIMetric({
      companyId,
      operation: metricOperation,
      durationMs: 0,
      costUsd: 0,
      success: false,
      provider: aiConfig.provider,
      now: at,
    }));
    throw error;
  }

  try {
    const execution = await aiProviderService.executeTask(task, providerInput, resolvedSettings, {
      env,
      executors: options.executors,
      executor: options.executor,
      fetch: options.fetch,
    });
    const durationMs = Math.max(0, Date.now() - startedMs);
    const parsed = parseJsonValue(execution.result);
    const data = parsed !== null ? parsed : execution.result;
    const costUsd = Number.isFinite(Number(guard?.estimatedCostUsd))
      ? round(Number(guard.estimatedCostUsd), 6)
      : round(aiCostGuardService.estimateCost({
        provider: execution.provider,
        model: execution.model,
        operation: metricOperation,
        tokensInput: estimatedInput,
        tokensOutput: estimatedOutput,
      }).totalCostUsd, 6);

    await safeCall(() => aiRequestLogService.recordAIRequest({
      companyId,
      meetingId,
      userId,
      provider: execution.provider,
      model: execution.model,
      operation: metricOperation,
      tokensInput: estimatedInput,
      tokensOutput: estimatedOutput,
      duration: durationMs,
      cost: costUsd,
      status: 'success',
      error: '',
    }));
    await safeCall(() => meetingMetricsService.recordAIMetric({
      companyId,
      operation: metricOperation,
      durationMs,
      costUsd,
      success: true,
      provider: execution.provider,
      now: at,
    }));
    await safeCall(() => meetingAnalyticsService.recordMeetingAnalytics({
      companyId,
      plan,
      aiCostUsd: costUsd,
      latencyMsTotal: durationMs,
      latencySamples: 1,
      now: at,
    }));

    return {
      ok: true,
      data,
      raw: execution.result,
      task: execution.task,
      provider: execution.provider,
      model: execution.model,
      role: execution.role,
      attempts: execution.attempts,
      failures: execution.failures,
      durationMs,
      costUsd,
      confidence: clampUnit(guard?.estimate?.confidence, 0.75),
    };
  } catch (error) {
    const durationMs = Math.max(0, Date.now() - startedMs);
    await safeCall(() => aiRequestLogService.recordAIRequest({
      companyId,
      meetingId,
      userId,
      provider: error?.failures?.[0]?.provider || aiConfig.provider,
      model: aiConfig.model,
      operation: metricOperation,
      tokensInput: estimatedInput,
      tokensOutput: 0,
      duration: durationMs,
      cost: 0,
      status: 'failed',
      error: String(error?.code || error?.message || 'AI failed').slice(0, 500),
    }));
    await safeCall(() => meetingMetricsService.recordAIMetric({
      companyId,
      operation: metricOperation,
      durationMs,
      costUsd: 0,
      success: false,
      provider: error?.failures?.[0]?.provider || aiConfig.provider,
      now: at,
    }));
    throw error;
  }
}

module.exports = {
  COST_GUARD_ERROR_CODES,
  estimateTokensInput,
  isCostGuardError,
  normalizeMetricOperation,
  resolveAiSettings,
  runIntelligenceAiTask,
};
