import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildWorkflowPayload,
  canRunWorkflow,
  conditionSummary,
  forecastSummary,
  goalProgress,
  isQueuedAction,
  newIdempotencyKey,
  parseConditionValue,
  validateWorkflowForm,
  workflowStatusTone,
} from '../src/enterpriseFormat.js'

test('goal progress clamps and uses API percent', () => {
  assert.equal(goalProgress({ progressPercent: 42 }), 42)
  assert.equal(goalProgress({ targetValue: 1000, currentValue: 250 }), 25)
  assert.equal(goalProgress({ targetValue: 0, currentValue: 10 }), 0)
  assert.equal(goalProgress({ progressPercent: 140 }), 100)
})

test('condition values parse numbers and remain text for segments', () => {
  assert.equal(parseConditionValue('days_since_purchase', '30'), 30)
  assert.equal(parseConditionValue('segment', 'gold'), 'gold')
  assert.equal(parseConditionValue('lifetime_points', 'abc'), 0)
  assert.equal(conditionSummary([{ field: 'segment', operator: 'eq', value: 'gold' }]), 'Segment égal à gold')
})

test('workflow payload trims and builds approval requirement', () => {
  const payload = buildWorkflowPayload({
    name: ' Relance ', status: 'active', triggerType: 'manual',
    conditions: [{ field: 'days_since_purchase', operator: 'gte', value: '30' }],
    actions: [{ type: 'create_task', title: ' Relancer ', message: '', delayMinutes: '15' }],
  })
  assert.equal(payload.name, 'Relance')
  assert.equal(payload.conditions[0].value, 30)
  assert.equal(payload.actions[0].delayMinutes, 15)
  assert.equal(payload.approvalRequired, true)
})

test('workflow validation and execution gate', () => {
  assert.equal(validateWorkflowForm({ name: 'A', actions: [] }), 'Le nom du workflow est requis.')
  assert.equal(validateWorkflowForm({ name: 'Relance', actions: [{ type: 'create_task', title: '' }] }), 'Chaque action doit avoir un titre.')
  assert.equal(validateWorkflowForm({ name: 'Relance', actions: [{ type: 'create_task', title: 'Appeler' }] }), '')
  assert.equal(canRunWorkflow({ _id: 'a', status: 'active', actions: [{ type: 'create_task' }] }), true)
  assert.equal(canRunWorkflow({ _id: 'a', status: 'draft', actions: [{ type: 'create_task' }] }), false)
  assert.equal(workflowStatusTone('failed'), 'danger')
})

test('external actions are queued and idempotency keys are unique enough', () => {
  assert.equal(isQueuedAction('send_campaign'), true)
  assert.equal(isQueuedAction('send_email'), true)
  assert.equal(isQueuedAction('create_task'), false)
  const left = newIdempotencyKey('wf', 100, 0.123)
  const right = newIdempotencyKey('wf', 101, 0.456)
  assert.notEqual(left, right)
  assert.match(left, /^wf-100-/)
})

test('forecast summary totals points', () => {
  const summary = forecastSummary({ confidence: 0.6, points: [{ value: 100, low: 80, high: 120 }, { value: 200, low: 150, high: 240 }] })
  assert.equal(summary.total, 300)
  assert.equal(summary.low, 230)
  assert.equal(summary.high, 360)
  assert.equal(summary.days, 2)
  assert.equal(summary.confidence, 0.6)
})
