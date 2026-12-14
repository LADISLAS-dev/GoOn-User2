import test from 'node:test'
import assert from 'node:assert/strict'
import {
  aarrrRows,
  comparisonTone,
  feedbackTone,
  flagCounts,
  formatMoneyMinor,
  formatPercent,
} from '../src/growthFormat.js'

test('formatMoneyMinor formats cents and tolerates missing values', () => {
  assert.equal(formatMoneyMinor(12345, 'USD'), '123,45\u00a0$US')
  assert.equal(formatMoneyMinor(0, 'EUR'), '0,00\u00a0€')
  assert.equal(formatMoneyMinor(null), '—')
  assert.equal(formatMoneyMinor('bad'), '—')
})

test('formatPercent keeps French decimals and bounds missing values', () => {
  assert.equal(formatPercent(42.35), '42,4 %')
  assert.equal(formatPercent(0), '0,0 %')
  assert.equal(formatPercent(null), '—')
  assert.equal(formatPercent('n/a'), '—')
})

test('comparisonTone marks positive, negative and flat changes', () => {
  assert.equal(comparisonTone(12), 'positive')
  assert.equal(comparisonTone(-3.4), 'negative')
  assert.equal(comparisonTone(0), 'neutral')
  assert.equal(comparisonTone(null), 'neutral')
})

test('aarrrRows returns the five growth stages in order', () => {
  const rows = aarrrRows({
    acquisition: { value: 12, comparison: 10 },
    activation: { value: 40, unit: '%' },
    retention: { value: 30, unit: '%' },
    referral: { value: 5, unit: '%' },
    revenue: { value: 5000, unit: 'minor' },
  })
  assert.deepEqual(rows.map((row) => row.key), ['acquisition', 'activation', 'retention', 'referral', 'revenue'])
  assert.equal(rows[0].label, 'Acquisition')
  assert.equal(rows[1].unit, '%')
  assert.equal(rows[4].value, 5000)
})

test('flagCounts counts active and inactive flags', () => {
  assert.deepEqual(flagCounts([{ enabled: true }, { enabled: false }, {}]), { total: 3, enabled: 1, disabled: 2 })
  assert.deepEqual(flagCounts(null), { total: 0, enabled: 0, disabled: 0 })
})

test('feedbackTone maps workflow statuses', () => {
  assert.equal(feedbackTone('resolved'), 'good')
  assert.equal(feedbackTone('planned'), 'warning')
  assert.equal(feedbackTone('reviewing'), 'attention')
  assert.equal(feedbackTone('closed'), '')
})
