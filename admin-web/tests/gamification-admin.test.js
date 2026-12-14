import test from 'node:test'
import assert from 'node:assert/strict'
import { buildGamificationPayload, dateInput, emptyForm, formFromRow, parseBenefits, requireKey, validateDateRange } from '../src/gamificationForm.js'

test('parseBenefits splits, trims and drops empty benefits', () => {
  assert.deepEqual(parseBenefits('Badge Gold, Offres anticipées , ,Support VIP'), ['Badge Gold', 'Offres anticipées', 'Support VIP'])
  assert.deepEqual(parseBenefits(''), [])
})

test('level payload coerces numbers and parses benefits', () => {
  const payload = buildGamificationPayload('levels', { key: 'gold', name: 'Gold', icon: '🥇', color: '#d97706', rank: '4', threshold: '5000', benefits: 'Offres, Support', active: true })
  assert.equal(payload.rank, 4)
  assert.equal(payload.threshold, 5000)
  assert.deepEqual(payload.benefits, ['Offres', 'Support'])
  assert.equal(payload.active, true)
})

test('badge payload builds a nested condition', () => {
  const payload = buildGamificationPayload('badges', { key: 'visits_10', name: '10 visites', rarity: 'rare', conditionType: 'visits', conditionTarget: '10', pointsReward: '20' })
  assert.deepEqual(payload.condition, { type: 'visits', target: 10 })
  assert.equal(payload.pointsReward, 20)
  assert.equal(payload.active, true)
})

test('bonus payload builds a streak threshold and points', () => {
  const payload = buildGamificationPayload('bonuses', { key: 'streak_14', name: 'Série de 14 jours', icon: '🔥', threshold: '14', points: '75', sortOrder: '4' })
  assert.equal(payload.threshold, 14)
  assert.equal(payload.points, 75)
  assert.equal(payload.icon, '🔥')
  assert.equal(payload.active, true)
})

test('mission payload rejects an inverted date range', () => {
  assert.throws(() => buildGamificationPayload('missions', {
    key: 'mission_test', name: 'Mission test', period: 'daily', objectiveType: 'visits', objectiveTarget: 1,
    rewardPoints: 10, startsAt: '2026-12-20', expiresAt: '2026-12-10',
  }), /date de fin/)
})

test('key validation normalizes case and rejects spaces and short keys', () => {
  assert.equal(requireKey(' GOLD_2026 '), 'gold_2026')
  assert.equal(requireKey('Gold'), 'gold')
  assert.throws(() => requireKey('a'), /clé/)
  assert.throws(() => requireKey('bad key'), /clé/)
})

test('season payload requires both dates', () => {
  assert.throws(() => buildGamificationPayload('seasons', { key: 'season_test', name: 'Saison', startsAt: '2026-10-01' }), /obligatoires/)
  const payload = buildGamificationPayload('seasons', { key: 'season_test', name: 'Saison', startsAt: '2026-10-01', endsAt: '2026-12-31', rewardMultiplier: '1.5' })
  assert.equal(payload.rewardMultiplier, 1.5)
})

test('formFromRow round-trips nested fields and dates', () => {
  const form = formFromRow('badges', { key: 'first_review', name: 'Premier avis', condition: { type: 'reviews', target: 1 }, active: false })
  assert.equal(form.conditionType, 'reviews')
  assert.equal(form.conditionTarget, 1)
  assert.equal(form.active, false)
  assert.equal(dateInput('2026-12-11T10:00:00.000Z'), '2026-12-11')
  assert.deepEqual(emptyForm('levels').benefits, '')
})

test('validateDateRange accepts equal dates and rejects newer starts', () => {
  assert.doesNotThrow(() => validateDateRange('2026-12-11', '2026-12-11'))
  assert.throws(() => validateDateRange('2026-12-12', '2026-12-11'), /après/)
})
