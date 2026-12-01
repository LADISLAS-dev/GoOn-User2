const test = require('node:test');
const assert = require('node:assert/strict');

const { MAX_WORKFLOW_STEPS, normalizeBusinessWorkflow } = require('../services/businessWorkflowService');

test('business workflows normalize a reusable ordered checklist', () => {
  const workflow = normalizeBusinessWorkflow({
    title: '  New client onboarding ',
    description: 'First-week setup',
    steps: [
      { title: 'Collect requirements', priority: 'high', dueOffsetDays: 2 },
      { title: 'Prepare kickoff', description: 'Share the agenda.' },
    ],
  });

  assert.equal(workflow.title, 'New client onboarding');
  assert.deepEqual(workflow.steps.map((step) => step.title), ['Collect requirements', 'Prepare kickoff']);
  assert.equal(workflow.steps[0].priority, 'high');
  assert.equal(workflow.steps[1].priority, 'normal');
});

test('business workflows reject empty, oversized, or invalid steps', () => {
  assert.throws(() => normalizeBusinessWorkflow({ title: 'Workflow', steps: [] }), { status: 400 });
  assert.throws(() => normalizeBusinessWorkflow({ title: 'Workflow', steps: Array.from({ length: MAX_WORKFLOW_STEPS + 1 }, (_, index) => ({ title: `Step ${index}` })) }), { status: 400 });
  assert.throws(() => normalizeBusinessWorkflow({ title: 'Workflow', steps: [{ title: 'Step', priority: 'critical' }] }), { status: 400 });
  assert.throws(() => normalizeBusinessWorkflow({ title: 'Workflow', steps: [{ title: 'Step', dueOffsetDays: 366 }] }), { status: 400 });
});