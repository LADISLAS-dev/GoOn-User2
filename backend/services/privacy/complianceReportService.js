const mongoose = require('mongoose');
const PrivacyEvent = require('../../models/PrivacyEvent');
const privacyPolicyService = require('./privacyPolicyService');
const { recordPrivacyEvent, PRIVACY_EVENT_TYPES } = require('./privacyAuditService');
const { NOTICE } = require('./privacyProfiles');

function invalidRange(message, code = 'INVALID_COMPLIANCE_RANGE') {
  const error = new Error(message);
  error.status = 400;
  error.code = code;
  return error;
}

function normalizeDate(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw invalidRange('Date de rapport invalide.');
  return date;
}

function isDbReady() {
  return mongoose.connection?.readyState === 1;
}

async function resolveQuery(query) {
  if (!query) return [];
  if (typeof query.lean === 'function') return query.lean();
  return query;
}

function countBy(items, selector) {
  const counts = {};
  for (const item of items) {
    const key = selector(item) || 'unknown';
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

async function loadEvents({ companyId, meetingId = null, from, to, models, limit = 1000 }) {
  const canLookup = Boolean(models?.PrivacyEvent) || isDbReady();
  if (!canLookup) return [];
  const Model = models?.PrivacyEvent || PrivacyEvent;
  const filter = { companyId, occurredAt: { $gte: from, $lte: to } };
  if (meetingId) filter.meetingId = meetingId;
  let query = Model.find(filter).sort({ occurredAt: -1 }).limit(Math.min(Math.max(Number(limit) || 1000, 1), 5000));
  const items = await resolveQuery(query);
  return Array.isArray(items) ? items : [];
}

async function generateComplianceReport({
  companyId,
  meetingId = null,
  from = null,
  to = null,
  limit = 1000,
  actorId = null,
  req = null,
  models = null,
  now = new Date(),
  audit = true,
} = {}) {
  if (!companyId) throw invalidRange('Identifiant d’entreprise obligatoire.', 'INVALID_COMPANY_ID');
  const at = now instanceof Date ? now : new Date(now);
  const end = normalizeDate(to, Number.isFinite(at.getTime()) ? at : new Date());
  const defaultStart = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
  const start = normalizeDate(from, defaultStart);
  if (start.getTime() > end.getTime()) {
    throw invalidRange('La date de début doit précéder la date de fin.');
  }

  const [events, policy] = await Promise.all([
    loadEvents({ companyId, meetingId, from: start, to: end, models, limit }),
    privacyPolicyService.resolveCompanyPolicy({ companyId, models }),
  ]);

  const normalizedEvents = events.map((event) => ({
    id: event._id ? String(event._id) : null,
    eventType: event.eventType || '',
    action: event.action || '',
    outcome: event.outcome || 'recorded',
    reasonCode: event.reasonCode || '',
    message: event.message || '',
    actorId: event.actorId ? String(event.actorId) : null,
    meetingId: event.meetingId ? String(event.meetingId) : null,
    resourceType: event.resourceType || '',
    resourceId: event.resourceId || '',
    profileKey: event.profileKey || '',
    aiMode: event.aiMode || '',
    provider: event.provider || '',
    metadata: event.metadata && typeof event.metadata === 'object' ? event.metadata : {},
    occurredAt: event.occurredAt ? new Date(event.occurredAt).toISOString() : null,
  }));

  const accesses = normalizedEvents.filter((event) => event.eventType === 'privacy.access.allowed');
  const accessDenied = normalizedEvents.filter((event) => event.eventType === 'privacy.access.blocked');
  const exports = normalizedEvents.filter((event) => event.eventType === 'privacy.data.exported');
  const deletions = normalizedEvents.filter((event) => event.eventType === 'privacy.data.deleted');
  const restorations = normalizedEvents.filter((event) => event.eventType === 'privacy.data.restored');
  const anonymizations = normalizedEvents.filter((event) => event.eventType === 'privacy.data.anonymized');
  const consentEvents = normalizedEvents.filter((event) => event.eventType.startsWith('privacy.consent.'));
  const aiEvents = normalizedEvents.filter((event) => event.eventType.startsWith('privacy.ai.'));
  const policyEvents = normalizedEvents.filter((event) => event.eventType === 'privacy.policy.updated');
  const blockingEvents = normalizedEvents.filter((event) => event.outcome === 'blocked');
  const sensitiveScans = normalizedEvents.filter((event) => event.eventType === 'privacy.sensitive.scan');
  const redactions = normalizedEvents.filter((event) => event.eventType === 'privacy.redaction.applied');

  const appliedPolicies = [...new Set([
    policy.profileKey,
    ...normalizedEvents.map((event) => event.profileKey).filter(Boolean),
  ])];
  const appliedAiModes = [...new Set(normalizedEvents.map((event) => event.aiMode).filter(Boolean))];

  const report = {
    companyId: String(companyId),
    meetingId: meetingId ? String(meetingId) : null,
    generatedAt: (Number.isFinite(at.getTime()) ? at : new Date()).toISOString(),
    period: { from: start.toISOString(), to: end.toISOString() },
    notice: NOTICE,
    complianceClaim: false,
    policySummary: {
      profileKey: policy.profileKey,
      aiMode: policy.aiMode,
      retentionDays: policy.retentionDays,
      recordingRetentionDays: policy.recordingRetentionDays,
      encryptionRequired: policy.encryptionRequired,
      maskingEnabled: policy.maskingEnabled,
      exportAllowed: policy.exportAllowed,
      sharingAllowed: policy.sharingAllowed,
      externalAiAllowed: policy.externalAiAllowed,
      allowedAiProviders: policy.allowedAiProviders,
      appliedPolicies,
      appliedAiModes,
    },
    summary: {
      totalEvents: normalizedEvents.length,
      accessCount: accesses.length,
      accessDeniedCount: accessDenied.length,
      exportCount: exports.length,
      deletionCount: deletions.length,
      restorationCount: restorations.length,
      anonymizationCount: anonymizations.length,
      blockedCount: blockingEvents.length,
      consentEventCount: consentEvents.length,
      aiEventCount: aiEvents.length,
      policyUpdateCount: policyEvents.length,
      sensitiveScanCount: sensitiveScans.length,
      redactionCount: redactions.length,
      byEventType: countBy(normalizedEvents, (event) => event.eventType),
      byOutcome: countBy(normalizedEvents, (event) => event.outcome),
      byReasonCode: countBy(blockingEvents, (event) => event.reasonCode),
    },
    accesses,
    accessDenied,
    exports,
    deletions,
    restorations,
    anonymizations,
    appliedPolicies: policyEvents,
    consentEvents,
    aiEvents,
    privacyEvents: normalizedEvents,
  };

  if (audit !== false) {
    await recordPrivacyEvent({
      companyId,
      meetingId,
      actorId,
      req,
      eventType: PRIVACY_EVENT_TYPES.REPORT_GENERATED,
      action: 'meeting.privacy.compliance_report',
      resourceType: 'compliance_report',
      resourceId: String(companyId),
      entityType: 'privacy_profile',
      entityId: String(companyId),
      outcome: 'recorded',
      profileKey: policy.profileKey,
      aiMode: policy.aiMode,
      message: 'Rapport de conformité de confidentialité généré.',
      metadata: {
        from: report.period.from,
        to: report.period.to,
        totalEvents: normalizedEvents.length,
        meetingId: meetingId ? String(meetingId) : null,
      },
    }, { models: models || {} });
  }

  return report;
}

module.exports = {
  generateComplianceReport,
  loadEvents,
};
