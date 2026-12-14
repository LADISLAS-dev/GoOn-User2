import test from 'node:test'
import assert from 'node:assert/strict'
import {
  automationTypeLabel,
  canSendAutomation,
  channelLabel,
  exportFilename,
  formatChange,
  formatPercent,
  progressPercent,
  shareLink,
  sortedAutomations,
  statusLabel,
  statusTone,
} from '../src/growthFormat.js'

test('labels cover automations, channels and statuses', () => {
  assert.equal(automationTypeLabel('inactive'), 'Clients inactifs')
  assert.equal(automationTypeLabel('unknown'), 'Automatisation')
  assert.equal(channelLabel('email'), 'E-mail')
  assert.equal(channelLabel('sms'), 'SMS')
  assert.equal(statusLabel('scheduled'), 'Programmée')
  assert.equal(statusTone('failed'), 'danger')
})

test('percentage helpers keep French formatting and missing values', () => {
  assert.equal(formatPercent(42.4), '42,4 %')
  assert.equal(formatPercent(null), '—')
  assert.equal(formatChange(-4.2), '-4,2 %')
  assert.equal(formatChange(12.3), '+12,3 %')
})

test('progress accepts API percent and falls back to step counts', () => {
  assert.equal(progressPercent({ percent: 58 }), 58)
  assert.equal(progressPercent({ total: 12, completed: 5, skipped: 1 }), 50)
  assert.equal(progressPercent(null), 0)
})

test('send is allowed only after approval', () => {
  assert.equal(canSendAutomation({ status: 'approved', approvedAt: '2026-12-11T10:00:00Z' }), true)
  assert.equal(canSendAutomation({ status: 'scheduled', approvedAt: '2026-12-11T10:00:00Z' }), true)
  assert.equal(canSendAutomation({ status: 'draft', approvedAt: null }), false)
  assert.equal(canSendAutomation({ status: 'sent', approvedAt: '2026-12-11T10:00:00Z' }), false)
})

test('share links are safe and automation rows are newest first', () => {
  assert.equal(shareLink('abc123'), 'goon://invite/ABC123')
  assert.equal(shareLink(''), '')
  const rows = sortedAutomations([
    { name: 'old', createdAt: '2026-01-01T00:00:00Z' },
    { name: 'new', createdAt: '2026-02-01T00:00:00Z' },
  ])
  assert.equal(rows[0].name, 'new')
  assert.match(exportFilename('customers', 'csv'), /^goon-customers-\d{4}-\d{2}-\d{2}\.csv$/)
})
