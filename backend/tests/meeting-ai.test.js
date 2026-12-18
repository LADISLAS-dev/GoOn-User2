const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const rbacService = require('../services/rbacService');
const auditLogService = require('../services/auditLogService');
const eventOutboxService = require('../services/eventOutboxService');
const meetingAiService = require('../services/meetingAiService');
const MeetingSession = require('../models/MeetingSession');
const MeetingParticipant = require('../models/MeetingParticipant');
const MeetingConsent = require('../models/MeetingConsent');
const MeetingUsage = require('../models/MeetingUsage');
const MeetingSettings = require('../models/MeetingSettings');
const Customer = require('../models/Customer');
const BusinessTask = require('../models/BusinessTask');
const BusinessDocument = require('../models/BusinessDocument');
const Invoice = require('../models/Invoice');
const Appointment = require('../models/Appointment');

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

test('meeting AI session normalization validates bounded fields and defaults', () => {
  const appointmentId = new mongoose.Types.ObjectId().toString();
  const session = meetingAiService.normalizeMeetingSessionInput({
    title: '  Visite chantier  ',
    kind: 'call',
    objectives: ' Valider le devis ',
    appointmentId,
    scheduledAt: '2026-12-20T10:00:00.000Z',
    retentionDays: 90,
    recordingRetentionDays: 0,
  });

  assert.equal(session.title, 'Visite chantier');
  assert.equal(session.kind, 'call');
  assert.equal(session.language, 'fr');
  assert.equal(session.objectives, 'Valider le devis');
  assert.equal(session.appointmentId, appointmentId);
  assert.equal(session.customerId, null);
  assert.ok(session.scheduledAt instanceof Date);
  assert.equal(session.retentionDays, 90);
  assert.equal(session.recordingRetentionDays, 0);
  assert.equal(session.providerPolicy, 'default');

  const defaults = meetingAiService.normalizeMeetingSessionInput({}, {
    defaults: { retentionDays: 45, recordingRetentionDays: 7 },
  });
  assert.equal(defaults.retentionDays, 45);
  assert.equal(defaults.recordingRetentionDays, 7);
  assert.equal(defaults.kind, 'in_person');

  const patch = meetingAiService.normalizeMeetingSessionInput({ title: ' Nouveau titre ', unknown: 'x' }, { partial: true });
  assert.deepEqual(Object.keys(patch), ['title']);
  assert.equal(patch.title, 'Nouveau titre');

  assert.throws(() => meetingAiService.normalizeMeetingSessionInput({ kind: 'telepathy' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSessionInput({ language: 'french1' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSessionInput({ appointmentId: 'bad-id' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSessionInput({ scheduledAt: 'next week' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSessionInput({ retentionDays: -1 }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSessionInput({ recordingRetentionDays: 99999 }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSessionInput(null), { status: 400 });
});

test('meeting AI settings normalization validates booleans and retention bounds', () => {
  const settings = meetingAiService.normalizeMeetingSettingsInput({
    suggestionsEnabled: false,
    coachEnabled: true,
    retentionDays: 90,
    providerPolicy: '  private  ',
  });
  assert.deepEqual(settings, {
    suggestionsEnabled: false,
    coachEnabled: true,
    retentionDays: 90,
    providerPolicy: 'private',
  });
  assert.deepEqual(meetingAiService.normalizeMeetingSettingsInput({ providerPolicy: '' }), { providerPolicy: 'default' });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ coachEnabled: 'yes' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ retentionDays: 5000 }), { status: 400 });
});

test('meeting AI settings normalize provider, model, fallback, temperature, maxTokens and language', () => {
  const settings = meetingAiService.normalizeMeetingSettingsInput({
    provider: ' OpenAI ',
    model: ' gpt-4o-mini ',
    fallbackProvider: 'Claude',
    fallbackModel: 'claude-3-5-sonnet',
    temperature: '0.7',
    maxTokens: '2048',
    language: 'FR',
  });
  assert.deepEqual(settings, {
    provider: 'openai',
    model: 'gpt-4o-mini',
    fallbackProvider: 'claude',
    fallbackModel: 'claude-3-5-sonnet',
    temperature: 0.7,
    maxTokens: 2048,
    language: 'fr',
  });
  assert.deepEqual(meetingAiService.normalizeMeetingSettingsInput({ provider: '', model: '', fallbackProvider: '', fallbackModel: '', language: '' }), {
    provider: '', model: '', fallbackProvider: '', fallbackModel: '', language: '',
  });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ provider: 'open ai!' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ fallbackProvider: 'bad provider' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ temperature: 2.5 }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ temperature: 'hot' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ maxTokens: 32 }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ maxTokens: 1200.5 }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ language: 'french' }), { status: 400 });
});

test('meeting AI consent normalization hashes the consent text and rejects missing fields', () => {
  const consent = meetingAiService.normalizeConsentInput({
    participantKey: ' speaker_1 ',
    participantName: ' Mme Nzeng ',
    consentVersion: '2026-12-01',
    method: 'verbal_on_recording',
    consentText: 'Texte de consentement',
  });

  assert.equal(consent.participantKey, 'speaker_1');
  assert.equal(consent.participantName, 'Mme Nzeng');
  assert.equal(consent.method, 'verbal_on_recording');
  assert.equal(consent.consentTextHash, meetingAiService.hashConsentText('Texte de consentement'));

  const fallback = meetingAiService.normalizeConsentInput({
    participantKey: 'speaker_2',
    consentVersion: '2026-12-01',
  });
  assert.equal(fallback.method, 'explicit_confirmation');
  assert.equal(fallback.consentTextHash, meetingAiService.hashConsentText('2026-12-01'));

  assert.throws(() => meetingAiService.normalizeConsentInput({ consentVersion: '2026-12-01' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeConsentInput({ participantKey: 'speaker_1' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeConsentInput({ participantKey: 'speaker_1', consentVersion: 'v1', method: 'implicit' }), { status: 400 });
});

test('meeting AI retention, period and quota helpers use safe defaults', (context) => {
  assert.equal(meetingAiService.computeRetentionExpiry(0), null);
  const from = new Date('2026-12-17T12:00:00.000Z');
  assert.equal(
    meetingAiService.computeRetentionExpiry(30, from).toISOString(),
    '2027-01-16T12:00:00.000Z'
  );
  assert.equal(meetingAiService.getPeriodKey(new Date(Date.UTC(2026, 11, 17))), '2026-12');

  const previous = process.env.MEETINGS_MONTHLY_MINUTES_LIMIT;
  context.after(() => {
    if (previous === undefined) delete process.env.MEETINGS_MONTHLY_MINUTES_LIMIT;
    else process.env.MEETINGS_MONTHLY_MINUTES_LIMIT = previous;
  });

  process.env.MEETINGS_MONTHLY_MINUTES_LIMIT = '120';
  assert.equal(meetingAiService.getMonthlyMinutesLimit(), 120);
  process.env.MEETINGS_MONTHLY_MINUTES_LIMIT = 'invalid';
  assert.equal(meetingAiService.getMonthlyMinutesLimit(), 600);
});

test('meeting AI state machine enforces transitions and computes duration', () => {
  const t0 = new Date('2026-12-17T10:00:00.000Z');
  const session = { status: 'scheduled', startedAt: null, pausedAt: null, pausedSec: 0, durationSec: 0 };

  meetingAiService.startSession(session, t0);
  assert.equal(session.status, 'recording');
  assert.equal(session.startedAt, t0);

  meetingAiService.pauseSession(session, new Date(t0.getTime() + 60_000));
  assert.equal(session.status, 'paused');
  assert.ok(session.pausedAt instanceof Date);

  meetingAiService.resumeSession(session, new Date(t0.getTime() + 120_000));
  assert.equal(session.status, 'recording');
  assert.equal(session.pausedSec, 60);
  assert.equal(session.pausedAt, null);

  meetingAiService.stopSession(session, new Date(t0.getTime() + 300_000));
  assert.equal(session.status, 'processing');
  assert.equal(session.durationSec, 240);
  assert.ok(session.endedAt instanceof Date);

  assert.throws(() => meetingAiService.pauseSession({ status: 'scheduled' }), { status: 409, code: 'SESSION_STATE_CONFLICT' });
  assert.throws(() => meetingAiService.resumeSession({ status: 'recording' }), { status: 409, code: 'SESSION_STATE_CONFLICT' });
  assert.throws(() => meetingAiService.stopSession({ status: 'processing' }), { status: 409, code: 'SESSION_STATE_CONFLICT' });
  assert.throws(() => meetingAiService.startSession({ status: 'recording' }), { status: 409, code: 'SESSION_STATE_CONFLICT' });
});

test('meeting AI RBAC exposes dedicated permissions to owners and managers only', () => {
  const keys = ['meetings:read', 'meetings:manage', 'meetings:memory:manage', 'meetings:settings:manage'];
  for (const key of keys) {
    assert.equal(rbacService.PERMISSIONS.some((permission) => permission.key === key), true, `${key} is in the catalog`);
  }
  const manager = rbacService.DEFAULT_ROLES.find((role) => role.key === 'manager');
  const staff = rbacService.DEFAULT_ROLES.find((role) => role.key === 'staff');
  for (const key of keys) {
    assert.equal(rbacService.hasPermission(manager, key), true, `manager has ${key}`);
    assert.equal(rbacService.hasPermission(staff, key), false, `staff does not have ${key}`);
    assert.equal(rbacService.canAccessCompany({ isOwner: true, permission: key }), true);
  }
  assert.ok(rbacService.DEFAULT_ROLE_VERSION >= 19);
});

test('meeting AI audit whitelist accepts session and consent events', () => {
  const record = auditLogService.buildAuditLogRecord(
    { ip: '127.0.0.1', get: () => 'test-agent' },
    {
      scope: 'company',
      companyId: 'company-id',
      actorId: 'actor-id',
      action: 'meeting_session.consent_grant',
      entityType: 'meeting_consent',
      entityId: 'consent-id',
      changedFields: ['participantKey', 'consentVersion', 'unknownField'],
    }
  );
  assert.equal(record.action, 'meeting_session.consent_grant');
  assert.equal(record.entityType, 'meeting_consent');
  assert.deepEqual(record.changedFields, ['participantKey', 'consentVersion']);

  assert.throws(() => auditLogService.buildAuditLogRecord(
    { ip: '127.0.0.1', get: () => 'test-agent' },
    {
      scope: 'company',
      companyId: 'company-id',
      actorId: 'actor-id',
      action: 'meeting_session.unknown',
      entityType: 'meeting_session',
      entityId: 'session-id',
    }
  ));
});

test('meeting models validate required fields and retention TTL index', () => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const session = new MeetingSession({ companyId, ownerId, createdBy: ownerId });
  assert.equal(session.validateSync(), undefined);
  assert.equal(session.status, 'scheduled');
  assert.equal(session.kind, 'in_person');

  const invalidSession = new MeetingSession({ companyId, ownerId, createdBy: ownerId, kind: 'telepathy' });
  assert.ok(invalidSession.validateSync()?.errors?.kind);

  const consent = new MeetingConsent({
    companyId,
    meetingId: session._id,
    userId: ownerId,
    consentVersion: '2026-12-01',
    consentTextHash: 'a'.repeat(64),
    grantedAt: new Date(),
  });
  assert.equal(consent.validateSync(), undefined);
  const invalidConsent = new MeetingConsent({
    companyId,
    meetingId: session._id,
    userId: ownerId,
    consentVersion: '2026-12-01',
    consentTextHash: 'a'.repeat(64),
    grantedAt: new Date(),
    method: 'implicit',
  });
  assert.ok(invalidConsent.validateSync()?.errors?.method);

  const hasRetentionTtl = (Model) => Model.schema.indexes().some(
    ([keys, options]) => keys.retentionExpiresAt === 1 && options.expireAfterSeconds === 0
  );
  assert.equal(hasRetentionTtl(MeetingSession), true);
  assert.equal(hasRetentionTtl(MeetingConsent), true);

  const usage = new MeetingUsage({ companyId, periodKey: '2026-12' });
  assert.equal(usage.validateSync(), undefined);
  const settings = new MeetingSettings({ companyId });
  assert.equal(settings.validateSync(), undefined);
  assert.equal(settings.suggestionsEnabled, true);
  assert.equal(settings.temperature, 0.3);
  assert.equal(settings.maxTokens, 1200);
  assert.equal(settings.provider, '');
  assert.equal(settings.language, '');
});

test('session creation applies company defaults and audits the creation', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  let created;
  const auditEvents = [];
  const publishedEvents = [];

  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess(companyId, ownerId));
  context.mock.method(MeetingSettings, 'findOne', () => query({ retentionDays: 90, recordingRetentionDays: 14 }));
  context.mock.method(MeetingSession, 'create', async (input) => {
    created = { ...input, _id: sessionId };
    return created;
  });
  context.mock.method(auditLogService, 'logAuditEvent', async (_req, event) => {
    auditEvents.push(event);
    return true;
  });
  context.mock.method(eventOutboxService, 'createEvent', async (input) => {
    publishedEvents.push(input);
    return { ...input, _id: new mongoose.Types.ObjectId(), status: 'pending' };
  });

  const router = loadRouter();
  const handler = getHandler(router, '/sessions', 'post');
  const res = response();
  await handler({
    user: { uid: 'owner-firebase' },
    body: {
      companyId: String(companyId),
      title: '  Visite chantier  ',
      kind: 'in_person',
      scheduledAt: '2026-12-20T10:00:00.000Z',
    },
    ip: '127.0.0.1',
    get: () => 'test-agent',
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(created.title, 'Visite chantier');
  assert.equal(created.companyId, companyId);
  assert.equal(created.ownerId, ownerId);
  assert.equal(created.createdBy, ownerId);
  assert.equal(created.status, 'scheduled');
  assert.equal(created.retentionDays, 90);
  assert.equal(created.recordingRetentionDays, 14);
  assert.ok(created.retentionExpiresAt instanceof Date);
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].action, 'meeting_session.create');
  assert.equal(auditEvents[0].entityType, 'meeting_session');
  assert.equal(String(auditEvents[0].entityId), String(sessionId));
  assert.equal(publishedEvents.length, 1);
  assert.equal(publishedEvents[0].eventType, 'meeting.created');
  assert.equal(publishedEvents[0].aggregateType, 'meeting');
  assert.equal(String(publishedEvents[0].aggregateId), String(sessionId));
  assert.equal(publishedEvents[0].payload.meetingId, String(sessionId));
});

test('session creation rejects a customer from another company', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();

  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess(companyId, ownerId));
  context.mock.method(MeetingSettings, 'findOne', () => query(null));
  context.mock.method(Customer, 'exists', async () => null);
  context.mock.method(MeetingSession, 'create', async () => { throw new Error('Session must not be created'); });

  const router = loadRouter();
  const handler = getHandler(router, '/sessions', 'post');
  const res = response();
  await handler({
    user: { uid: 'owner-firebase' },
    body: { companyId: String(companyId), title: 'Visite', customerId: String(customerId) },
  }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /Client introuvable/);
});

test('session creation refuses a company the user cannot manage', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  let createCalled = false;

  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({
    error: { status: 403, message: 'Permission insuffisante pour cette entreprise.' },
  }));
  context.mock.method(MeetingSession, 'create', async () => { createCalled = true; return {}; });

  const router = loadRouter();
  const handler = getHandler(router, '/sessions', 'post');
  const res = response();
  await handler({ user: { uid: 'employee-firebase' }, body: { companyId: String(companyId), title: 'Visite' } }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(createCalled, false);
});

test('meeting settings patch saves provider configuration and audits the change', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  let updateInput;
  const auditEvents = [];

  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess(companyId, ownerId));
  context.mock.method(MeetingSettings, 'findOneAndUpdate', (filter, update, options) => {
    updateInput = { filter, update, options };
    return query({ companyId, ...update.$set });
  });
  context.mock.method(auditLogService, 'logAuditEvent', async (_req, event) => {
    auditEvents.push(event);
    return true;
  });
  context.mock.method(eventOutboxService, 'createEvent', async (input) => ({
    ...input,
    _id: new mongoose.Types.ObjectId(),
    status: 'pending',
  }));

  const router = loadRouter();
  const handler = getHandler(router, '/settings', 'patch');
  const res = response();
  await handler({
    user: { uid: 'owner-firebase' },
    body: {
      companyId: String(companyId),
      provider: 'OpenAI',
      model: 'gpt-4o-mini',
      fallbackProvider: 'claude',
      fallbackModel: 'claude-3-5-sonnet',
      temperature: 0.5,
      maxTokens: 2048,
      language: 'fr',
    },
  }, res);

  assert.equal(res.statusCode, undefined);
  assert.equal(updateInput.update.$set.provider, 'openai');
  assert.equal(updateInput.update.$set.model, 'gpt-4o-mini');
  assert.equal(updateInput.update.$set.fallbackProvider, 'claude');
  assert.equal(updateInput.update.$set.fallbackModel, 'claude-3-5-sonnet');
  assert.equal(updateInput.update.$set.temperature, 0.5);
  assert.equal(updateInput.update.$set.maxTokens, 2048);
  assert.equal(updateInput.update.$set.language, 'fr');
  assert.equal(updateInput.update.$set.updatedBy, ownerId);
  assert.equal(res.body.data.provider, 'openai');
  assert.equal(res.body.data.temperature, 0.5);
  assert.equal(res.body.data.maxTokens, 2048);
  assert.equal(auditEvents[0].action, 'meeting_settings.update');
  assert.deepEqual(auditEvents[0].changedFields.sort(), [
    'fallbackModel', 'fallbackProvider', 'language', 'maxTokens', 'model', 'provider', 'temperature',
  ]);
});

test('start refuses a session without active consent and returns CONSENT_REQUIRED', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  const session = {
    _id: sessionId,
    companyId,
    status: 'scheduled',
    retentionDays: 30,
    save: async () => {},
  };

  context.mock.method(MeetingSession, 'findById', async () => session);
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess(companyId, ownerId));
  context.mock.method(MeetingConsent, 'exists', async () => null);

  const router = loadRouter();
  const handler = getHandler(router, '/sessions/:sessionId/start', 'post');
  const res = response();
  await handler({ user: { uid: 'owner-firebase' }, params: { sessionId: String(sessionId) } }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'CONSENT_REQUIRED');
  assert.equal(session.status, 'scheduled');
});

test('start enforces the monthly minutes quota before entering recording', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  const session = {
    _id: sessionId,
    companyId,
    status: 'scheduled',
    retentionDays: 30,
    save: async () => {},
  };

  context.mock.method(MeetingSession, 'findById', async () => session);
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess(companyId, ownerId));
  context.mock.method(MeetingConsent, 'exists', async () => ({ _id: 'consent-1' }));
  context.mock.method(MeetingUsage, 'findOne', () => query({ minutesUsed: 600, minutesLimit: 600 }));
  context.mock.method(MeetingUsage, 'findOneAndUpdate', async () => { throw new Error('Usage must not be incremented'); });

  const router = loadRouter();
  const handler = getHandler(router, '/sessions/:sessionId/start', 'post');
  const res = response();
  await handler({ user: { uid: 'owner-firebase' }, params: { sessionId: String(sessionId) } }, res);

  assert.equal(res.statusCode, 429);
  assert.equal(res.body.code, 'QUOTA_EXCEEDED');
  assert.equal(session.status, 'scheduled');
});

test('start moves the session to recording and counts the started session', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  let saved = false;
  let usageUpdate;
  const auditEvents = [];
  const publishedEvents = [];
  const session = {
    _id: sessionId,
    companyId,
    status: 'scheduled',
    retentionDays: 30,
    pausedAt: null,
    pausedSec: 0,
    startedAt: null,
    save: async () => { saved = true; },
  };

  context.mock.method(MeetingSession, 'findById', async () => session);
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess(companyId, ownerId));
  context.mock.method(MeetingConsent, 'exists', async () => ({ _id: 'consent-1' }));
  context.mock.method(MeetingUsage, 'findOne', () => query(null));
  context.mock.method(MeetingUsage, 'findOneAndUpdate', async (filter, update) => {
    usageUpdate = { filter, update };
    return {};
  });
  context.mock.method(auditLogService, 'logAuditEvent', async (_req, event) => {
    auditEvents.push(event);
    return true;
  });
  context.mock.method(eventOutboxService, 'createEvent', async (input) => {
    publishedEvents.push(input);
    return { ...input, _id: new mongoose.Types.ObjectId(), status: 'pending' };
  });

  const router = loadRouter();
  const handler = getHandler(router, '/sessions/:sessionId/start', 'post');
  const res = response();
  await handler({ user: { uid: 'owner-firebase' }, params: { sessionId: String(sessionId) } }, res);

  assert.equal(res.statusCode, undefined);
  assert.equal(session.status, 'recording');
  assert.ok(session.startedAt instanceof Date);
  assert.equal(saved, true);
  assert.equal(usageUpdate.update.$inc.sessionsStarted, 1);
  assert.equal(auditEvents[0].action, 'meeting_session.start');
  assert.equal(publishedEvents.length, 1);
  assert.equal(publishedEvents[0].eventType, 'meeting.started');
  assert.equal(String(publishedEvents[0].aggregateId), String(sessionId));
});

test('consent grant stores proof, marks the participant granted and hides the IP hash', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  const consentId = new mongoose.Types.ObjectId();
  let participantUpdate;
  let createdConsent;
  const auditEvents = [];
  const session = {
    _id: sessionId,
    companyId,
    status: 'scheduled',
    retentionDays: 30,
    save: async () => {},
  };

  context.mock.method(MeetingSession, 'findById', async () => session);
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess(companyId, ownerId));
  context.mock.method(MeetingParticipant, 'findOneAndUpdate', async (filter, update) => {
    participantUpdate = { filter, update };
    return {};
  });
  context.mock.method(MeetingConsent, 'findOne', async () => null);
  context.mock.method(MeetingConsent, 'create', async (input) => {
    createdConsent = { ...input, _id: consentId };
    return createdConsent;
  });
  context.mock.method(auditLogService, 'logAuditEvent', async (_req, event) => {
    auditEvents.push(event);
    return true;
  });

  const router = loadRouter();
  const handler = getHandler(router, '/sessions/:sessionId/consent', 'post');
  const res = response();
  await handler({
    user: { uid: 'owner-firebase' },
    params: { sessionId: String(sessionId) },
    body: {
      participantKey: 'speaker_1',
      participantName: 'Mme Nzeng',
      consentVersion: '2026-12-01',
      method: 'verbal_on_recording',
      consentText: 'Texte de consentement',
    },
    ip: '127.0.0.1',
    get: () => 'test-agent',
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(createdConsent.companyId, companyId);
  assert.equal(createdConsent.meetingId, sessionId);
  assert.equal(createdConsent.userId, ownerId);
  assert.equal(createdConsent.participantKey, 'speaker_1');
  assert.equal(createdConsent.consentTextHash, meetingAiService.hashConsentText('Texte de consentement'));
  assert.equal(createdConsent.method, 'verbal_on_recording');
  assert.ok(createdConsent.grantedAt instanceof Date);
  assert.equal(participantUpdate.update.$set.consentStatus, 'granted');
  assert.equal(participantUpdate.filter.participantKey, 'speaker_1');
  assert.equal(res.body.data.ipHash, undefined);
  assert.equal(auditEvents[0].action, 'meeting_session.consent_grant');
  assert.equal(auditEvents[0].entityType, 'meeting_consent');
});

test('revoking a consent records the revocation and updates the participant', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  const consentId = new mongoose.Types.ObjectId();
  let participantUpdate;
  const auditEvents = [];
  const session = {
    _id: sessionId,
    companyId,
    status: 'scheduled',
    retentionDays: 30,
    save: async () => {},
  };
  const consent = {
    _id: consentId,
    companyId,
    meetingId: sessionId,
    participantKey: 'speaker_1',
    revokedAt: null,
    save: async () => {},
  };

  context.mock.method(MeetingSession, 'findById', async () => session);
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess(companyId, ownerId));
  context.mock.method(MeetingConsent, 'findOne', async () => consent);
  context.mock.method(MeetingParticipant, 'updateOne', async (filter, update) => {
    participantUpdate = { filter, update };
    return { acknowledged: true };
  });
  context.mock.method(auditLogService, 'logAuditEvent', async (_req, event) => {
    auditEvents.push(event);
    return true;
  });

  const router = loadRouter();
  const handler = getHandler(router, '/sessions/:sessionId/consent/:participantKey', 'delete');
  const res = response();
  await handler({
    user: { uid: 'owner-firebase' },
    params: { sessionId: String(sessionId), participantKey: 'speaker_1' },
  }, res);

  assert.equal(res.statusCode, undefined);
  assert.ok(consent.revokedAt instanceof Date);
  assert.equal(participantUpdate.update.$set.consentStatus, 'revoked');
  assert.equal(res.body.data.participantKey, 'speaker_1');
  assert.equal(auditEvents[0].action, 'meeting_session.consent_revoke');
});

test('customer brief collects open tasks, documents, meetings, invoices and reminders', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  const taskId = new mongoose.Types.ObjectId();
  const invoiceId = new mongoose.Types.ObjectId();
  const dueSoon = new Date(Date.now() + 24 * 60 * 60 * 1000);

  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ownerAccess(companyId, ownerId));
  context.mock.method(Customer, 'findOne', () => query({ _id: customerId, companyId, name: 'Mme Nzeng' }));
  context.mock.method(BusinessTask, 'find', () => query([
    { _id: taskId, title: 'Envoyer le devis', priority: 'high', dueAt: dueSoon },
  ]));
  context.mock.method(BusinessDocument, 'find', () => query([
    { _id: new mongoose.Types.ObjectId(), title: 'Contrat', category: 'template' },
  ]));
  context.mock.method(MeetingSession, 'find', () => query([
    { _id: new mongoose.Types.ObjectId(), title: 'Première visite', status: 'ready' },
  ]));
  context.mock.method(Invoice, 'find', () => query([
    { _id: invoiceId, invoiceNumber: 'INV-1', status: 'issued', totalMinor: 5000, paidMinor: 1000, currency: 'EUR', dueAt: dueSoon },
  ]));

  const router = loadRouter();
  const handler = getHandler(router, '/customers/:customerId/brief', 'get');
  const res = response();
  await handler({
    user: { uid: 'owner-firebase' },
    params: { customerId: String(customerId) },
    query: { companyId: String(companyId) },
  }, res);

  assert.equal(res.statusCode, undefined);
  assert.equal(res.body.data.customer.name, 'Mme Nzeng');
  assert.equal(res.body.data.openTasks.length, 1);
  assert.equal(res.body.data.documents.length, 1);
  assert.equal(res.body.data.recentMeetings.length, 1);
  assert.equal(res.body.data.openInvoices.length, 1);
  assert.equal(res.body.data.reminders.length, 2);
  assert.deepEqual(res.body.data.reminders.map((reminder) => reminder.type).sort(), ['invoice_open', 'task_due']);
  const invoiceReminder = res.body.data.reminders.find((reminder) => reminder.type === 'invoice_open');
  assert.equal(invoiceReminder.balanceMinor, 4000);
});
