const mongoose = require('mongoose');
const MeetingConsent = require('../../models/MeetingConsent');
const MeetingParticipant = require('../../models/MeetingParticipant');
const { recordPrivacyEvent, PRIVACY_EVENT_TYPES } = require('./privacyAuditService');
const { normalizePolicy, resolveAiProviderAuthorization } = require('./privacyProfiles');
const privacyPolicyService = require('./privacyPolicyService');

function privacyBlockError(message, code = 'PRIVACY_BLOCKED', status = 403, extra = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  Object.assign(error, extra);
  return error;
}

function isDbReady() {
  return mongoose.connection?.readyState === 1;
}

function normalizeConsents(consents = []) {
  return (Array.isArray(consents) ? consents : []).filter((consent) => consent && typeof consent === 'object');
}

function normalizeParticipants(participants = []) {
  return (Array.isArray(participants) ? participants : [])
    .filter((participant) => participant && typeof participant === 'object' && participant.isActive !== false);
}

async function resolveQuery(query) {
  if (!query) return [];
  if (typeof query.lean === 'function') return query.lean();
  return query;
}

async function loadConsentData({ companyId, meetingId, models, now }) {
  const canLookup = Boolean(models?.MeetingConsent || models?.MeetingParticipant) || isDbReady();
  if (!canLookup) return { consents: null, participants: null, loaded: false };
  const ConsentModel = models?.MeetingConsent || MeetingConsent;
  const ParticipantModel = models?.MeetingParticipant || MeetingParticipant;
  const [consents, participants] = await Promise.all([
    resolveQuery(ConsentModel.find({ companyId, meetingId, revokedAt: null })),
    resolveQuery(ParticipantModel.find({ companyId, meetingId })),
  ]);
  return {
    consents: Array.isArray(consents) ? consents : [],
    participants: Array.isArray(participants) ? participants : [],
    loaded: true,
  };
}

function isActiveConsent(consent, now) {
  if (!consent || consent.revokedAt) return false;
  if (consent.retentionExpiresAt && new Date(consent.retentionExpiresAt).getTime() <= now.getTime()) return false;
  if (consent.status && String(consent.status).toLowerCase() === 'revoked') return false;
  return true;
}

function uniqueParticipantKeys(participants = []) {
  return [...new Set(
    normalizeParticipants(participants)
      .map((participant) => String(participant.participantKey || participant.id || '').trim())
      .filter(Boolean)
  )];
}

function checkConsentAndParticipants({ policy, action, consents, participants, now }) {
  const requiresConsent = policy.consent?.required !== false && ['audio', 'ai', 'processing', 'transcription', 'recording'].includes(action);
  if (!requiresConsent) return null;

  const activeConsents = normalizeConsents(consents).filter((consent) => isActiveConsent(consent, now));
  if (!activeConsents.length) {
    return {
      code: 'PRIVACY_CONSENT_REQUIRED',
      status: 409,
      message: 'Un consentement actif est requis avant tout traitement audio ou IA. Demandez l’accord des participants puis réessayez.',
    };
  }

  const participantList = normalizeParticipants(participants);
  const unauthorized = participantList.find((participant) => {
    const status = String(participant.status || participant.authorizationStatus || '').toLowerCase();
    const consentStatus = String(participant.consentStatus || '').toLowerCase();
    return participant.authorized === false
      || ['unauthorized', 'blocked', 'denied', 'removed'].includes(status)
      || ['revoked', 'denied', 'unauthorized'].includes(consentStatus);
  });
  if (unauthorized) {
    return {
      code: 'PRIVACY_PARTICIPANT_NOT_AUTHORIZED',
      status: 403,
      message: 'Un participant n’est pas autorisé pour ce traitement. Retirez-le ou faites valider son consentement avant de continuer.',
    };
  }

  if (policy.consent?.requireAllParticipants === true && participantList.length) {
    const activeKeys = new Set(activeConsents.map((consent) => String(consent.participantKey || '').trim()).filter(Boolean));
    const missingConsent = participantList.find((participant) => {
      const consentStatus = String(participant.consentStatus || '').toLowerCase();
      if (consentStatus === 'not_required') return false;
      const key = String(participant.participantKey || participant.id || '').trim();
      if (consentStatus && consentStatus !== 'granted') return true;
      return key && activeKeys.size > 0 && !activeKeys.has(key);
    });
    if (missingConsent) {
      return {
        code: 'PRIVACY_PARTICIPANT_CONSENT_MISSING',
        status: 409,
        message: 'La politique de confidentialité exige le consentement de tous les participants autorisés avant le traitement.',
      };
    }
  }
  return null;
}

async function verifyProcessing(input = {}, options = {}) {
  const {
    companyId,
    meetingId = null,
    action = 'processing',
    provider = '',
    session = null,
    settings = null,
    policy: explicitPolicy = null,
    consents: explicitConsents = undefined,
    participants: explicitParticipants = undefined,
    models = null,
    req = null,
    actorId = null,
    now = new Date(),
    audit = true,
    resourceType = 'meeting',
    resourceId = '',
    entityType = null,
    entityId = null,
    reasonMetadata = {},
  } = input;
  const at = now instanceof Date ? now : new Date(now);
  const safeNow = Number.isFinite(at.getTime()) ? at : new Date();
  const normalizedAction = String(action || 'processing').trim().toLowerCase();

  const policy = explicitPolicy
    ? normalizePolicy(explicitPolicy)
    : await privacyPolicyService.resolveRuntimePolicy({
      companyId,
      meetingId,
      session,
      settings,
      models,
    });

  let consents = explicitConsents;
  let participants = explicitParticipants;
  if (consents === undefined || participants === undefined) {
    const loaded = await loadConsentData({ companyId, meetingId, models, now: safeNow });
    if (loaded.loaded) {
      if (consents === undefined) consents = loaded.consents;
      if (participants === undefined) participants = loaded.participants;
    } else {
      if (consents === undefined) consents = [];
      if (participants === undefined) participants = [];
    }
  }

  const failure = (() => {
    const consentFailure = checkConsentAndParticipants({
      policy,
      action: normalizedAction,
      consents,
      participants,
      now: safeNow,
    });
    if (consentFailure) return consentFailure;

    const isAiAction = ['ai', 'external_ai', 'transcription', 'audio', 'recording'].includes(normalizedAction);
    if (isAiAction && provider) {
      const authorization = resolveAiProviderAuthorization(policy, provider);
      if (!authorization.allowed) {
        return {
          code: authorization.code,
          status: 403,
          message: authorization.message,
        };
      }
    }
    return null;
  })();

  const eventBase = {
    companyId,
    meetingId,
    actorId,
    req,
    profileKey: policy.profileKey,
    aiMode: policy.aiMode,
    provider: String(provider || ''),
    resourceType,
    resourceId: String(resourceId || meetingId || ''),
    entityType: entityType || (meetingId ? 'meeting_session' : 'privacy_profile'),
    entityId: entityId || String(meetingId || companyId || ''),
    metadata: {
      action: normalizedAction,
      profileKey: policy.profileKey,
      aiMode: policy.aiMode,
      ...reasonMetadata,
    },
  };

  if (failure) {
    if (audit !== false) {
      const isAi = failure.code === 'PRIVACY_EXTERNAL_AI_FORBIDDEN'
        || failure.code === 'PRIVACY_AI_PROVIDER_NOT_ALLOWED';
      await recordPrivacyEvent({
        ...eventBase,
        eventType: isAi ? PRIVACY_EVENT_TYPES.AI_BLOCKED : PRIVACY_EVENT_TYPES.CONSENT_BLOCKED,
        action: `meeting.${normalizedAction}.blocked`,
        outcome: 'blocked',
        reasonCode: failure.code,
        message: failure.message,
      }, { models: models || {} });
    }
    throw privacyBlockError(failure.message, failure.code, failure.status, {
      profileKey: policy.profileKey,
      aiMode: policy.aiMode,
      action: normalizedAction,
      auditEvent: true,
    });
  }

  if (audit !== false && (policy.access?.logAllAccess || policy.profileKey !== 'standard' || normalizedAction === 'ai')) {
    await recordPrivacyEvent({
      ...eventBase,
      eventType: normalizedAction === 'ai' && provider
        ? PRIVACY_EVENT_TYPES.AI_ALLOWED
        : PRIVACY_EVENT_TYPES.CONSENT_VERIFIED,
      action: `meeting.${normalizedAction}.verified`,
      outcome: 'allowed',
      message: 'Vérification de confidentialité et de consentement réussie.',
    }, { models: models || {} });
  }

  return {
    verified: true,
    allowed: true,
    action: normalizedAction,
    profileKey: policy.profileKey,
    aiMode: policy.aiMode,
    provider: String(provider || ''),
    policy,
    notice: policy.notice,
    checkedAt: safeNow.toISOString(),
  };
}

module.exports = {
  checkConsentAndParticipants,
  isActiveConsent,
  loadConsentData,
  privacyBlockError,
  uniqueParticipantKeys,
  verifyProcessing,
};
