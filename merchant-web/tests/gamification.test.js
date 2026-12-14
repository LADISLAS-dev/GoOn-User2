import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KPI_LABELS,
  displayPercent,
  levelLabel,
  normalizeBadges,
  normalizeClients,
  normalizeLevels,
  percentOf,
} from '../src/gamificationFormat.js'

test('displayPercent renders a dash for missing and invalid values', () => {
  assert.equal(displayPercent(null), '—')
  assert.equal(displayPercent(undefined), '—')
  assert.equal(displayPercent(''), '—')
  assert.equal(displayPercent('abc'), '—')
})

test('displayPercent formats French decimals', () => {
  assert.equal(displayPercent(42.4), '42,4 %')
  assert.equal(displayPercent(0), '0,0 %')
})

test('levelLabel handles objects, keys and unknown values', () => {
  assert.equal(levelLabel({ name: 'Gold' }), 'Gold')
  assert.equal(levelLabel('platinum'), 'Platinum')
  assert.equal(levelLabel('vip'), 'vip')
  assert.equal(levelLabel(null), '—')
})

test('normalizeLevels accepts an array, an object and preserves counts', () => {
  assert.deepEqual(normalizeLevels([{ key: 'gold', count: 4 }])[0].count, 4)
  assert.deepEqual(normalizeLevels({ platinum: '3' })[0].count, 3)
  assert.deepEqual(normalizeLevels(null), [])
})

test('normalizeBadges and normalizeClients tolerate missing fields', () => {
  assert.equal(normalizeBadges([{ key: 'first_purchase', count: 2 }])[0].count, 2)
  const clients = normalizeClients([{ name: 'Awa', level: { key: 'gold', name: 'Gold', color: '#d97706' }, badgesCount: 3 }])
  assert.equal(clients[0].levelName, 'Gold')
  assert.equal(clients[0].badges, 3)
  assert.deepEqual(normalizeClients({}), [])
})

test('percentOf guards a zero total and caps at 100', () => {
  assert.equal(percentOf(2, 0), 0)
  assert.equal(percentOf(2, 4), 50)
  assert.equal(percentOf(8, 4), 100)
})

test('the six KPI labels are present', () => {
  assert.equal(KPI_LABELS.length, 6)
  assert.ok(KPI_LABELS.includes('Missions terminées'))
})
