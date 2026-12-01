const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAuditLogRecord } = require('../services/auditLogService');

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