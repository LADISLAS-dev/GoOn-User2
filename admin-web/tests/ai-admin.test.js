import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDuration, formatPercent, jobTone, moduleLabel, summarizeModules } from '../src/aiFormat.js'

test('formatPercent handles valid, decimal and missing values', () => {
  assert.equal(formatPercent(42.4), '42,4 %')
  assert.equal(formatPercent(0), '0,0 %')
  assert.equal(formatPercent(null), '—')
  assert.equal(formatPercent('abc'), '—')
})

test('formatDuration renders milliseconds and seconds', () => {
  assert.equal(formatDuration(420), '420 ms')
  assert.equal(formatDuration(1500), '1,5 s')
  assert.equal(formatDuration(-1), '—')
  assert.equal(formatDuration(undefined), '—')
})

test('moduleLabel prefers API labels and falls back to known labels', () => {
  assert.equal(moduleLabel('user_recommendations'), 'Recommandations utilisateur')
  assert.equal(moduleLabel('custom', [{ key: 'custom', label: 'Custom module' }]), 'Custom module')
  assert.equal(moduleLabel('unknown'), 'unknown')
})

test('jobTone marks completed and failed jobs', () => {
  assert.equal(jobTone('completed'), 'good')
  assert.equal(jobTone('failed'), 'attention')
  assert.equal(jobTone('running'), '')
})

test('summarizeModules counts enabled modules', () => {
  assert.deepEqual(summarizeModules([
    { key: 'a', enabled: true },
    { key: 'b', enabled: false },
    { key: 'c' },
  ]), { total: 3, enabled: 2, disabled: 1, enabledKeys: ['a', 'c'] })
  assert.deepEqual(summarizeModules(null), { total: 0, enabled: 0, disabled: 0, enabledKeys: [] })
})
