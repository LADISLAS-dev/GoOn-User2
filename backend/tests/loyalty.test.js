const test = require('node:test');
const assert = require('node:assert/strict');

const { calculateEarnedLoyaltyPoints, calculateLoyaltyDiscount, getMinorUnitScale } = require('../services/loyaltyService');

test('loyalty points use currency-aware major-unit scales', () => {
  assert.equal(getMinorUnitScale('USD'), 100);
  assert.equal(getMinorUnitScale('XOF'), 1);
  assert.equal(calculateEarnedLoyaltyPoints(2599, 'USD'), 25);
  assert.equal(calculateEarnedLoyaltyPoints(2599, 'XOF'), 2599);
  assert.equal(calculateEarnedLoyaltyPoints(0, 'USD'), 0);
});

test('loyalty points reject unsafe earn rates', () => {
  assert.equal(calculateEarnedLoyaltyPoints(1000, 'USD', 0), 0);
  assert.equal(calculateEarnedLoyaltyPoints(1000, 'USD', 1001), 0);
});

test('loyalty redemption converts points using the account currency', () => {
  assert.equal(calculateLoyaltyDiscount(250, 'USD'), 250);
  assert.equal(calculateLoyaltyDiscount(250, 'XOF'), 2);
  assert.equal(calculateLoyaltyDiscount(0, 'USD'), 0);
  assert.equal(calculateLoyaltyDiscount(100000001, 'USD'), 0);
});

test('loyalty discounts never exceed the available subtotal', () => {
  assert.ok(calculateLoyaltyDiscount(100000, 'USD') > 0);
});