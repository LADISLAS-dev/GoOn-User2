const mongoose = require('mongoose');
const PrivacyEvent = require('../../models/PrivacyEvent');
const { logAuditEvent } = require('../auditLogService');

const PRIVACY_EVENT_TYPES = Object.freeze({
  ACCESS_ALLOWED: 'privacy.access.allowed',
  ACCESS_BLOCKED: 'privacy.access.blocked',
  CONSENT_VERIFIED: 'privacy.consent.verified',
  CONSENT_BLOCKED: 'privacy.consent.blocked',
  AI_ALLOWED: 'privacy.ai.allowed',
  AI_BLOCKED: 'privacy.ai.blocked',
  POLICY_UPDATED: 'privacy.policy.updated',
  SENSITIVE_SCAN: 'privacy.sensitive.scan',
  REDACTION_APPLIED: 'privacy.redaction.applied',
  DATA_EXPORTED: 'privacy.data.exported',
  DATA_DELETED: 'privacy.data.deleted',
  DATA_RESTORED: 'privacy.data.restored',
  DATA_ANONYMIZED: 'privacy.data.anonymized',
  REPORT_GENERATED: 'privacy.report.generated',
  SHARING_BLOCKED: 'privacy.sharing.blocked',
  ENCRYPTION_ENFORCED: 'privacy.encryption.enforced',
});

const AUDIT_ACTION_MAP = Object.freeze({
  'privacy.access.allowed': 'meeting_privacy.access',
  'privacy.access.blocked': 'meeting_privacy.access_denied',
  'privacy.consent.verified': 'meeting_privacy.consent_verified',
  'privacy.consent.blocked': 'meeting_privacy.consent_blocked',
  'privacy.ai.allowed': 'meeting_privacy.ai_allowed',
  'privacy.ai.blocked': 'meeting_privacy.ai_blocked',
  'privacy.policy.updated': 'meeting_privacy.policy_update',
  'privacy.sensitive.scan': 'meeting_privacy.sensitive_scan',
  'privacy.redaction.applied': 'meeting_privacy.redaction',
  'privacy.data.exported': 'meeting_privacy.export',
  'privacy.data.deleted': 'meeting_privacy.delete',
  'privacy.data.restored': 'meeting_privacy.restore',
  'privacy.data.anonymized': 'meeting_privacy.anonymize',
  'privacy.report.generated': 'meeting_privacy.report',
  'privacy.sharing.blocked': 'meeting_privacy.sharing_blocked',
  'privacy.encryption.enforced': 'meeting_privacy.encryption_enforced',
});

function toPlainError(error) {
  return {
    code: String(error?.code || 'PRIVACY_EVENT_ERROR'),
    message: String(error?.message || error || 'Erreur de confidentialité').slice(0, 500),
  };
}

async function recordPrivacyEvent(input = {}, options = {}) {
  const eventType = String(input.eventType || '').trim().slice(0, 100);
  if (!eventType) return null;
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  const metadata = input.metadata && typeof input.metadata === 'object' ? input.metadata : {};
  const record = {
    companyId: input.companyId || null,
    meetingId: input.meetingId || null,
    actorId: input.actorId || null,
    actorType: input.actorType || (input.actorId ? 'user' : 'system'),
    eventType,
    action: String(input.action || eventType).slice(0, 100),
    resourceType: String(input.resourceType || '').slice(0, 60),
    resourceId: String(input.resourceId || '').slice(0, 120),
    outcome: ['allowed', 'blocked', 'recorded', 'failed'].includes(input.outcome) ? input.outcome : 'recorded',
    reasonCode: String(input.reasonCode || '').slice(0, 100),
    message: String(input.message || '').slice(0, 500),
    profileKey: String(input.profileKey || '').slice(0, 40),
    aiMode: String(input.aiMode || '').slice(0, 40),
    provider: String(input.provider || '').slice(0, 40),
    metadata,
    ipAddress: String(input.ipAddress || input.req?.ip || '').slice(0, 64),
    userAgent: String(input.userAgent || input.req?.get?.('user-agent') || '').slice(0, 256),
    occurredAt: Number.isFinite(occurredAt.getTime()) ? occurredAt : new Date(),
  };

  let saved = null;
  const Model = options.models?.PrivacyEvent || PrivacyEvent;
  const canPersist = Boolean(options.models?.PrivacyEvent) || mongoose.connection?.readyState === 1;
  if (canPersist) {
    try {
      saved = await Model.create(record);
    } catch (error) {
      // Privacy event persistence must not crash the request, but keep audit trail when possible.
      if (typeof options.onError === 'function') options.onError(toPlainError(error));
    }
  }

  const auditAction = AUDIT_ACTION_MAP[eventType];
  const canWriteAudit = Boolean(options.models?.AuditLog) || mongoose.connection?.readyState === 1 || options.callAuditLog === true;
  if (auditAction && record.companyId && canWriteAudit && input.skipAuditLog !== true) {
    const auditFields = [];
    if (record.profileKey) auditFields.push('privacyProfileKey');
    if (record.aiMode) auditFields.push('aiPrivacyMode');
    if (record.provider) auditFields.push('provider');
    if (record.reasonCode) auditFields.push('reason');
    try {
      const auditRecord = {
        companyId: record.companyId,
        actorId: record.actorId,
        actorType: record.actorType,
        action: auditAction,
        entityType: input.entityType || 'privacy_profile',
        entityId: String(input.entityId || input.meetingId || record.resourceId || record.companyId).slice(0, 80),
        changedFields: auditFields,
        ipAddress: record.ipAddress,
        userAgent: record.userAgent,
      };
      if (options.models?.AuditLog) {
        await options.models.AuditLog.create(auditRecord);
      } else {
        await logAuditEvent(input.req || {}, auditRecord);
      }
    } catch (_) {}
  }
  return saved || { ...record, persisted: false };
}

module.exports = {
  AUDIT_ACTION_MAP,
  PRIVACY_EVENT_TYPES,
  recordPrivacyEvent,
  toPlainError,
};
