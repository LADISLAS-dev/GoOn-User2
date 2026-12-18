const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

const rbacService = require('../services/rbacService');
const privacyProfiles = require('../services/privacy/privacyProfiles');
const privacyPolicyService = require('../services/privacy/privacyPolicyService');
const sensitiveDataService = require('../services/privacy/sensitiveDataService');
const dataRedactionService = require('../services/privacy/dataRedactionService');
const privacyEncryptionService = require('../services/privacy/privacyEncryptionService');
const privacyConsentService = require('../services/privacy/privacyConsentService');
const privacyAccessService = require('../services/privacy/privacyAccessService');
const privacyAuditService = require('../services/privacy/privacyAuditService');
const complianceReportService = require('../services/privacy/complianceReportService');
const aiIntelligenceService = require('../services/meetingIntelligence/aiIntelligenceService');
const aiCostGuardService = require('../services/aiCostGuardService');
const aiProviderService = require('../services/ai/aiProviderService');
const aiRequestLogService = require('../services/aiRequestLogService');
const meetingMetricsService = require('../services/meetingMetricsService');
const meetingAnalyticsService = require('../services/meetingAnalyticsService');
const meetingAiService = require('../services/meetingAiService');
const MeetingSession = require('../models/MeetingSession');
const MeetingTranscript = require('../models/MeetingTranscript');

const ENV_KEY = { MEETING_ENCRYPTION_KEY: 'a'.repeat(64) };
const COMPANY_ID = new mongoose.Types.ObjectId();
const MEETING_ID = new mongoose.Types.ObjectId();
const USER_ID = new mongoose.Types.ObjectId();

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

function getHandler(router, routePath, method) {
  const layer = router.stack.find((entry) => entry.route?.path === routePath && entry.route.methods[method]);
  assert.ok(layer, `route ${method.toUpperCase()} ${routePath} exists`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function createAuditModels() {
  const privacyEvents = [];
  const auditLogs = [];
  return {
    privacyEvents,
    auditLogs,
    models: {
      PrivacyEvent: {
        create: async (record) => {
          const saved = { _id: new mongoose.Types.ObjectId(), ...record };
          privacyEvents.push(saved);
          return saved;
        },
      },
      AuditLog: {
        create: async (record) => {
          const saved = { _id: new mongoose.Types.ObjectId(), ...record };
          auditLogs.push(saved);
          return saved;
        },
      },
    },
  };
}

function ownerAccess() {
  return {
    user: { _id: USER_ID, name: 'Owner' },
    company: { _id: COMPANY_ID },
    role: null,
    isOwner: true,
  };
}

// ---------------------------------------------------------------------------
// Privacy profiles & policy resolution
// ---------------------------------------------------------------------------

test('Phase M privacy profiles cover all sectors and the Medical strategy enforces strong defaults', () => {
  const description = privacyProfiles.describeProfiles();
  assert.deepEqual(
    description.profiles.map((profile) => profile.key),
    ['standard', 'medical', 'legal', 'financial', 'hr', 'government', 'custom']
  );
  assert.deepEqual(description.aiPrivacyModes, ['local_only', 'private_cloud', 'approved_providers', 'standard']);
  assert.match(description.notice, /ne certifie pas une conformité réglementaire/i);

  const standard = privacyProfiles.getBuiltinProfile('standard');
  assert.equal(standard.encryption.required, false);
  assert.equal(standard.export.allowed, true);
  assert.equal(standard.sharing.allowed, true);
  assert.equal(standard.ai.externalAllowed, true);

  const medical = privacyProfiles.normalizePolicy({
    profileKey: 'medical',
    customConfig: {
      // Attempts to disable mandatory safeguards must not weaken the Medical profile.
      encryption: { required: false, scope: [] },
      sharing: { allowed: true, publicSharing: true, externalSharing: true },
      masking: { enabled: false, mode: 'report' },
      retention: { transcriptDays: 45, recordingDays: 5 },
    },
  });
  assert.equal(medical.profileKey, 'medical');
  assert.equal(medical.encryptionRequired, true);
  assert.deepEqual(medical.encryption.scope, ['transcript', 'summary', 'memory', 'audio']);
  assert.equal(medical.sharingAllowed, false);
  assert.equal(medical.publicSharingAllowed, false);
  assert.equal(medical.externalAiAllowed, false);
  assert.equal(medical.aiMode, 'local_only');
  assert.deepEqual(medical.allowedAiProviders, ['local']);
  assert.equal(medical.maskingEnabled, true);
  assert.equal(medical.masking.mode, 'mask');
  assert.equal(medical.masking.useRedactedTextForAi, true);
  assert.equal(medical.access.logAllAccess, true);
  assert.equal(medical.access.restrictToAuthorized, true);
  assert.equal(medical.consent.requireAllParticipants, true);
  assert.equal(medical.retentionDays, 45);
  assert.equal(medical.recordingRetentionDays, 5);
  assert.ok(medical.complianceNotice.includes('ne certifie pas'));
});

test('Phase M AI privacy modes authorize only allowed providers', () => {
  const localOnly = privacyProfiles.normalizePolicy({ profileKey: 'medical' });
  assert.equal(privacyProfiles.resolveAiProviderAuthorization(localOnly, 'openai').allowed, false);
  assert.equal(privacyProfiles.resolveAiProviderAuthorization(localOnly, 'openai').code, 'PRIVACY_EXTERNAL_AI_FORBIDDEN');
  assert.equal(privacyProfiles.resolveAiProviderAuthorization(localOnly, 'local').allowed, true);

  const approved = privacyProfiles.normalizePolicy({
    profileKey: 'custom',
    aiMode: 'approved_providers',
    allowedAiProviders: ['openai', 'local'],
  });
  assert.equal(privacyProfiles.resolveAiProviderAuthorization(approved, 'openai').allowed, true);
  assert.equal(privacyProfiles.resolveAiProviderAuthorization(approved, 'claude').allowed, false);
  assert.equal(privacyProfiles.resolveAiProviderAuthorization(approved, 'claude').code, 'PRIVACY_AI_PROVIDER_NOT_ALLOWED');

  const privateCloud = privacyProfiles.normalizePolicy({
    profileKey: 'legal',
    aiMode: 'private_cloud',
    allowedAiProviders: ['local'],
  });
  assert.equal(privacyProfiles.resolveAiProviderAuthorization(privateCloud, 'local').allowed, true);

  const standard = privacyProfiles.normalizePolicy({ profileKey: 'standard' });
  assert.equal(privacyProfiles.resolveAiProviderAuthorization(standard, 'openai').allowed, true);
  assert.equal(standard.exportAllowed, true);
  assert.equal(standard.sharingAllowed, true);
});

test('Phase M policy service saves company profile, merges meeting override and can reset it', async () => {
  const store = { companyDoc: null, meetingDoc: null };
  let seed = 0;
  const PrivacyProfile = {
    findOne(filter) {
      const doc = String(filter.scopeKey || '').startsWith('meeting:') ? store.meetingDoc : store.companyDoc;
      return query(doc);
    },
    findOneAndUpdate(filter, update) {
      const existing = String(filter.scopeKey || '').startsWith('meeting:') ? store.meetingDoc : store.companyDoc;
      const doc = {
        _id: existing?._id || new mongoose.Types.ObjectId(),
        scopeKey: filter.scopeKey,
        ...(existing || {}),
        ...(update.$setOnInsert || {}),
        ...(update.$set || {}),
      };
      seed += 1;
      doc._id = new mongoose.Types.ObjectId();
      if (String(filter.scopeKey || '').startsWith('meeting:')) store.meetingDoc = doc;
      else store.companyDoc = doc;
      return query(doc);
    },
    findOneAndDelete(filter) {
      if (String(filter.scopeKey || '').startsWith('meeting:')) store.meetingDoc = null;
      return query(store.meetingDoc);
    },
  };
  const audit = createAuditModels();
  const models = { PrivacyProfile, ...audit.models };

  const companyPolicy = await privacyPolicyService.upsertCompanyPolicy({
    companyId: COMPANY_ID,
    input: {
      profileKey: 'medical',
      aiMode: 'local_only',
      allowedAiProviders: ['local'],
      customConfig: {
        retention: { transcriptDays: 15, recordingDays: 5 },
        masking: { categories: ['medical', 'contact'] },
      },
    },
    actorId: USER_ID,
    models,
  });
  assert.equal(companyPolicy.profileKey, 'medical');
  assert.equal(companyPolicy.retentionDays, 15);
  assert.equal(companyPolicy.recordingRetentionDays, 5);
  assert.deepEqual(companyPolicy.allowedAiProviders, ['local']);
  assert.ok(companyPolicy.profileDocumentId);
  assert.equal(audit.privacyEvents[0].eventType, 'privacy.policy.updated');
  assert.equal(audit.auditLogs[0].action, 'meeting_privacy.policy_update');

  const base = await privacyPolicyService.resolveMeetingPolicy({ companyId: COMPANY_ID, meetingId: MEETING_ID, models });
  assert.equal(base.profileKey, 'medical');
  assert.equal(base.source, 'company');
  assert.equal(base.aiMode, 'local_only');
  assert.equal(base.encryptionRequired, true);

  const override = await privacyPolicyService.upsertMeetingPolicy({
    companyId: COMPANY_ID,
    meetingId: MEETING_ID,
    input: {
      profileKey: 'medical',
      aiMode: 'local_only',
      customConfig: { masking: { mode: 'tokenize' }, retention: { recordingDays: 2 } },
    },
    actorId: USER_ID,
    models,
  });
  assert.equal(override.policy.source, 'meeting');
  assert.equal(override.policy.masking.mode, 'tokenize');
  assert.equal(override.policy.recordingRetentionDays, 2);
  assert.equal(override.policy.encryptionRequired, true);
  assert.equal(override.policy.sharingAllowed, false);

  const reset = await privacyPolicyService.deleteMeetingPolicy({
    companyId: COMPANY_ID,
    meetingId: MEETING_ID,
    actorId: USER_ID,
    models,
  });
  assert.equal(reset.source, 'company');
  assert.equal(reset.masking.mode, 'mask');
  assert.equal(reset.recordingRetentionDays, 5);
});

test('Phase M session and settings normalization accept privacy fields and reject invalid ones', () => {
  const normalized = meetingAiService.normalizeMeetingSessionInput({
    title: 'Consultation',
    privacyProfileKey: 'medical',
    aiPrivacyMode: 'local_only',
    allowedAiProviders: ['local', 'LOCAL', 'openai'],
    privacyCustomConfig: { retention: { transcriptDays: 12 } },
  });
  assert.equal(normalized.privacyProfileKey, 'medical');
  assert.equal(normalized.aiPrivacyMode, 'local_only');
  assert.deepEqual(normalized.allowedAiProviders, ['local', 'openai']);

  const settings = meetingAiService.normalizeMeetingSettingsInput({
    privacyProfileKey: 'medical',
    aiPrivacyMode: 'local_only',
    allowedAiProviders: ['local'],
  });
  assert.deepEqual(settings, {
    privacyProfileKey: 'medical',
    aiPrivacyMode: 'local_only',
    allowedAiProviders: ['local'],
  });
  assert.throws(() => meetingAiService.normalizeMeetingSessionInput({ privacyProfileKey: 'unknown' }), { status: 400 });
  assert.throws(() => meetingAiService.normalizeMeetingSettingsInput({ aiPrivacyMode: 'cloud' }), { status: 400 });
});

// ---------------------------------------------------------------------------
// Sensitive data detection & redaction
// ---------------------------------------------------------------------------

test('Phase M sensitive data service detects medical, financial, identifiers, contact, documents and custom categories with confidence', () => {
  const text = [
    'Diagnostic : diabète type 2. Traitement médical : metformine 500mg.',
    'Salaire net 4500 €. IBAN FR76 3000 6000 0112 3456 7890 189.',
    'Email jean.dupont@example.com, téléphone 06 12 34 56 78.',
    'Passeport AB1234567. NIR 1 85 05 78 006 084 12.',
    'Projet Phoenix confidentiel.',
  ].join(' ');
  const result = sensitiveDataService.detectSensitiveData(text, {
    knownNames: ['Jean Dupont'],
    customCategories: {
      secret_project: { label: 'Projet secret', keywords: ['Projet Phoenix'], confidence: 0.93, handling: 'mask' },
    },
    handling: { medical: 'mask', contact: 'report' },
    defaultHandling: 'report',
  });

  assert.equal(result.hasSensitiveData, true);
  assert.ok(result.total >= 7);
  assert.ok(result.medical || result.categories.medical, 'medical data detected');
  assert.equal(result.categories.medical.count > 0, true);
  assert.equal(result.categories.financial.count > 0, true);
  assert.equal(result.categories.contact.count > 0, true);
  assert.equal(result.categories.documents.count > 0, true);
  assert.equal(result.categories.account.count > 0, true);
  assert.equal(result.categories.personal_identifiers.count > 0, true);
  assert.equal(result.categories.secret_project.count > 0, true);
  assert.ok(result.highestConfidence >= 0.9);
  assert.ok(['high', 'critical'].includes(result.riskLevel));
  for (const finding of result.findings) {
    assert.ok(finding.confidence > 0 && finding.confidence <= 1);
    assert.ok(finding.handling);
    assert.ok(finding.preview);
  }
  assert.equal(result.findings.find((item) => item.category === 'medical').handling, 'mask');
  assert.equal(result.findings.find((item) => item.category === 'contact').handling, 'report');
  assert.equal(result.findings.find((item) => item.category === 'secret_project').handling, 'mask');
  // The report must not leak raw sensitive values by default.
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('jean.dupont@example.com'), false);
  assert.equal(serialized.includes('06 12 34 56 78'), false);
  assert.equal(serialized.includes('AB1234567'), false);

  const withRaw = sensitiveDataService.detectSensitiveData('Email test@example.com', { includeRawValues: true });
  assert.equal(withRaw.findings[0].value, 'test@example.com');
});

test('Phase M configurable redaction masks names, phones, emails, IDs, accounts and custom fields and keeps original untouched', () => {
  const original = 'Contactez Jean Dupont au 06 12 34 56 78 ou jean.dupont@example.com. '
    + 'IBAN FR76 3000 6000 0112 3456 7890 189. Identifiant : CL-99881. Projet Phoenix est secret. '
    + 'Rappel : jean.dupont@example.com.';
  const config = {
    mode: 'mask',
    categories: ['names', 'contact', 'account', 'personal_identifiers', 'custom'],
    knownNames: ['Jean Dupont'],
    customCategories: {
      secret_project: { label: 'Projet secret', keywords: ['Projet Phoenix'], confidence: 0.95 },
    },
  };
  const before = String(original);
  const result = dataRedactionService.redactText(original, config);
  assert.equal(original, before, 'input string is never mutated');
  assert.equal(result.count >= 5, true);
  for (const secret of ['Jean Dupont', '06 12 34 56 78', 'jean.dupont@example.com', 'FR76 3000 6000 0112 3456 7890 189', 'CL-99881', 'Projet Phoenix']) {
    assert.equal(result.redactedText.includes(secret), false, `masked value must not remain: ${secret}`);
  }
  assert.ok(result.redactedText.includes('[EMAIL_1]'));
  assert.ok(result.redactedText.includes('[PHONE_1]'));
  assert.ok(result.redactedText.includes('[NAME_1]'));
  assert.ok(result.redactedText.includes('[ACCOUNT_1]'));
  assert.ok(result.redactedText.includes('[SECRET_PROJECT_1]'));
  // The same email is consistently replaced by the same token.
  assert.equal((result.redactedText.match(/\[EMAIL_1\]/g) || []).length, 2);
  assert.equal(result.tokens.EMAIL, 1);
  assert.equal(result.entities.some((entity) => entity.preview), true);

  const tokenized = dataRedactionService.redactText('Email alice@example.com', { mode: 'tokenize', categories: ['contact'] });
  assert.equal(tokenized.redactedText, 'Email [EMAIL_1]');
  assert.equal(tokenized.entities[0].handling, 'tokenize');

  const reportOnly = dataRedactionService.redactText('Email alice@example.com', { mode: 'report', categories: ['contact'] });
  assert.equal(reportOnly.redactedText, 'Email alice@example.com');
  assert.equal(reportOnly.count, 0);
  assert.equal(reportOnly.report.hasSensitiveData, true);
});

test('Phase M redaction works on transcript segments and custom category handling can be configured', () => {
  const segments = [
    { speakerId: 's1', startTime: 0, endTime: 3, text: 'Bonjour Jean Dupont, mon email est jean@example.com.' },
    { speakerId: 's2', startTime: 3, endTime: 6, text: 'Code dossier : XYZ-7788.' },
  ];
  const result = dataRedactionService.redactSegments(segments, {
    mode: 'mask',
    categories: ['names', 'contact', 'client_ref'],
    knownNames: ['Jean Dupont'],
    customCategories: {
      client_ref: { label: 'Référence client', patterns: ['Code dossier\\s*:\\s*[A-Z0-9-]+'], confidence: 0.9 },
    },
  });
  assert.equal(result.count >= 3, true);
  assert.equal(result.segments[0].text.includes('Jean Dupont'), false);
  assert.equal(result.segments[0].text.includes('jean@example.com'), false);
  assert.equal(result.segments[1].text.includes('XYZ-7788'), false);
  assert.equal(result.segments[0].startTime, 0);
  assert.equal(segments[0].text.includes('Jean Dupont'), true, 'source segments are not modified');
});

test('Phase M original content can be encrypted and restored securely', () => {
  const encrypted = dataRedactionService.encryptOriginalText('Données médicales confidentielles', { env: ENV_KEY });
  assert.equal(encrypted.encrypted, true);
  assert.ok(encrypted.envelope.startsWith('goonenc:v'));
  assert.equal(encrypted.envelope.includes('confidentielles'), false);
  const decrypted = dataRedactionService.decryptOriginalText(encrypted.envelope, { env: ENV_KEY });
  assert.equal(decrypted, 'Données médicales confidentielles');
});

// ---------------------------------------------------------------------------
// Consent verification & audit
// ---------------------------------------------------------------------------

test('Phase M consent verification blocks missing, revoked or incomplete consent and logs an audit event', async () => {
  const medical = privacyProfiles.normalizePolicy({ profileKey: 'medical' });
  const audit = createAuditModels();
  const now = new Date('2026-12-17T10:00:00.000Z');

  await assert.rejects(
    () => privacyConsentService.verifyProcessing({
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      action: 'audio',
      policy: medical,
      consents: [],
      participants: [{ participantKey: 'p1', consentStatus: 'pending' }],
      now,
      models: audit.models,
    }),
    (error) => {
      assert.equal(error.code, 'PRIVACY_CONSENT_REQUIRED');
      assert.equal(error.status, 409);
      assert.match(error.message, /consentement actif/i);
      return true;
    }
  );
  assert.equal(audit.privacyEvents.at(-1).eventType, 'privacy.consent.blocked');
  assert.equal(audit.privacyEvents.at(-1).outcome, 'blocked');
  assert.equal(audit.privacyEvents.at(-1).reasonCode, 'PRIVACY_CONSENT_REQUIRED');
  assert.equal(audit.auditLogs.at(-1).action, 'meeting_privacy.consent_blocked');

  const revokedAudit = createAuditModels();
  await assert.rejects(
    () => privacyConsentService.verifyProcessing({
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      action: 'ai',
      provider: 'local',
      policy: medical,
      consents: [{ participantKey: 'p1', grantedAt: now, revokedAt: new Date(now.getTime() - 1000) }],
      participants: [{ participantKey: 'p1', consentStatus: 'granted' }],
      now,
      models: revokedAudit.models,
    }),
    { code: 'PRIVACY_CONSENT_REQUIRED', status: 409 }
  );

  const unauthorizedAudit = createAuditModels();
  await assert.rejects(
    () => privacyConsentService.verifyProcessing({
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      action: 'audio',
      policy: medical,
      consents: [{ participantKey: 'p1', grantedAt: now, revokedAt: null }],
      participants: [{ participantKey: 'p1', consentStatus: 'revoked' }],
      now,
      models: unauthorizedAudit.models,
    }),
    { code: 'PRIVACY_PARTICIPANT_NOT_AUTHORIZED', status: 403 }
  );
  assert.equal(unauthorizedAudit.privacyEvents.at(-1).eventType, 'privacy.consent.blocked');

  const missingAllAudit = createAuditModels();
  await assert.rejects(
    () => privacyConsentService.verifyProcessing({
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      action: 'audio',
      policy: medical,
      consents: [{ participantKey: 'p1', grantedAt: now, revokedAt: null }],
      participants: [
        { participantKey: 'p1', consentStatus: 'granted' },
        { participantKey: 'p2', consentStatus: 'pending' },
      ],
      now,
      models: missingAllAudit.models,
    }),
    { code: 'PRIVACY_PARTICIPANT_CONSENT_MISSING', status: 409 }
  );

  const expiredAudit = createAuditModels();
  await assert.rejects(
    () => privacyConsentService.verifyProcessing({
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      action: 'audio',
      policy: medical,
      consents: [{ participantKey: 'p1', grantedAt: now, revokedAt: null, retentionExpiresAt: new Date(now.getTime() - 1000) }],
      participants: [{ participantKey: 'p1', consentStatus: 'granted' }],
      now,
      models: expiredAudit.models,
    }),
    { code: 'PRIVACY_CONSENT_REQUIRED', status: 409 }
  );
});

test('Phase M consent verification authorizes local AI for Medical only with active consent and blocks external AI', async () => {
  const medical = privacyProfiles.normalizePolicy({ profileKey: 'medical' });
  const now = new Date('2026-12-17T10:00:00.000Z');
  const consents = [{ participantKey: 'p1', grantedAt: new Date(now.getTime() - 1000), revokedAt: null }];
  const participants = [{ participantKey: 'p1', consentStatus: 'granted', isActive: true }];

  const successAudit = createAuditModels();
  const allowed = await privacyConsentService.verifyProcessing({
    companyId: COMPANY_ID,
    meetingId: MEETING_ID,
    action: 'ai',
    provider: 'local',
    policy: medical,
    consents,
    participants,
    now,
    models: successAudit.models,
  });
  assert.equal(allowed.verified, true);
  assert.equal(allowed.profileKey, 'medical');
  assert.equal(allowed.aiMode, 'local_only');
  assert.equal(successAudit.privacyEvents.at(-1).eventType, 'privacy.ai.allowed');

  const blockedAudit = createAuditModels();
  await assert.rejects(
    () => privacyConsentService.verifyProcessing({
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      action: 'ai',
      provider: 'openai',
      policy: medical,
      consents,
      participants,
      now,
      models: blockedAudit.models,
    }),
    (error) => {
      assert.equal(error.code, 'PRIVACY_EXTERNAL_AI_FORBIDDEN');
      assert.equal(error.status, 403);
      assert.match(error.message, /fournisseur IA externe/i);
      return true;
    }
  );
  assert.equal(blockedAudit.privacyEvents.at(-1).eventType, 'privacy.ai.blocked');
  assert.equal(blockedAudit.auditLogs.at(-1).action, 'meeting_privacy.ai_blocked');

  const approvedPolicy = privacyProfiles.normalizePolicy({
    profileKey: 'custom',
    aiMode: 'approved_providers',
    allowedAiProviders: ['openai'],
    customConfig: { consent: { required: false } },
  });
  const approved = await privacyConsentService.verifyProcessing({
    companyId: COMPANY_ID,
    meetingId: MEETING_ID,
    action: 'ai',
    provider: 'openai',
    policy: approvedPolicy,
    consents: [],
    participants: [],
    now,
    audit: false,
  });
  assert.equal(approved.verified, true);
});

test('Phase M audit service records structured privacy events and mirrors whitelisted AuditLog entries', async () => {
  const audit = createAuditModels();
  const saved = await privacyAuditService.recordPrivacyEvent({
    companyId: COMPANY_ID,
    meetingId: MEETING_ID,
    actorId: USER_ID,
    eventType: privacyAuditService.PRIVACY_EVENT_TYPES.DATA_EXPORTED,
    resourceType: 'meeting_export',
    resourceId: String(MEETING_ID),
    outcome: 'allowed',
    profileKey: 'medical',
    aiMode: 'local_only',
    message: 'Export contrôlé',
    entityType: 'meeting_session',
    entityId: String(MEETING_ID),
    metadata: { redacted: true },
  }, { models: audit.models });
  assert.equal(saved.eventType, 'privacy.data.exported');
  assert.equal(audit.privacyEvents.length, 1);
  assert.equal(audit.privacyEvents[0].profileKey, 'medical');
  assert.equal(audit.auditLogs.length, 1);
  assert.equal(audit.auditLogs[0].action, 'meeting_privacy.export');
  assert.equal(audit.auditLogs[0].entityType, 'meeting_session');
  assert.equal(audit.auditLogs[0].companyId, COMPANY_ID);

  await privacyAuditService.recordPrivacyEvent({
    companyId: COMPANY_ID,
    eventType: privacyAuditService.PRIVACY_EVENT_TYPES.REDACTION_APPLIED,
    entityType: 'meeting_intelligence',
    entityId: String(MEETING_ID),
    skipAuditLog: true,
  }, { models: audit.models });
  assert.equal(audit.auditLogs.length, 1, 'skipAuditLog prevents duplicate AuditLog entries');
});

// ---------------------------------------------------------------------------
// Encryption enforcement
// ---------------------------------------------------------------------------

test('Phase M encryption is mandatory for Medical and fails closed when the key is missing', () => {
  const medical = privacyProfiles.normalizePolicy({ profileKey: 'medical' });
  assert.equal(privacyEncryptionService.isEncryptionRequired(medical), true);
  assert.throws(
    () => privacyEncryptionService.assertEncryptionReady(medical, { env: {} }),
    (error) => {
      assert.equal(error.code, 'PRIVACY_ENCRYPTION_CONFIGURATION_MISSING');
      assert.equal(error.status, 503);
      return true;
    }
  );
  const ready = privacyEncryptionService.assertEncryptionReady(medical, { env: ENV_KEY });
  assert.equal(ready.required, true);
  assert.equal(ready.ready, true);

  const standard = privacyProfiles.normalizePolicy({ profileKey: 'standard' });
  assert.equal(privacyEncryptionService.assertEncryptionReady(standard, { env: {} }).ready, true);

  const segments = [
    { speakerId: 's1', startTime: 0, endTime: 2, text: 'Diagnostic confidentiel du patient.' },
    { speakerId: 's2', startTime: 2, endTime: 4, text: 'Ordonnance à renouveler.' },
  ];
  const encrypted = privacyEncryptionService.encryptSegments(segments, medical, { env: ENV_KEY });
  assert.equal(encrypted.encrypted, true);
  assert.equal(encrypted.segments.every((segment) => segment.encrypted === true), true);
  assert.equal(encrypted.segments.every((segment) => segment.text.startsWith('goonenc:v')), true);
  assert.equal(encrypted.segments[0].text.includes('Diagnostic'), false);
  const decrypted = privacyEncryptionService.decryptSegments(encrypted.segments, { env: ENV_KEY });
  assert.equal(decrypted[0].text, 'Diagnostic confidentiel du patient.');
  assert.equal(decrypted[1].text, 'Ordonnance à renouveler.');
  assert.equal(segments[0].text, 'Diagnostic confidentiel du patient.', 'source segments stay untouched');

  const summaries = privacyEncryptionService.encryptSummaries({ quick: 'Résumé médical privé' }, medical, { env: ENV_KEY });
  assert.equal(summaries.encrypted, true);
  assert.equal(summaries.summaries.quick.startsWith('goonenc:v'), true);
  const plainSummaries = privacyEncryptionService.decryptSummaries(summaries.summaries, { env: ENV_KEY });
  assert.equal(plainSummaries.quick, 'Résumé médical privé');

  const audio = privacyEncryptionService.buildAudioEncryptionMetadata(medical, { env: ENV_KEY });
  assert.equal(audio.required, true);
  assert.equal(audio.encrypted, true);
  assert.equal(audio.serverSideEncryption, true);
  assert.ok(audio.keyId);
});

// ---------------------------------------------------------------------------
// Fine-grained access control
// ---------------------------------------------------------------------------

test('Phase M RBAC catalog exposes fine-grained privacy permissions to managers', () => {
  const keys = new Set(rbacService.PERMISSIONS.map((permission) => permission.key));
  for (const permission of [
    'meetings:transcript:read',
    'meetings:summary:read',
    'meetings:recording:read',
    'meetings:share',
    'meetings:export',
    'meetings:delete',
    'meetings:restore',
    'meetings:anonymize',
    'meetings:privacy:manage',
  ]) {
    assert.equal(keys.has(permission), true, `missing permission ${permission}`);
  }
  const manager = rbacService.DEFAULT_ROLES.find((role) => role.key === 'manager');
  for (const permission of ['meetings:transcript:read', 'meetings:summary:read', 'meetings:recording:read', 'meetings:export', 'meetings:delete', 'meetings:restore', 'meetings:anonymize', 'meetings:privacy:manage']) {
    assert.equal(manager.permissions.includes(permission), true, `manager missing ${permission}`);
  }
  assert.ok(rbacService.DEFAULT_ROLE_VERSION >= 20);
});

test('Phase M access control enforces permissions, policy restrictions and audits allowed and blocked actions', async () => {
  const medical = privacyProfiles.normalizePolicy({ profileKey: 'medical' });
  const managerRole = rbacService.DEFAULT_ROLES.find((role) => role.key === 'manager');
  const audit = createAuditModels();

  const allowed = await privacyAccessService.authorizePrivacyAccess({
    action: 'transcript.read',
    companyId: COMPANY_ID,
    meetingId: MEETING_ID,
    access: { user: { _id: USER_ID }, company: { _id: COMPANY_ID }, role: managerRole, isOwner: false },
    policy: medical,
    models: audit.models,
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.permission, 'meetings:transcript:read');
  assert.equal(audit.privacyEvents.at(-1).eventType, 'privacy.access.allowed');
  assert.equal(audit.auditLogs.at(-1).action, 'meeting_privacy.access');

  const deniedAudit = createAuditModels();
  await assert.rejects(
    () => privacyAccessService.authorizePrivacyAccess({
      action: 'summary.read',
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      access: { user: { _id: USER_ID }, company: { _id: COMPANY_ID }, role: { key: 'staff', permissions: ['customers:read'] }, isOwner: false },
      policy: medical,
      models: deniedAudit.models,
    }),
    { code: 'PRIVACY_ACCESS_DENIED', status: 403 }
  );
  assert.equal(deniedAudit.privacyEvents.at(-1).eventType, 'privacy.access.blocked');
  assert.equal(deniedAudit.auditLogs.at(-1).action, 'meeting_privacy.access_denied');

  const roleDeniedAudit = createAuditModels();
  await assert.rejects(
    () => privacyAccessService.authorizePrivacyAccess({
      action: 'transcript.read',
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      access: { user: { _id: USER_ID }, company: { _id: COMPANY_ID }, role: { key: 'staff', permissions: ['meetings:transcript:read'] }, isOwner: false },
      policy: medical,
      models: roleDeniedAudit.models,
    }),
    { code: 'PRIVACY_ROLE_NOT_AUTHORIZED', status: 403 }
  );

  const exportDeniedAudit = createAuditModels();
  const noExport = privacyProfiles.normalizePolicy({ profileKey: 'standard', customConfig: { export: { allowed: false } } });
  await assert.rejects(
    () => privacyAccessService.authorizePrivacyAccess({
      action: 'export',
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      access: ownerAccess(),
      policy: noExport,
      models: exportDeniedAudit.models,
    }),
    { code: 'PRIVACY_EXPORT_FORBIDDEN', status: 403 }
  );

  const shareAudit = createAuditModels();
  await assert.rejects(
    () => privacyAccessService.authorizePrivacyAccess({
      action: 'share',
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      access: ownerAccess(),
      policy: medical,
      models: shareAudit.models,
    }),
    { code: 'PRIVACY_SHARING_FORBIDDEN', status: 403 }
  );

  const restricted = privacyProfiles.normalizePolicy({
    profileKey: 'medical',
    customConfig: { access: { restrictToAuthorized: true, authorizedUserIds: ['someone-else'], allowedRoles: ['manager'] } },
  });
  await assert.rejects(
    () => privacyAccessService.authorizePrivacyAccess({
      action: 'recording.read',
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      access: { user: { _id: USER_ID }, company: { _id: COMPANY_ID }, role: managerRole, isOwner: false },
      policy: restricted,
      audit: false,
    }),
    { code: 'PRIVACY_USER_NOT_AUTHORIZED', status: 403 }
  );

  for (const [action, permission] of Object.entries({
    'recording.read': 'meetings:recording:read',
    delete: 'meetings:delete',
    restore: 'meetings:restore',
    anonymize: 'meetings:anonymize',
    export: 'meetings:export',
    'privacy.manage': 'meetings:privacy:manage',
  })) {
    const check = await privacyAccessService.authorizePrivacyAccess({
      action,
      companyId: COMPANY_ID,
      meetingId: MEETING_ID,
      access: ownerAccess(),
      policy: medical,
      audit: false,
    });
    assert.equal(check.permission, permission);
  }
});

// ---------------------------------------------------------------------------
// Compliance reports
// ---------------------------------------------------------------------------

test('Phase M compliance report aggregates accesses, exports, deletions, policies and privacy events', async () => {
  const occurredAt = new Date('2026-12-10T09:00:00.000Z');
  const rows = [
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.access.allowed', action: 'privacy.transcript.read.allowed', outcome: 'allowed', actorId: USER_ID, meetingId: MEETING_ID, profileKey: 'medical', aiMode: 'local_only', occurredAt },
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.access.blocked', action: 'privacy.export.blocked', outcome: 'blocked', reasonCode: 'PRIVACY_EXPORT_FORBIDDEN', actorId: USER_ID, meetingId: MEETING_ID, profileKey: 'medical', occurredAt },
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.data.exported', action: 'meeting.privacy.export', outcome: 'allowed', actorId: USER_ID, meetingId: MEETING_ID, profileKey: 'medical', occurredAt },
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.data.deleted', action: 'meeting.privacy.delete', outcome: 'allowed', actorId: USER_ID, meetingId: MEETING_ID, profileKey: 'medical', occurredAt },
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.data.restored', action: 'meeting.privacy.restore', outcome: 'allowed', actorId: USER_ID, meetingId: MEETING_ID, profileKey: 'medical', occurredAt },
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.data.anonymized', action: 'meeting.privacy.anonymize', outcome: 'allowed', actorId: USER_ID, meetingId: MEETING_ID, profileKey: 'medical', occurredAt },
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.policy.updated', action: 'company.privacy_policy.update', outcome: 'recorded', actorId: USER_ID, profileKey: 'medical', occurredAt },
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.consent.blocked', action: 'meeting.audio.blocked', outcome: 'blocked', reasonCode: 'PRIVACY_CONSENT_REQUIRED', actorId: USER_ID, meetingId: MEETING_ID, profileKey: 'medical', occurredAt },
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.ai.blocked', action: 'meeting.ai.provider_blocked', outcome: 'blocked', reasonCode: 'PRIVACY_EXTERNAL_AI_FORBIDDEN', actorId: USER_ID, meetingId: MEETING_ID, profileKey: 'medical', provider: 'openai', occurredAt },
    { _id: new mongoose.Types.ObjectId(), eventType: 'privacy.redaction.applied', action: 'meeting.intelligence.redaction', outcome: 'recorded', meetingId: MEETING_ID, profileKey: 'medical', occurredAt },
  ];
  let capturedFilter = null;
  const audit = createAuditModels();
  const PrivacyEvent = {
    find(filter) {
      capturedFilter = filter;
      return query(rows);
    },
    create: audit.models.PrivacyEvent.create,
  };
  const PrivacyProfile = { findOne: () => query(null) };
  const report = await complianceReportService.generateComplianceReport({
    companyId: COMPANY_ID,
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-17T23:59:59.000Z',
    actorId: USER_ID,
    models: { ...audit.models, PrivacyProfile, PrivacyEvent },
    now: new Date('2026-12-17T12:00:00.000Z'),
  });

  assert.equal(String(capturedFilter.companyId), String(COMPANY_ID));
  assert.ok(capturedFilter.occurredAt.$gte instanceof Date);
  assert.ok(capturedFilter.occurredAt.$lte instanceof Date);
  assert.equal(report.complianceClaim, false);
  assert.match(report.notice, /ne certifie pas une conformité réglementaire/i);
  assert.equal(report.summary.totalEvents, rows.length);
  assert.equal(report.summary.accessCount, 1);
  assert.equal(report.summary.accessDeniedCount, 1);
  assert.equal(report.summary.exportCount, 1);
  assert.equal(report.summary.deletionCount, 1);
  assert.equal(report.summary.restorationCount, 1);
  assert.equal(report.summary.anonymizationCount, 1);
  assert.equal(report.summary.policyUpdateCount, 1);
  assert.equal(report.summary.consentEventCount, 1);
  assert.equal(report.summary.aiEventCount, 1);
  assert.equal(report.summary.redactionCount, 1);
  assert.equal(report.summary.blockedCount, 3);
  assert.ok(report.policySummary.appliedPolicies.includes('medical'));
  assert.equal(report.exports.length, 1);
  assert.equal(report.deletions.length, 1);
  assert.equal(report.accesses.length, 1);
  assert.equal(report.privacyEvents.length, rows.length);
  assert.equal(audit.privacyEvents.at(-1).eventType, 'privacy.report.generated');
  assert.equal(audit.auditLogs.at(-1).action, 'meeting_privacy.report');
});

// ---------------------------------------------------------------------------
// Runtime integration: AI provider authorization & redaction
// ---------------------------------------------------------------------------

test('Phase M AI runtime blocks external providers for Medical before any provider call', async (context) => {
  const audit = createAuditModels();
  let executeCalls = 0;
  let guardCalls = 0;
  context.mock.method(aiCostGuardService, 'blockExpensiveOperation', async () => {
    guardCalls += 1;
    return { estimatedCostUsd: 0.001, estimate: { confidence: 0.8 } };
  });
  context.mock.method(aiProviderService, 'executeTask', async () => {
    executeCalls += 1;
    return { task: 'summary', provider: 'openai', model: 'gpt-4o-mini', result: '{}', attempts: [], failures: [] };
  });
  context.mock.method(aiRequestLogService, 'recordAIRequest', async () => null);
  context.mock.method(meetingMetricsService, 'recordAIMetric', async () => null);
  context.mock.method(meetingAnalyticsService, 'recordMeetingAnalytics', async () => null);

  const medical = privacyProfiles.normalizePolicy({ profileKey: 'medical' });
  await assert.rejects(
    () => aiIntelligenceService.runIntelligenceAiTask({
      task: 'summary',
      operation: 'summary',
      input: { transcript: 'Diagnostic patient confidentiel' },
      settings: { provider: 'openai', model: 'gpt-4o-mini' },
      companyId: String(COMPANY_ID),
      meetingId: String(MEETING_ID),
      userId: USER_ID,
      options: {
        env: {},
        privacy: {
          policy: medical,
          enforceConsent: true,
          consents: [{ participantKey: 'p1', grantedAt: new Date(), revokedAt: null }],
          participants: [{ participantKey: 'p1', consentStatus: 'granted' }],
          models: audit.models,
        },
      },
      now: new Date('2026-12-17T12:00:00.000Z'),
    }),
    (error) => {
      assert.equal(error.code, 'PRIVACY_EXTERNAL_AI_FORBIDDEN');
      assert.equal(error.status, 403);
      return true;
    }
  );
  assert.equal(executeCalls, 0, 'provider must not be called when blocked');
  assert.equal(guardCalls, 0, 'cost guard is only reached after privacy authorization');
  assert.equal(audit.privacyEvents.some((event) => event.eventType === 'privacy.ai.blocked'), true);
});

test('Phase M AI runtime redacts sensitive data before sending prompts to a provider', async (context) => {
  let capturedInput = null;
  context.mock.method(aiCostGuardService, 'blockExpensiveOperation', async () => ({
    estimatedCostUsd: 0.001,
    estimate: { confidence: 0.8 },
  }));
  context.mock.method(aiProviderService, 'executeTask', async (_task, input) => {
    capturedInput = input;
    return { task: 'summary', provider: 'openai', model: 'gpt-4o-mini', result: '{"summaries":{}}', attempts: [], failures: [] };
  });
  context.mock.method(aiRequestLogService, 'recordAIRequest', async () => null);
  context.mock.method(meetingMetricsService, 'recordAIMetric', async () => null);
  context.mock.method(meetingAnalyticsService, 'recordMeetingAnalytics', async () => null);

  const policy = privacyProfiles.normalizePolicy({
    profileKey: 'custom',
    aiMode: 'standard',
    allowedAiProviders: ['openai'],
    customConfig: {
      consent: { required: false },
      masking: { enabled: true, mode: 'mask', categories: ['contact', 'names'], useRedactedTextForAi: true },
    },
  });
  const result = await aiIntelligenceService.runIntelligenceAiTask({
    task: 'summary',
    operation: 'summary',
    input: {
      meeting: { participants: ['Jean Dupont'] },
      transcript: 'Jean Dupont a écrit à jean.dupont@example.com et au 06 12 34 56 78.',
    },
    settings: { provider: 'openai', model: 'gpt-4o-mini' },
    companyId: String(COMPANY_ID),
    meetingId: String(MEETING_ID),
    userId: USER_ID,
    options: {
      env: {},
      privacy: {
        policy,
        enforceConsent: true,
        consents: [],
        participants: [],
        audit: false,
        knownNames: ['Jean Dupont'],
      },
    },
    now: new Date('2026-12-17T12:00:00.000Z'),
  });
  assert.equal(result.ok, true);
  assert.ok(capturedInput);
  const serialized = JSON.stringify(capturedInput);
  assert.equal(serialized.includes('jean.dupont@example.com'), false);
  assert.equal(serialized.includes('06 12 34 56 78'), false);
  assert.equal(serialized.includes('Jean Dupont'), false);
  assert.match(serialized, /\[EMAIL_1\]/);
  assert.match(serialized, /\[NAME_1\]/);
});

// ---------------------------------------------------------------------------
// API routes & static guarantees
// ---------------------------------------------------------------------------

test('Phase M privacy routes are exposed and never write outbox events directly', async () => {
  const source = await fs.promises.readFile(path.join(__dirname, '..', 'routes', 'meetingAiRoutes.js'), 'utf8');
  for (const routePath of [
    '/privacy/profiles',
    '/privacy/profile',
    '/privacy/compliance-report',
    '/sessions/:sessionId/privacy',
    '/sessions/:sessionId/privacy/verify',
    '/sessions/:sessionId/privacy/scan',
    '/sessions/:sessionId/privacy/redact-preview',
    '/sessions/:sessionId/transcript',
    '/sessions/:sessionId/export',
    '/sessions/:sessionId/data',
    '/sessions/:sessionId/restore',
    '/sessions/:sessionId/anonymize',
  ]) {
    assert.match(source, new RegExp(`router\\.(?:get|post|patch|delete)\\('${routePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`));
  }
  assert.doesNotMatch(source, /eventOutboxService\.createEvent/);
  assert.match(source, /sensitiveDataService/);
  assert.match(source, /authorizePrivacyAction/);

  const router = loadRouter();
  const handler = getHandler(router, '/privacy/profiles', 'get');
  const res = response();
  await handler({ user: { uid: 'owner' } }, res);
  assert.equal(res.statusCode, undefined);
  assert.equal(res.body.success, true);
  assert.deepEqual(res.body.data.profiles.map((profile) => profile.key), ['standard', 'medical', 'legal', 'financial', 'hr', 'government', 'custom']);
  assert.equal(res.body.data.notice.includes('ne certifie pas'), true);
});

test('Phase M transcript read route uses privacy access check and decrypts encrypted segments for authorized users', async (context) => {
  const encrypted = privacyEncryptionService.encryptSegments(
    [{ speakerId: 's1', startTime: 0, endTime: 2, text: 'Contenu médical chiffré' }],
    privacyProfiles.normalizePolicy({ profileKey: 'medical' }),
    { env: ENV_KEY }
  ).segments;
  let permissionSeen = '';
  context.mock.method(MeetingSession, 'findById', async () => ({
    _id: MEETING_ID,
    companyId: COMPANY_ID,
    ownerId: USER_ID,
    status: 'completed',
    language: 'fr',
    title: 'Consultation',
  }));
  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ permission }) => {
    permissionSeen = permission;
    return ownerAccess();
  });
  context.mock.method(MeetingTranscript, 'findOne', () => query({
    _id: new mongoose.Types.ObjectId(),
    status: 'completed',
    language: 'fr',
    segments: encrypted,
    metadata: { encrypted: true },
  }));
  const previousKey = process.env.MEETING_ENCRYPTION_KEY;
  process.env.MEETING_ENCRYPTION_KEY = ENV_KEY.MEETING_ENCRYPTION_KEY;
  try {
    const router = loadRouter();
    const handler = getHandler(router, '/sessions/:sessionId/transcript', 'get');
    const res = response();
    await handler({
      user: { uid: 'owner-firebase' },
      params: { sessionId: String(MEETING_ID) },
      query: {},
      ip: '127.0.0.1',
      get: () => 'test-agent',
    }, res);
    assert.equal(res.statusCode, undefined);
    assert.equal(permissionSeen, 'meetings:read');
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.encrypted, true);
    assert.equal(res.body.data.text, 'Contenu médical chiffré');
    assert.equal(res.body.data.profileKey, 'standard');
  } finally {
    if (previousKey === undefined) delete process.env.MEETING_ENCRYPTION_KEY;
    else process.env.MEETING_ENCRYPTION_KEY = previousKey;
  }
});
