const test = require('node:test');
const assert = require('node:assert/strict');

const { calculateCouponDiscount, normalizePromotionCoupon } = require('../services/promotionCouponService');

test('promotion coupons normalize a safe code, percent, limits, and dates', () => {
  const coupon = normalizePromotionCoupon({
    code: ' spring-10 ',
    title: 'Spring offer',
    currency: 'usd',
    discountPercent: 10,
    minSubtotalMinor: 2500,
    maxDiscountMinor: 5000,
    maxRedemptions: 100,
    startsAt: '2026-03-01T00:00:00Z',
    expiresAt: '2026-04-01T00:00:00Z',
  });

  assert.equal(coupon.code, 'SPRING-10');
  assert.equal(coupon.currency, 'USD');
  assert.equal(coupon.discountPercent, 10);
  assert.equal(coupon.maxRedemptions, 100);
});

test('coupon discount rounds in minor units, honors caps, and rejects invalid periods', () => {
  const coupon = normalizePromotionCoupon({
    code: 'SAVE10', title: 'Save ten', currency: 'USD', discountPercent: 10, minSubtotalMinor: 1000, maxDiscountMinor: 300,
    expiresAt: '2026-04-01T00:00:00Z', maxRedemptions: 2,
  });
  assert.equal(calculateCouponDiscount(coupon, 2501, new Date('2026-03-01T00:00:00Z')), 250);
  assert.equal(calculateCouponDiscount(coupon, 5000, new Date('2026-03-01T00:00:00Z')), 300);
  assert.throws(() => calculateCouponDiscount(coupon, 2000, new Date('2026-03-01T00:00:00Z'), 'EUR'), { status: 400 });
  assert.throws(() => calculateCouponDiscount(coupon, 500, new Date('2026-03-01T00:00:00Z')), { status: 400 });
  assert.throws(() => calculateCouponDiscount(coupon, 2000, new Date('2026-05-01T00:00:00Z')), { status: 400 });
});

test('coupon limits include active checkout reservations', () => {
  const coupon = normalizePromotionCoupon({
    code: 'LIMITED', title: 'Limited', currency: 'USD', discountPercent: 10, maxRedemptions: 1,
  });
  assert.throws(() => calculateCouponDiscount({ ...coupon, reservedCount: 1 }, 1000), { status: 409 });
  assert.throws(() => calculateCouponDiscount({ ...coupon, redemptionCount: 1 }, 1000), { status: 409 });
});

test('coupon normalization rejects excessive discounts and invalid code limits', () => {
  assert.throws(() => normalizePromotionCoupon({ code: 'X', title: 'Invalid', currency: 'USD', discountPercent: 95 }), { status: 400 });
  assert.throws(() => normalizePromotionCoupon({ code: 'GOOD', title: 'Invalid dates', currency: 'USD', discountPercent: 10, startsAt: '2026-03-01', expiresAt: '2026-02-01' }), { status: 400 });
});

test('promotion coupons allow a start and expiry on the same day', () => {
  const coupon = normalizePromotionCoupon({
    code: 'TODAY10', title: 'Today', currency: 'USD', discountPercent: 10,
    startsAt: '2026-11-22', expiresAt: '2026-11-22',
  });
  assert.equal(coupon.startsAt.toISOString(), '2026-11-22T00:00:00.000Z');
  assert.equal(coupon.expiresAt.toISOString(), '2026-11-22T23:59:59.999Z');
});