const test = require('node:test');
const assert = require('node:assert/strict');
const AuditLog = require('../models/AuditLog');
const {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  PLATFORM_ACTIONS,
  buildAuditLogRecord,
} = require('../services/auditLogService');

test('platform user access changes retain the admin reason in the audit record', () => {
  const record = buildAuditLogRecord(
    { ip: '127.0.0.1', get: () => 'admin-test' },
    {
      scope: 'platform',
      actorId: 'admin-user-id',
      action: 'user.access.update',
      entityType: 'user',
      entityId: 'target-user-id',
      changedFields: ['status', 'reason', 'unapprovedField'],
      reason: 'Support case 123 needs investigation',
    }
  );

  assert.equal(record.reason, 'Support case 123 needs investigation');
  assert.deepEqual(record.changedFields, ['status', 'reason']);
  assert.equal(record.scope, 'platform');
});

test('platform business profile updates retain the admin reason and changed fields', () => {
  const record = buildAuditLogRecord(
    { ip: '127.0.0.1', get: () => 'admin-test' },
    {
      scope: 'platform',
      actorId: 'admin-user-id',
      companyId: 'company-id',
      action: 'company.update',
      entityType: 'company',
      entityId: 'company-id',
      changedFields: ['name', 'description', 'unexpected'],
      reason: 'Correct requested business profile details',
    }
  );

  assert.equal(record.reason, 'Correct requested business profile details');
  assert.deepEqual(record.changedFields, ['name', 'description']);
  assert.equal(record.scope, 'platform');
});

test('platform store deletion is an auditable action with an admin reason', () => {
  const record = buildAuditLogRecord(
    { ip: '127.0.0.1', get: () => 'admin-test' },
    {
      scope: 'platform',
      actorId: 'admin-user-id',
      action: 'company.delete',
      entityType: 'company',
      entityId: 'company-id',
      changedFields: ['status'],
      reason: 'Owner requested deletion through support case 123',
    }
  );

  assert.equal(record.reason, 'Owner requested deletion through support case 123');
  assert.equal(record.scope, 'platform');
});

test('business category transfers preserve the old and new categories and type field in audit history', () => {
  const record = buildAuditLogRecord(
    { ip: '127.0.0.1', get: () => 'admin-test' },
    {
      scope: 'platform', actorId: 'admin-user-id', action: 'company.category_transfer',
      entityType: 'company', entityId: 'company-id', changedFields: ['businessTypeId', 'categoryId', 'categoryIds'],
      previousValue: '4', newValue: '9', reason: 'Correct business category',
    }
  );
  assert.deepEqual(record.changedFields, ['businessTypeId', 'categoryId', 'categoryIds']);
  assert.equal(record.previousValue, '4');
  assert.equal(record.newValue, '9');
});

test('audit model enums stay aligned with the service allowlists', () => {
  const actionEnum = new Set(AuditLog.schema.path('action').enumValues);
  const entityEnum = new Set(AuditLog.schema.path('entityType').enumValues);
  assert.deepEqual([...AUDIT_ACTIONS].filter((action) => !actionEnum.has(action)), []);
  assert.deepEqual([...AUDIT_ENTITY_TYPES].filter((entity) => !entityEnum.has(entity)), []);
  assert.deepEqual([...PLATFORM_ACTIONS].filter((action) => !AUDIT_ACTIONS.has(action)), []);
});

test('business documents, tasks, workflows and platform reward actions build valid audit records', () => {
  const cases = [
    ['document.create', 'business_document', ['attachments']],
    ['task.create', 'business_task', ['status']],
    ['workflow.start', 'business_workflow_run', ['taskIds']],
    ['ai_content.review', 'company_ai_content_draft', ['reviewed']],
    ['company.booking_settings.update', 'company', ['bookingSettings']],
    ['sales_order.ready', 'sales_order', ['status']],
  ];
  for (const [action, entityType, changedFields] of cases) {
    const record = buildAuditLogRecord(
      { ip: '127.0.0.1', get: () => 'test-agent' },
      { companyId: 'company-id', actorId: 'user-id', action, entityType, entityId: 'entity-id', changedFields },
    );
    assert.equal(record.action, action);
    assert.deepEqual(record.changedFields, changedFields);
  }
  for (const action of [
    'delegation.setup_link',
    'rewards.points_claim.resolve_attempt',
    'rewards.points_claim.resolve',
    'rewards.points_claim.reject_attempt',
    'rewards.points_claim.reject',
  ]) {
    const record = buildAuditLogRecord(
      { ip: '127.0.0.1', get: () => 'admin-agent' },
      { scope: 'platform', actorId: 'admin-id', action, entityType: 'rewards_point_claim', entityId: 'claim-id' },
    );
    assert.equal(record.action, action);
    assert.equal(record.scope, 'platform');
  }
});