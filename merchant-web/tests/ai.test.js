import test from 'node:test'
import assert from 'node:assert/strict'
import {
  campaignTypeLabel,
  confidencePercent,
  formatChange,
  groupForecasts,
  severityTone,
} from '../src/aiFormat.js'

test('confidencePercent accepts ratios and percentages', () => {
  assert.equal(confidencePercent(0.72), '72 %')
  assert.equal(confidencePercent(72), '72 %')
  assert.equal(confidencePercent(null), '—')
  assert.equal(confidencePercent(1.4), '1 %')
})

test('severityTone maps known severities and defaults to info', () => {
  assert.equal(severityTone('positive'), 'good')
  assert.equal(severityTone('warning'), 'warning')
  assert.equal(severityTone('critical'), 'danger')
  assert.equal(severityTone('unknown'), 'info')
})

test('formatChange keeps the sign and French decimal comma', () => {
  assert.equal(formatChange(12.34), '+12,3 %')
  assert.equal(formatChange(-4.2), '-4,2 %')
  assert.equal(formatChange(null), '—')
})

test('campaignTypeLabel covers the six campaign types', () => {
  assert.equal(campaignTypeLabel('inactive'), 'Clients inactifs')
  assert.equal(campaignTypeLabel('lunch'), 'Promotion déjeuner')
  assert.equal(campaignTypeLabel('weekend'), 'Promotion week-end')
  assert.equal(campaignTypeLabel('birthday'), 'Anniversaire')
  assert.equal(campaignTypeLabel('new'), 'Nouveaux clients')
  assert.equal(campaignTypeLabel('vip'), 'Clients VIP')
  assert.equal(campaignTypeLabel('other'), 'Campagne IA')
})

test('groupForecasts filters invalid rows and normalizes arrays', () => {
  const rows = groupForecasts([
    { metric: 'revenue', points: [{ day: '2026-12-12', value: 10 }] },
    { metric: 'churn_risk' },
    null,
  ])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].points.length, 1)
  assert.deepEqual(rows[1].points, [])
  assert.deepEqual(rows[1].factors, [])
})
