const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const rbacService = require('../services/rbacService');
const auditLogService = require('../services/auditLogService');
const eventBusService = require('../services/eventBusService');
const eventOutboxService = require('../services/eventOutboxService');
const meetingFeatureFlagService = require('../services/meetingFeatureFlagService');
const meetingJobService = require('../services/meetingJobService');
const meetingMemoryService = require('../services/meetingMemoryService');
const meetingAnalyticsService = require('../services/meetingAnalyticsService');
const aiProviderService = require('../services/ai/aiProviderService');
const providers = require('../services/ai/providers');
const MeetingFeatureFlag = require('../models/MeetingFeatureFlag');
const MeetingEvent = require('../models/MeetingEvent');
const MeetingJob = require('../models/MeetingJob');
const MeetingMemory = require('../models/MeetingMemory');
const MeetingFile = require('../models/MeetingFile');
const MeetingAnalytics = require('../models/MeetingAnalytics');
const MeetingSession = require('../models/MeetingSession');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.sort = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

function loadRouter() {
  const routePath = require.resolve('../routes/meetingAiRoutes');
  delete require.cache[routePath];
  return require(routePath);
}

function getHandler(router, path, method) {
  const layer = router.stack.find((entry) => entry.route?.path === path && entry.route.methods[method]);
  assert.ok(layer, `route ${method.toUpperCase()} ${path} exists`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function ownerAccess(companyId, userId) {
  return {
    user: { _id: userId },
    company: { _id: companyId },
    isOwner: true,
    role: null,
  };
}

test('phase 1.5 models validate enums, defaults and indexes', () => {
  const companyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();

  const flag = new MeetingFeatureFlag({ key: 'aiSummary', scope: 'company', companyId });
  assert.equal(flag.validateSync(), undefined);
  assert.equal(flag.enabled, false);
  assert.equal(flag.beta, false);
  assert.ok(MeetingFeatureFlag.schema.indexes().some(
    ([keys, options]) => keys.key === 1 && keys.scope === 1 && options.unique
  ));
  assert.ok(new MeetingFeatureFlag({ key: 'aiSummary', scope: 'team' }).validateSync()?.errors?.scope);

  const event = new MeetingEvent({ type: 'meeting.created', companyId, meetingId });
  assert.equal(event.validateSync(), undefined);
  assert.equal(event.status, 'recorded');

  const job = new MeetingJob({ type: 'TRANSCRIPTION', companyId, meetingId });
  assert.equal(job.validateSync(), undefined);
  assert.equal(job.status, 'queued');
  assert.equal(job.maxAttempts, 3);
  assert.ok(new MeetingJob({ type: 'UNKNOWN' }).validateSync()?.errors?.type);

  const memory = new MeetingMemory({ companyId, content: 'Décision de lancement' });
  assert.equal(memory.validateSync(), undefined);
  assert.equal(memory.kind, 'summary');
  assert.ok(new MeetingMemory({ companyId }).validateSync()?.errors?.content);

  const file = new MeetingFile({ companyId, meetingId, type: 'audio', storageProvider: 'r2', size: 1024 });
  assert.equal(file.validateSync(), undefined);
  assert.equal(file.storageProvider, 'r2');
  assert.ok(new MeetingFile({ companyId, meetingId, type: 'hologram' }).validateSync()?.errors?.type);

  const analytics = new MeetingAnalytics({ companyId, periodKey: '2026-12' });
  assert.equal(analytics.validateSync(), undefined);
  assert.equal(analytics.plan, 'free');

  for (const status of ['running', 'completed', 'transcribing', 'analyzing', 'summarizing', 'archived', 'expired', 'failed']) {
    const session = new MeetingSession({ companyId, ownerId: userId, createdBy: userId, status });
    assert.equal(session.validateSync(), undefined, `${status} is a valid session status`);
  }
});

test('meeting feature flags merge global, company and user scopes in priority order', () => {
  const defaults = meetingFeatureFlagService.mergeMeetingFeatureFlags([]);
  assert.equal(defaults.smartBrief.enabled, true);
  assert.equal(defaults.smartBrief.source, 'default');
  assert.equal(defaults.aiSummary.enabled, false);
  assert.equal(defaults.voiceCommands.beta, true);

  const rows = [
    { key: 'aiSummary', scope: 'global', enabled: false, beta: false },
    { key: 'aiSummary', scope: 'company', enabled: true, beta: true },
    { key: 'aiSummary', scope: 'user', enabled: false, beta: true },
    { key: 'unknownFeature', scope: 'global', enabled: true },
  ];

  const companyOnly = meetingFeatureFlagService.mergeMeetingFeatureFlags(rows.slice(0, 2));
  assert.equal(companyOnly.aiSummary.enabled, true);
  assert.equal(companyOnly.aiSummary.beta, true);
  assert.equal(companyOnly.aiSummary.source, 'company');

  const withUser = meetingFeatureFlagService.mergeMeetingFeatureFlags(rows);
  assert.equal(withUser.aiSummary.enabled, false);
  assert.equal(withUser.aiSummary.source, 'user');
  assert.equal(withUser.unknownFeature, undefined);
});

test('meeting feature updates validate keys, booleans and beta', () => {
  assert.deepEqual(
    meetingFeatureFlagService.normalizeFeatureUpdates({ aiSummary: true, memory: false }),
    [{ key: 'aiSummary', enabled: true }, { key: 'memory', enabled: false }]
  );
  assert.deepEqual(
    meetingFeatureFlagService.normalizeFeatureUpdates([{ key: 'translation', enabled: true, beta: true }]),
    [{ key: 'translation', enabled: true, beta: true }]
  );
  assert.throws(() => meetingFeatureFlagService.normalizeFeatureUpdates({ unknownFeature: true }), { status: 400, code: 'INVALID_MEETING_FEATURE' });
  assert.throws(() => meetingFeatureFlagService.normalizeFeatureUpdates({ aiSummary: 'yes' }), { status: 400 });
  assert.throws(() => meetingFeatureFlagService.normalizeFeatureUpdates({}), { status: 400 });
  assert.throws(() => meetingFeatureFlagService.normalizeFeatureUpdates([{ key: 'aiSummary', enabled: true, beta: 'x' }]), { status: 400 });
});

test('meeting feature upserts scope the flag to company, user or global', async (context) => {
  const companyId = new mongoose.Types.ObjectId().toString();
  const userId = new mongoose.Types.ObjectId().toString();
  const calls = [];

  context.mock.method(MeetingFeatureFlag, 'findOneAndUpdate', async (filter, update, options) => {
    calls.push({ filter, update, options });
    return { ...filter, ...update.$set };
  });

  await meetingFeatureFlagService.updateMeetingFeatureFlags({
    companyId,
    userId,
    scope: 'company',
    features: { aiSummary: true },
    actorId: userId,
  });
  await meetingFeatureFlagService.updateMeetingFeatureFlags({
    companyId,
    userId,
    scope: 'user',
    features: [{ key: 'memory', enabled: true, beta: true }],
    actorId: userId,
  });
  await meetingFeatureFlagService.updateMeetingFeatureFlags({
    scope: 'global',
    features: { aiSummary: false },
  });

  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].filter, { key: 'aiSummary', scope: 'company', companyId, userId: null });
  assert.equal(calls[0].options.upsert, true);
  assert.equal(calls[0].update.$set.enabled, true);
  assert.equal(calls[0].update.$set.updatedBy, userId);

  assert.deepEqual(calls[1].filter, { key: 'memory', scope: 'user', companyId, userId });
  assert.equal(calls[1].update.$set.beta, true);

  assert.deepEqual(calls[2].filter, { key: 'aiSummary', scope: 'global', companyId: null, userId: null });

  await assert.rejects(
    () => meetingFeatureFlagService.updateMeetingFeatureFlags({ scope: 'team', features: { aiSummary: true } }),
    { status: 400 }
  );
});

test('resolveMeetingFeatures queries global, company and user flags for a company', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  let capturedFilter;
  context.mock.method(MeetingFeatureFlag, 'find', (filter) => {
    capturedFilter = filter;
    return query([
      { key: 'aiSummary', scope: 'global', enabled: false, beta: false },
      { key: 'aiSummary', scope: 'company', enabled: true, beta: false },
    ]);
  });

  const features = await meetingFeatureFlagService.resolveMeetingFeatures({ companyId, userId });
  assert.equal(features.aiSummary.enabled, true);
  assert.equal(features.aiSummary.source, 'company');
  assert.equal(capturedFilter.$or.length, 3);
  assert.equal(capturedFilter.key.$in.includes('liveTranscription'), true);
});

test('GET /meetings/features returns resolved flags with meetings:read', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  let permissionSeen = '';

  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ permission }) => {
    permissionSeen = permission;
    return ownerAccess(companyId, userId);
  });
  context.mock.method(meetingFeatureFlagService, 'resolveMeetingFeatures', async () => ({
    aiSummary: { key: 'aiSummary', enabled: true, beta: false, source: 'company' },
  }));

  const router = loadRouter();
  const handler = getHandler(router, '/features', 'get');
  const res = response();
  await handler({
    user: { uid: 'owner-firebase' },
    query: { companyId: String(companyId) },
  }, res);

  assert.equal(permissionSeen, 'meetings:read');
  assert.equal(res.statusCode, undefined);
  assert.equal(res.body.data.features.aiSummary.enabled, true);
  assert.equal(res.body.data.keys.includes('liveTranscription'), true);
});

test('PATCH /meetings/features requires settings permission, audits and guards global scope', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  let permissionSeen = '';
  let updateArgs = null;
  const auditEvents = [];
  const outboxEvents = [];

  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ permission }) => {
    permissionSeen = permission;
    return ownerAccess(companyId, userId);
  });
  context.mock.method(meetingFeatureFlagService, 'updateMeetingFeatureFlags', async (args) => {
    updateArgs = args;
    return [];
  });
  context.mock.method(eventOutboxService, 'createEvent', async (input) => {
    outboxEvents.push(input);
    return { ...input, _id: new mongoose.Types.ObjectId(), status: 'pending' };
  });
  context.mock.method(meetingFeatureFlagService, 'resolveMeetingFeatures', async () => ({
    aiSummary: { key: 'aiSummary', enabled: true, beta: false, source: 'company' },
  }));
  context.mock.method(auditLogService, 'logAuditEvent', async (_req, event) => {
    auditEvents.push(event);
    return true;
  });

  const router = loadRouter();
  const handler = getHandler(router, '/features', 'patch');
  const res = response();
  await handler({
    user: { uid: 'owner-firebase' },
    body: { companyId: String(companyId), features: { aiSummary: true } },
    ip: '127.0.0.1',
    get: () => 'test-agent',
  }, res);

  assert.equal(permissionSeen, 'meetings:settings:manage');
  assert.equal(res.statusCode, undefined);
  assert.equal(updateArgs.scope, 'company');
  assert.deepEqual(updateArgs.features, [{ key: 'aiSummary', enabled: true }]);
  assert.equal(res.body.data.updated[0], 'aiSummary');
  assert.equal(res.body.data.features.aiSummary.enabled, true);
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].action, 'meeting_feature_flag.update');
  assert.equal(auditEvents[0].entityType, 'meeting_feature_flag');
  assert.deepEqual(auditEvents[0].changedFields.sort(), ['enabled', 'featureKey', 'scope']);
  assert.equal(outboxEvents.length, 1);
  assert.equal(outboxEvents[0].eventType, 'meeting.feature.updated');
  assert.equal(outboxEvents[0].aggregateType, 'meeting_feature_flag');
  assert.equal(outboxEvents[0].aggregateId, String(companyId));
  assert.equal(outboxEvents[0].payload.meetingId, null);
  assert.equal(outboxEvents[0].payload.data.scope, 'company');

  updateArgs = null;
  const denied = response();
  await handler({
    user: { uid: 'not-super-admin' },
    body: { companyId: String(companyId), scope: 'global', features: { aiSummary: true } },
  }, denied);
  assert.equal(denied.statusCode, 403);
  assert.equal(updateArgs, null);

  const allowed = response();
  await handler({
    user: { uid: 'super-admin', superAdmin: true },
    body: { companyId: String(companyId), scope: 'global', features: [{ key: 'aiSummary', enabled: false, beta: true }] },
    ip: '127.0.0.1',
    get: () => 'test-agent',
  }, allowed);
  assert.equal(allowed.statusCode, undefined);
  assert.equal(updateArgs.scope, 'global');
  assert.equal(allowed.body.data.scope, 'global');
});

test('event bus publishes locally, through transports and persists events', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const actorId = new mongoose.Types.ObjectId();
  const created = [];
  const received = [];
  const wildcard = [];
  let transportEvent = null;

  context.mock.method(MeetingEvent, 'create', async (event) => {
    created.push(event);
    return event;
  });

  const unsubscribe = eventBusService.subscribeMeetingEvent('meeting.started', (event) => received.push(event));
  const unsubscribeAll = eventBusService.subscribeMeetingEvent('*', (event) => wildcard.push(event));
  const unregister = eventBusService.registerEventTransport('test', {
    publish: async (event) => { transportEvent = event; },
  });

  const event = eventBusService.publishMeetingEvent('meeting.started', {
    companyId,
    meetingId,
    actorId,
    payload: { durationSec: 5 },
  });
  assert.equal(event.type, 'meeting.started');
  assert.equal(event.payload.durationSec, 5);

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(created.length, 1);
  assert.equal(created[0].type, 'meeting.started');
  assert.equal(received.length, 1);
  assert.equal(wildcard.length, 1);
  assert.equal(transportEvent.type, 'meeting.started');

  assert.throws(() => eventBusService.publishMeetingEvent('meeting.unknown', {}), { code: 'INVALID_MEETING_EVENT' });

  unsubscribe();
  eventBusService.publishMeetingEvent('meeting.started', { persist: false });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(received.length, 1);
  assert.equal(wildcard.length, 2);

  unsubscribeAll();
  unregister();
});

test('meeting jobs normalize enqueue input and reject unknown types', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const created = [];
  context.mock.method(MeetingJob, 'create', async (input) => {
    created.push(input);
    return { ...input, _id: new mongoose.Types.ObjectId() };
  });

  const now = new Date('2026-12-17T10:00:00.000Z');
  await meetingJobService.enqueueMeetingJob({
    type: 'transcription',
    companyId,
    meetingId,
    payload: { meetingId: String(meetingId) },
    jobKey: 'transcription:1',
    now,
  });

  assert.equal(created.length, 1);
  assert.equal(created[0].type, 'TRANSCRIPTION');
  assert.equal(created[0].status, 'queued');
  assert.equal(created[0].attempts, 0);
  assert.equal(created[0].maxAttempts, 3);
  assert.equal(created[0].runAt.getTime(), now.getTime());
  assert.deepEqual(created[0].payload, { meetingId: String(meetingId) });
  assert.equal(created[0].logs.length, 1);

  await assert.rejects(() => meetingJobService.enqueueMeetingJob({ type: 'UNKNOWN' }), { status: 400 });
  await assert.rejects(() => meetingJobService.enqueueMeetingJob({ type: 'TRANSCRIPTION', maxAttempts: 11 }), { status: 400 });
});

test('meeting job processing records success, retries and final failure', async () => {
  const t0 = new Date('2026-12-17T10:00:00.000Z');
  const t1 = new Date('2026-12-17T10:00:01.500Z');

  const successJob = { attempts: 0, maxAttempts: 3, status: 'queued', logs: [] };
  const success = await meetingJobService.processMeetingJob(
    successJob,
    async () => ({ summary: 'ok' }),
    { now: t0, finishedAt: t1 }
  );
  assert.equal(success.status, 'completed');
  assert.equal(successJob.attempts, 1);
  assert.equal(successJob.status, 'completed');
  assert.equal(successJob.durationMs, 1500);
  assert.equal(successJob.result.summary, 'ok');
  assert.match(successJob.logs.at(-1).message, /completed/);

  const retryJob = { attempts: 0, maxAttempts: 2, status: 'queued', logs: [] };
  const failedOnce = await meetingJobService.processMeetingJob(
    retryJob,
    async () => { throw Object.assign(new Error('Provider down'), { code: 'AI_PROVIDER_UNAVAILABLE' }); },
    { now: t0, finishedAt: t1 }
  );
  assert.equal(failedOnce.status, 'retrying');
  assert.equal(retryJob.status, 'retrying');
  assert.equal(retryJob.error, 'Provider down');
  assert.equal(retryJob.errorCode, 'AI_PROVIDER_UNAVAILABLE');
  assert.equal(retryJob.runAt.getTime(), t0.getTime() + meetingJobService.DEFAULT_RETRY_DELAY_MS);
  assert.equal(retryJob.attempts, 1);

  const failedTwice = await meetingJobService.processMeetingJob(
    retryJob,
    async () => { throw Object.assign(new Error('Provider still down'), { code: 'AI_PROVIDER_UNAVAILABLE' }); },
    { now: t1, finishedAt: new Date(t1.getTime() + 500) }
  );
  assert.equal(failedTwice.status, 'failed');
  assert.equal(retryJob.status, 'failed');
  assert.equal(retryJob.attempts, 2);

  assert.equal(meetingJobService.computeRetryDelayMs(1), 30_000);
  assert.equal(meetingJobService.computeRetryDelayMs(2), 60_000);
  assert.equal(meetingJobService.computeRetryDelayMs(20), meetingJobService.MAX_RETRY_DELAY_MS);
});

test('AI provider configuration resolves defaults, overrides and fallback', () => {
  const defaults = aiProviderService.resolveMeetingAiConfig({}, {});
  assert.equal(defaults.provider, 'openai');
  assert.equal(defaults.model, 'gpt-4o-mini');
  assert.equal(defaults.fallbackProvider, '');
  assert.equal(defaults.fallbackModel, '');
  assert.equal(defaults.temperature, 0.3);
  assert.equal(defaults.maxTokens, 1200);
  assert.equal(defaults.language, 'fr');

  const configured = aiProviderService.resolveMeetingAiConfig({
    provider: ' Claude ',
    model: 'claude-3-5-sonnet',
    fallbackProvider: 'OPENAI',
    fallbackModel: 'gpt-4o-mini',
    temperature: '0.5',
    maxTokens: '2048',
    language: 'FR',
  }, {});
  assert.deepEqual(configured, {
    provider: 'claude',
    model: 'claude-3-5-sonnet',
    fallbackProvider: 'openai',
    fallbackModel: 'gpt-4o-mini',
    temperature: 0.5,
    maxTokens: 2048,
    language: 'fr',
  });

  const fromEnv = aiProviderService.resolveMeetingAiConfig({}, {
    MEETING_AI_PROVIDER: 'gemini',
    MEETING_AI_MODEL: 'gemini-pro',
    MEETING_AI_FALLBACK_PROVIDER: 'local',
    MEETING_AI_LANGUAGE: 'en',
  });
  assert.equal(fromEnv.provider, 'gemini');
  assert.equal(fromEnv.model, 'gemini-pro');
  assert.equal(fromEnv.fallbackProvider, 'local');
  assert.equal(fromEnv.fallbackModel, 'llama3.1:8b');
  assert.equal(fromEnv.language, 'en');

  const chain = aiProviderService.buildProviderChain(configured);
  assert.equal(chain.length, 2);
  assert.equal(chain[0].role, 'primary');
  assert.equal(chain[1].role, 'fallback');
  assert.equal(chain[1].provider, 'openai');
  assert.equal(aiProviderService.buildProviderChain(defaults).length, 1);

  assert.throws(() => aiProviderService.resolveMeetingAiConfig({ provider: 'unknown' }, {}), { code: 'AI_PROVIDER_UNKNOWN' });
  assert.throws(() => aiProviderService.resolveMeetingAiConfig({ temperature: 3 }, {}), { code: 'AI_CONFIG_INVALID' });
  assert.throws(() => aiProviderService.resolveMeetingAiConfig({ maxTokens: 12 }, {}), { code: 'AI_CONFIG_INVALID' });
  assert.throws(() => aiProviderService.resolveMeetingAiConfig({ language: 'french' }, {}), { code: 'AI_CONFIG_INVALID' });

  for (const name of ['openai', 'gemini', 'claude', 'deepseek', 'local']) {
    assert.equal(Boolean(providers[name]?.defaultModel), true, `${name} provider is registered`);
  }
});

test('AI provider requests cover summary and transcription without network calls', () => {
  const summaryRequest = aiProviderService.createTaskRequest(
    'generateSummary',
    { transcript: 'Bonjour' },
    { provider: 'openai', model: 'gpt-4o-mini', temperature: 0.2, maxTokens: 800, language: 'en' },
    {}
  );
  assert.equal(summaryRequest.task, 'summary');
  assert.equal(summaryRequest.request.kind, 'chat');
  assert.equal(summaryRequest.request.model, 'gpt-4o-mini');
  assert.equal(summaryRequest.request.temperature, 0.2);
  assert.equal(summaryRequest.request.maxTokens, 800);
  assert.equal(summaryRequest.request.language, 'en');
  assert.equal(summaryRequest.request.messages.length, 2);
  assert.match(summaryRequest.request.messages[0].content, /en/);

  const transcriptionRequest = aiProviderService.createTaskRequest(
    'transcribeAudio',
    { audioUrl: 'https://example.test/audio.ogg', durationSec: 120 },
    { provider: 'openai', model: 'whisper-1', language: 'fr' },
    {}
  );
  assert.equal(transcriptionRequest.task, 'transcription');
  assert.equal(transcriptionRequest.request.kind, 'transcription');
  assert.equal(transcriptionRequest.request.model, 'whisper-1');
  assert.equal(transcriptionRequest.request.audioUrl, 'https://example.test/audio.ogg');
  assert.equal(transcriptionRequest.request.durationSec, 120);
});

test('AI provider execution falls back to the secondary provider and reports failures', async () => {
  const calls = [];
  const result = await aiProviderService.generateSummary(
    { transcript: 'Bonjour' },
    { provider: 'openai', model: 'gpt-4o-mini', fallbackProvider: 'claude', fallbackModel: 'claude-3-5-sonnet', language: 'fr' },
    {
      env: {},
      executors: {
        openai: async () => {
          calls.push('openai');
          throw Object.assign(new Error('timeout'), { code: 'AI_TIMEOUT', status: 504 });
        },
        claude: async (request) => {
          calls.push('claude');
          return { summary: 'Résumé', model: request.model };
        },
      },
    }
  );

  assert.deepEqual(calls, ['openai', 'claude']);
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'claude');
  assert.equal(result.model, 'claude-3-5-sonnet');
  assert.equal(result.role, 'fallback');
  assert.equal(result.attempts, 2);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].provider, 'openai');
  assert.equal(result.failures[0].code, 'AI_TIMEOUT');
  assert.equal(result.result.summary, 'Résumé');

  await assert.rejects(
    () => aiProviderService.analyzeMeeting(
      { transcript: 'Bonjour' },
      { provider: 'openai', fallbackProvider: 'claude' },
      {
        env: {},
        executors: {
          openai: async () => { throw Object.assign(new Error('down'), { code: 'FAIL_1' }); },
          claude: async () => { throw Object.assign(new Error('down'), { code: 'FAIL_2' }); },
        },
      }
    ),
    (error) => {
      assert.equal(error.code, 'AI_PROVIDER_UNAVAILABLE');
      assert.equal(error.status, 503);
      assert.equal(error.failures.length, 2);
      assert.deepEqual(error.failures.map((failure) => failure.code), ['FAIL_1', 'FAIL_2']);
      return true;
    }
  );

  await assert.rejects(
    () => aiProviderService.generateSummary({}, {}, { env: {} }),
    (error) => {
      assert.equal(error.code, 'AI_PROVIDER_UNAVAILABLE');
      assert.equal(error.failures[0].code, 'AI_PROVIDER_DISABLED');
      return true;
    }
  );

  await assert.rejects(() => aiProviderService.executeTask('unknownTask', {}, {}), { code: 'AI_TASK_UNKNOWN' });
});

test('meeting analytics records incremental usage and validates input', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  let captured;
  context.mock.method(MeetingAnalytics, 'findOneAndUpdate', (filter, update, options) => {
    captured = { filter, update, options };
    return query({ companyId, ...update.$inc, plan: update.$set.plan });
  });

  const doc = await meetingAnalyticsService.recordMeetingAnalytics({
    companyId: String(companyId),
    periodKey: '2026-12',
    plan: 'pro',
    meetingsCount: 1,
    totalDurationSec: 1800,
    aiMinutesUsed: 30,
    tokensInput: 1200,
    tokensOutput: 400,
    aiCostUsd: 0.22,
    errorsCount: 0,
    latencyMsTotal: 2500,
    latencySamples: 2,
  });

  assert.equal(captured.filter.periodKey, '2026-12');
  assert.equal(captured.options.upsert, true);
  assert.equal(captured.update.$set.plan, 'pro');
  assert.equal(captured.update.$inc.meetingsCount, 1);
  assert.equal(captured.update.$inc.aiMinutesUsed, 30);
  assert.equal(captured.update.$inc.tokensInput, 1200);
  assert.equal(captured.update.$inc.errorsCount, undefined);
  assert.equal(doc.plan, 'pro');

  assert.equal(meetingAnalyticsService.computeAverageLatency({ latencyMsTotal: 2500, latencySamples: 4 }), 625);
  assert.equal(meetingAnalyticsService.computeAverageLatency({}), 0);
  assert.equal(meetingAnalyticsService.resolvePlanLimits('pro').monthlyMinutes, 300);
  assert.equal(meetingAnalyticsService.resolvePlanLimits('enterprise').monthlyMinutes, null);
  assert.equal(meetingAnalyticsService.resolvePlanLimits('unknown'), null);

  assert.throws(
    () => meetingAnalyticsService.normalizeAnalyticsInput({ companyId: String(companyId), meetingsCount: -1 }),
    { status: 400 }
  );
  assert.throws(
    () => meetingAnalyticsService.normalizeAnalyticsInput({ companyId: String(companyId), plan: 'gold' }),
    { status: 400 }
  );
  assert.throws(
    () => meetingAnalyticsService.normalizeAnalyticsInput({ companyId: 'bad', meetingsCount: 1 }),
    { status: 400 }
  );

  context.mock.method(MeetingAnalytics, 'find', () => query([{ periodKey: '2026-12' }]));
  const rows = await meetingAnalyticsService.getMeetingAnalytics({ companyId: String(companyId), limit: 6 });
  assert.equal(rows.length, 1);
});

test('meeting memory creates hashed entries, lists by company and archives scoped records', async (context) => {
  const companyId = new mongoose.Types.ObjectId().toString();
  const customerId = new mongoose.Types.ObjectId().toString();
  const memoryId = new mongoose.Types.ObjectId().toString();
  const created = [];

  context.mock.method(MeetingMemory, 'create', async (input) => {
    created.push(input);
    return { ...input, _id: new mongoose.Types.ObjectId() };
  });
  context.mock.method(MeetingMemory, 'find', () => query([{ content: 'Décision de lancement' }]));
  let archiveCall = null;
  context.mock.method(MeetingMemory, 'findOneAndUpdate', async (filter, update, options) => {
    archiveCall = { filter, update, options };
    return { _id: memoryId, status: 'archived' };
  });

  const entry = await meetingMemoryService.createMeetingMemoryEntry({
    companyId,
    customerId,
    kind: 'decision',
    title: ' Lancement ',
    content: '  Décision de lancement  ',
    tags: ['client', 'client', ' projet '],
    importance: 0.9,
  });

  assert.equal(created.length, 1);
  assert.equal(created[0].title, 'Lancement');
  assert.equal(created[0].content, 'Décision de lancement');
  assert.deepEqual(created[0].tags, ['client', 'projet']);
  assert.equal(created[0].kind, 'decision');
  assert.equal(created[0].importance, 0.9);
  assert.match(created[0].contentHash, /^[a-f0-9]{64}$/);
  assert.equal(entry.contentHash, created[0].contentHash);

  assert.equal(
    meetingMemoryService.buildMemoryEmbeddingText({ title: 'T', content: 'C', tags: ['a'] }),
    'T\nC\na'
  );

  const rows = await meetingMemoryService.listMeetingMemory({ companyId, customerId, limit: 500 });
  assert.equal(rows.length, 1);

  const archived = await meetingMemoryService.archiveMeetingMemoryEntry({ companyId, memoryId });
  assert.equal(archived.status, 'archived');
  assert.equal(archiveCall.filter.companyId, companyId);
  assert.equal(archiveCall.update.$set.status, 'archived');

  assert.throws(() => meetingMemoryService.normalizeMeetingMemoryInput({ companyId, content: '   ' }), { status: 400 });
  assert.throws(() => meetingMemoryService.normalizeMeetingMemoryInput({ companyId: 'bad', content: 'x' }), { status: 400 });
  assert.throws(() => meetingMemoryService.normalizeMeetingMemoryInput({ companyId, content: 'x', kind: 'gossip' }), { status: 400 });
  assert.throws(() => meetingMemoryService.normalizeMeetingMemoryInput({ companyId, content: 'x', confidence: 2 }), { status: 400 });
  await assert.rejects(() => meetingMemoryService.archiveMeetingMemoryEntry({ companyId, memoryId: 'bad' }), { status: 400 });
});

test('meeting feature flag updates are auditable', () => {
  const record = auditLogService.buildAuditLogRecord(
    { ip: '127.0.0.1', get: () => 'test-agent' },
    {
      scope: 'company',
      companyId: 'company-id',
      actorId: 'actor-id',
      action: 'meeting_feature_flag.update',
      entityType: 'meeting_feature_flag',
      entityId: 'company-id',
      changedFields: ['featureKey', 'enabled', 'beta', 'scope', 'unknownField'],
    }
  );
  assert.equal(record.action, 'meeting_feature_flag.update');
  assert.equal(record.entityType, 'meeting_feature_flag');
  assert.deepEqual(record.changedFields, ['featureKey', 'enabled', 'beta', 'scope']);
});
