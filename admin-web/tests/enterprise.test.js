import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatDay,
  formatMoneyMinor,
  formatPercent,
  formatSignedPercent,
  healthTone,
  metricValue,
  safeArray,
} from '../src/enterpriseFormat.js'

test('safeArray returns arrays only', () => {
  assert.deepEqual(safeArray([1, 2]), [1, 2])
  assert.deepEqual(safeArray(null), [])
  assert.deepEqual(safeArray({ length: 1 }), [])
})

test('money and percent formats are defensive', () => {
  assert.match(formatMoneyMinor(123456), /1[\s\u202f]234,56/)
  assert.equal(formatMoneyMinor(null), '—')
  assert.equal(formatPercent(12.34), '12,3 %')
  assert.equal(formatPercent(null), '—')
  assert.match(formatSignedPercent(4.2), /^\+4,2 %$/)
  assert.equal(formatSignedPercent(null), 'Pas de comparaison')
})

test('forecast days stay readable and never split the ISO date', () => {
  const label = formatDay('2026-12-13')
  assert.match(label, /13/)
  assert.match(label, /déc/)
  assert.equal(formatDay('not-a-date'), '—')
  assert.equal(formatDay(null), '—')
})

test('health tone and metric value', () => {
  assert.equal(healthTone(85), 'good')
  assert.equal(healthTone(55), 'attention')
  assert.equal(healthTone(12), 'warning')
  assert.equal(metricValue({ value: null, available: false }), '—')
  assert.equal(metricValue({ value: 12.5 }), 12.5)
})
