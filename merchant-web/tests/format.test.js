import test from 'node:test'
import assert from 'node:assert/strict'
import { API_BASE, merchantPath, queryString } from '../src/api.js'
import { compactNumber, humanize, initials, money, number, percent, shortDate, trendTone } from '../src/format.js'

test('money formats minor units in the requested currency', () => {
  const formatted = money(123456, 'USD')
  assert.match(formatted, /1\s234,56/)
  assert.equal(money(null, 'USD'), '—')
})

test('percent keeps one decimal by default and uses a comma', () => {
  assert.equal(percent(12.34), '12,3 %')
  assert.equal(percent(0), '0,0 %')
  assert.equal(percent(Number.NaN), '—')
})

test('number and compactNumber format safely', () => {
  assert.match(number(12345), /12\s345/)
  assert.equal(number('abc'), '—')
  assert.match(compactNumber(12500), /12,5\sk/)
})

test('shortDate and trendTone handle invalid values', () => {
  assert.equal(shortDate('not-a-date'), '—')
  assert.equal(shortDate(null), '—')
  assert.equal(trendTone(2), 'positive')
  assert.equal(trendTone(-2), 'negative')
  assert.equal(trendTone(0), 'neutral')
})

test('initials and humanize prepare labels', () => {
  assert.equal(initials('Amina Diallo'), 'AD')
  assert.equal(initials(''), '?')
  assert.equal(humanize('paid_order'), 'Paid order')
})

test('queryString omits empty values', () => {
  assert.equal(queryString({ page: 1, q: '', status: null, favorite: undefined, limit: 25 }), '?page=1&limit=25')
  assert.equal(queryString({}), '')
})

test('merchantPath encodes the company id', () => {
  assert.equal(merchantPath('abc/12', '/dashboard'), '/merchant/companies/abc%2F12/dashboard')
  assert.match(API_BASE, /^https?:\/\//)
})
