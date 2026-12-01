const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const PromotionCoupon = require('../models/PromotionCoupon');
const Company = require('../models/company');
const User = require('../models/User');
const Notification = require('../models/Notification');

function query(value) {
  return {
    select() { return this; },
    lean: async () => value,
  };
}

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

function promotionHandler() {
  const routePath = require.resolve('../routes/promotionRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/notification-detail/:couponId' && layer.route.methods.get).route;
  return route.stack[route.stack.length - 1].handle;
}

function publicPromotionHandler() {
  const routePath = require.resolve('../routes/promotionRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/public-detail/:couponId' && layer.route.methods.get).route;
  return route.stack[route.stack.length - 1].handle;
}

test('promotion detail is available to notification recipients and omits internal redemption counts', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const couponId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(Notification, 'exists', async (filter) => {
    assert.equal(String(filter.receiverId), String(userId));
    assert.equal(filter.targetType, 'PROMOTION');
    assert.equal(filter.targetId, String(couponId));
    return { _id: new mongoose.Types.ObjectId() };
  });
  context.mock.method(PromotionCoupon, 'findById', () => query({
    _id: couponId,
    companyId,
    code: 'SPRING10',
    title: 'Spring offer',
    currency: 'USD',
    discountPercent: 10,
    minSubtotalMinor: 2500,
    maxDiscountMinor: 5000,
    startsAt: null,
    expiresAt: null,
    maxRedemptions: 100,
    redemptionCount: 7,
    reservedCount: 2,
    status: 'active',
  }));
  context.mock.method(Company, 'findById', () => query({
    _id: companyId,
    name: 'Cafe Awa',
    logo: 'https://cdn.example.test/logo.jpg',
    categoryId: '15',
    setupStatus: 'ready',
    enabledModules: [{ key: 'promotions', enabled: true }],
  }));
  const handler = promotionHandler();
  const res = response();

  await handler({ user: { uid: 'customer-firebase' }, params: { couponId: String(couponId) } }, res);

  assert.equal(res.body.data.promotion.code, 'SPRING10');
  assert.equal(res.body.data.promotion.canRedeem, true);
  assert.equal(res.body.data.business.name, 'Cafe Awa');
  assert.equal(Object.hasOwn(res.body.data.promotion, 'redemptionCount'), false);
  assert.equal(Object.hasOwn(res.body.data.promotion, 'reservedCount'), false);
});

test('public discovery promotion detail does not require a notification or expose redemption counts', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const couponId = new mongoose.Types.ObjectId();
  const notificationLookup = context.mock.method(Notification, 'exists', async () => null);
  context.mock.method(PromotionCoupon, 'findOne', (filter) => {
    assert.equal(String(filter._id), String(couponId));
    assert.equal(filter.status, 'active');
    return query({
      _id: couponId,
      companyId,
      code: 'DISCOVER10',
      title: 'Discovery offer',
      currency: 'USD',
      discountPercent: 10,
      minSubtotalMinor: 2500,
      maxDiscountMinor: 5000,
      startsAt: null,
      expiresAt: null,
      maxRedemptions: 100,
      redemptionCount: 7,
      reservedCount: 2,
    });
  });
  context.mock.method(Company, 'findById', () => query({
    _id: companyId,
    name: 'Cafe Awa',
    logo: '',
    setupStatus: 'ready',
    enabledModules: [{ key: 'promotions', enabled: true }],
  }));
  const handler = publicPromotionHandler();
  const res = response();

  await handler({ user: { uid: 'customer-firebase' }, params: { couponId: String(couponId) } }, res);

  assert.equal(res.body.data.promotion.code, 'DISCOVER10');
  assert.equal(res.body.data.promotion.canRedeem, true);
  assert.equal(res.body.data.business.name, 'Cafe Awa');
  assert.equal(Object.hasOwn(res.body.data.promotion, 'redemptionCount'), false);
  assert.equal(notificationLookup.mock.callCount(), 0);
});

test('promotion detail is hidden from users who did not receive that promotion notification', async (context) => {
  const couponId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(Notification, 'exists', async () => null);
  context.mock.method(PromotionCoupon, 'findById', async () => { throw new Error('Coupon lookup must not run'); });
  const handler = promotionHandler();
  const res = response();

  await handler({ user: { uid: 'other-user' }, params: { couponId: String(couponId) } }, res);

  assert.equal(res.statusCode, 404);
  assert.match(res.body.error, /Promotion introuvable/);
});