import test from 'node:test'
import assert from 'node:assert/strict'
import { applicationTone, deliveryTone, eventLabel, quotaPercent } from '../src/integrationFormat.js'

test('deliveryTone maps webhook delivery states', () => {
  assert.equal(deliveryTone('delivered'), 'good')
  assert.equal(deliveryTone('dead'), 'bad')
  assert.equal(deliveryTone('failed'), 'bad')
  assert.equal(deliveryTone('retry'), 'attention')
  assert.equal(deliveryTone('pending'), 'attention')
  assert.equal(deliveryTone('unknown'), '')
})

test('applicationTone maps application states', () => {
  assert.equal(applicationTone('active'), 'good')
  assert.equal(applicationTone('revoked'), 'bad')
  assert.equal(applicationTone('suspended'), 'bad')
  assert.equal(applicationTone('pending'), '')
})

test('quotaPercent stays between 0 and 100 and handles invalid limits', () => {
  assert.equal(quotaPercent(50, 100), 50)
  assert.equal(quotaPercent(200, 100), 100)
  assert.equal(quotaPercent(-5, 100), 0)
  assert.equal(quotaPercent(20, 0), 0)
  assert.equal(quotaPercent('bad', 100), 0)
})

test('eventLabel makes API event names readable', () => {
  assert.equal(eventLabel('order.paid'), 'Order · Paid')
  assert.equal(eventLabel('customer.created'), 'Customer · Created')
  assert.equal(eventLabel(''), '')
})
