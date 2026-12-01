const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizeBusinessTask } = require('../services/businessTaskService');

test('business tasks normalize their bounded fields and completion date', () => {
  const task = normalizeBusinessTask({
    title: '  Prepare monthly report ',
    description: ' Review sales and invoices. ',
    status: 'done',
    priority: 'high',
    dueAt: '2026-12-01T10:00:00.000Z',
  });

  assert.equal(task.title, 'Prepare monthly report');
  assert.equal(task.description, 'Review sales and invoices.');
  assert.equal(task.status, 'done');
  assert.equal(task.priority, 'high');
  assert.ok(task.dueAt instanceof Date);
  assert.ok(task.completedAt instanceof Date);
});

test('business tasks reject unknown statuses, priorities, invalid dates, and assignees', () => {
  assert.throws(() => normalizeBusinessTask({ title: 'Task', status: 'published' }), { status: 400 });
  assert.throws(() => normalizeBusinessTask({ title: 'Task', priority: 'critical' }), { status: 400 });
  assert.throws(() => normalizeBusinessTask({ title: 'Task', dueAt: 'next week' }), { status: 400 });
  assert.throws(() => normalizeBusinessTask({ title: 'Task', assigneeId: 'not-an-id' }), { status: 400 });
  assert.throws(() => normalizeBusinessTask({ title: 'Task', status: 'done', completedAt: 'invalid' }), { status: 400 });
});