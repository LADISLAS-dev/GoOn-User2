const test = require('node:test');
const assert = require('node:assert/strict');

const {
  canTransitionSalesOrder,
  getSalesOrderPaymentStatus,
  normalizeRetailCheckoutInput,
  normalizeSalesOrderInput,
  normalizeRestaurantCheckoutInput,
  calculateRestaurantOrderTotals,
  salesOrderLineKey,
} = require('../services/salesOrderService');

test('sales order payment status follows the outstanding balance', () => {
  assert.equal(getSalesOrderPaymentStatus(1000, 0), 'unpaid');
  assert.equal(getSalesOrderPaymentStatus(1000, 0, true), 'authorized');
  assert.equal(getSalesOrderPaymentStatus(1000, 400), 'partially_paid');
  assert.equal(getSalesOrderPaymentStatus(1000, 1000), 'paid');
  assert.equal(getSalesOrderPaymentStatus(0, 0), 'paid');
  assert.throws(() => getSalesOrderPaymentStatus(1000, 1001));
});

test('public restaurant checkout validates contact, table, tip and on-site payment', () => {
  const checkout = normalizeRestaurantCheckoutInput({
    currency: 'XOF',
    customer: { name: 'Samira', phone: '+221770000000' },
    tableNumber: 'A15',
    tipRateBps: 1000,
    paymentMethod: 'pay_at_venue',
    lines: [{ productId: 'p1', quantity: 2 }],
  });
  assert.equal(checkout.tableNumber, 'A15');
  assert.deepEqual(calculateRestaurantOrderTotals(5000, checkout.tipRateBps), { tipMinor: 500, totalMinor: 5500 });
  assert.throws(() => normalizeRestaurantCheckoutInput({ currency: 'XOF', lines: [{ productId: 'p1', quantity: 1 }] }));
  assert.throws(() => normalizeRestaurantCheckoutInput({ currency: 'XOF', customer: { name: 'Samira' }, tipRateBps: 100, lines: [{ productId: 'p1', quantity: 1 }] }));
  assert.throws(() => normalizeRestaurantCheckoutInput({ currency: 'XOF', customer: { name: 'Samira' }, paymentMethod: 'card', lines: [{ productId: 'p1', quantity: 1 }] }));
});

test('public restaurant checkout accepts Stripe and PayPal only in USD', () => {
  for (const paymentMethod of ['stripe', 'paypal']) {
    const checkout = normalizeRestaurantCheckoutInput({
      currency: 'USD',
      customer: { name: 'Samira' },
      paymentMethod,
      lines: [{ productId: 'p1', quantity: 1 }],
    });
    assert.equal(checkout.paymentMethod, paymentMethod);
  }
  assert.throws(() => normalizeRestaurantCheckoutInput({
    currency: 'XOF',
    customer: { name: 'Samira' },
    paymentMethod: 'stripe',
    lines: [{ productId: 'p1', quantity: 1 }],
  }));
});

test('Retail checkout requires an online payment and a valid delivery destination', () => {
  const base = {
    currency: 'USD',
    customer: { name: 'Samira' },
    paymentMethod: 'stripe',
    lines: [{ productId: 'p1', quantity: 1 }],
  };
  assert.equal(normalizeRetailCheckoutInput({ ...base, fulfillmentType: 'pickup' }).deliveryAddress, '');
  assert.deepEqual(
    normalizeRetailCheckoutInput({
      ...base,
      fulfillmentType: 'delivery',
      deliveryAddress: '10 Main Street',
      deliveryLatitude: 14.7,
      deliveryLongitude: -17.4,
    }).deliveryAddress,
    '10 Main Street',
  );
  assert.throws(() => normalizeRetailCheckoutInput({ ...base, fulfillmentType: 'delivery' }));
  assert.throws(() => normalizeRetailCheckoutInput({ ...base, fulfillmentType: 'delivery', deliveryAddress: '10 Main Street', deliveryLatitude: null, deliveryLongitude: null }));
  assert.throws(() => normalizeRetailCheckoutInput({ ...base, fulfillmentType: 'delivery', deliveryAddress: '10 Main Street', deliveryLatitude: 999, deliveryLongitude: 0 }));
  assert.throws(() => normalizeRetailCheckoutInput({ ...base, fulfillmentType: 'pickup', paymentMethod: 'pay_at_venue' }));
});

test('sales order lines preserve selected size and color options', () => {
  const order = normalizeRetailCheckoutInput({
    currency: 'USD',
    customer: { name: 'Samira' },
    paymentMethod: 'stripe',
    fulfillmentType: 'pickup',
    lines: [{ productId: 'p1', quantity: 1, size: 'M', color: 'Navy' }],
  });
  assert.deepEqual(order.lines[0], { productId: 'p1', quantity: 1, size: 'M', color: 'Navy', note: '' });
  assert.throws(() => normalizeRetailCheckoutInput({
    currency: 'USD', customer: { name: 'Samira' }, paymentMethod: 'stripe', fulfillmentType: 'pickup',
    lines: [{ productId: 'p1', quantity: 1, size: 'L'.repeat(33) }],
  }));
});

test('one product may appear with different variants but not duplicate the same variant', () => {
  const base = {
    currency: 'USD',
    customer: { name: 'Samira' },
    paymentMethod: 'stripe',
    fulfillmentType: 'pickup',
  };
  const order = normalizeRetailCheckoutInput({
    ...base,
    lines: [
      { productId: 'p1', quantity: 1, size: 'S', color: 'Navy' },
      { productId: 'p1', quantity: 2, size: 'M', color: 'Navy' },
    ],
  });
  assert.equal(order.lines.length, 2);
  assert.notEqual(salesOrderLineKey(order.lines[0]), salesOrderLineKey(order.lines[1]));
  assert.throws(() => normalizeRetailCheckoutInput({
    ...base,
    lines: [
      { productId: 'p1', quantity: 1, size: 'M', color: 'Navy' },
      { productId: 'p1', quantity: 1, size: 'm', color: 'navy' },
    ],
  }));
});

test('delivery zones require increasing distance limits and resolve the first matching band', () => {
  const { findDeliveryZone, normalizeDeliveryZones } = require('../services/deliveryService');
  const zones = normalizeDeliveryZones([
    { maxDistanceKm: 5, feeMinor: 500, currency: 'usd' },
    { maxDistanceKm: 10, feeMinor: 900, currency: 'USD' },
  ]);
  assert.equal(findDeliveryZone(zones, 4.9).feeMinor, 500);
  assert.equal(findDeliveryZone(zones, 7).feeMinor, 900);
  assert.equal(findDeliveryZone(zones, 12), null);
  assert.throws(() => normalizeDeliveryZones([
    { maxDistanceKm: 10, feeMinor: 500, currency: 'USD' },
    { maxDistanceKm: 5, feeMinor: 900, currency: 'USD' },
  ]));
});

test('sales order snapshots customer and accepts unique product quantities', () => {
  const order = normalizeSalesOrderInput({
    currency: 'xof',
    customer: { name: ' Awa ', email: ' AWA@example.com ' },
    lines: [{ productId: 'p1', quantity: 3 }, { productId: 'p2', quantity: 2 }],
  });
  assert.equal(order.currency, 'XOF');
  assert.equal(order.customer.name, 'Awa');
  assert.equal(order.customer.email, 'awa@example.com');
  assert.equal(order.lines.length, 2);
});

test('sales orders accept a saved customer id and ignore untrusted customer snapshots', () => {
  const customerId = '507f1f77bcf86cd799439011';
  const order = normalizeSalesOrderInput({
    customerId,
    currency: 'XOF',
    customer: { name: '', email: 'not-an-email' },
    lines: [{ productId: 'p1', quantity: 1 }],
  });

  assert.equal(order.customerId, customerId);
  assert.throws(() => normalizeSalesOrderInput({
    customerId: 'not-an-object-id', currency: 'XOF', lines: [{ productId: 'p1', quantity: 1 }],
  }));
});

test('checkout coupon codes are normalized and bounded', () => {
  const order = normalizeSalesOrderInput({
    currency: 'USD',
    couponCode: ' spring-10 ',
    lines: [{ productId: 'p1', quantity: 1 }],
  });
  assert.equal(order.couponCode, 'SPRING-10');
  assert.throws(() => normalizeSalesOrderInput({
    currency: 'USD', couponCode: 'bad code!', lines: [{ productId: 'p1', quantity: 1 }],
  }));
});

test('checkout loyalty points are bounded integers', () => {
  const order = normalizeSalesOrderInput({
    currency: 'USD', loyaltyPointsToRedeem: '250', lines: [{ productId: 'p1', quantity: 1 }],
  });
  assert.equal(order.loyaltyPointsToRedeem, 250);
  assert.throws(() => normalizeSalesOrderInput({
    currency: 'USD', loyaltyPointsToRedeem: 1.5, lines: [{ productId: 'p1', quantity: 1 }],
  }));
});

test('sales order rejects duplicate products, invalid email and fractional quantity', () => {
  assert.throws(() => normalizeSalesOrderInput({ currency: 'XOF', lines: [
    { productId: 'p1', quantity: 1 }, { productId: 'p1', quantity: 2 },
  ] }));
  assert.throws(() => normalizeSalesOrderInput({ currency: 'XOF', customer: { email: 'bad' }, lines: [{ productId: 'p1', quantity: 1 }] }));
  assert.throws(() => normalizeSalesOrderInput({ currency: 'XOF', lines: [{ productId: 'p1', quantity: 1.5 }] }));
});

test('sales orders follow draft, confirm, fulfill and cancel transition rules', () => {
  assert.equal(canTransitionSalesOrder('draft', 'confirm'), true);
  assert.equal(canTransitionSalesOrder('confirmed', 'fulfill'), true);
  assert.equal(canTransitionSalesOrder('confirmed', 'cancel'), true);
  assert.equal(canTransitionSalesOrder('fulfilled', 'cancel'), false);
  assert.equal(canTransitionSalesOrder('cancelled', 'confirm'), false);
});
test('takeaway orders require a name or phone and reject unknown fulfillment types', () => {
  const base = { currency: 'XOF', lines: [{ productId: 'p1', quantity: 1 }] };
  assert.throws(() => normalizeRestaurantCheckoutInput({ ...base, fulfillmentType: 'takeaway', tableNumber: '4' }));
  assert.equal(normalizeRestaurantCheckoutInput({ ...base, fulfillmentType: 'takeaway', customer: { name: 'Samira' } }).fulfillmentType, 'takeaway');
  assert.throws(() => normalizeRestaurantCheckoutInput({ ...base, fulfillmentType: 'delivery', customer: { name: 'Samira' } }));
});

test('ready is an intermediate order status before service', () => {
  assert.equal(canTransitionSalesOrder('confirmed', 'ready'), true);
  assert.equal(canTransitionSalesOrder('draft', 'ready'), false);
  assert.equal(canTransitionSalesOrder('ready', 'fulfill'), true);
  assert.equal(canTransitionSalesOrder('ready', 'cancel'), true);
  assert.equal(canTransitionSalesOrder('fulfilled', 'ready'), false);
});

test('public restaurant checkout notifies the merchant owner through the real route', async (context) => {
  const Company = require('../models/company');
  const Product = require('../models/Product');
  const SalesOrder = require('../models/SalesOrder');
  const User = require('../models/User');
  const audit = require('../services/auditLogService');
  const { businessEventEngine } = require('../services/businessEventEngine');
  const { notificationEngine } = require('../services/notificationEngine');

  const company = {
    _id: '507f1f77bcf86cd799439011',
    name: 'Madison des Crepes',
    ownerId: 'owner-1',
    categoryIds: ['2'],
    setupStatus: 'ready',
  };
  const product = {
    _id: '507f1f77bcf86cd799439012',
    name: 'Crepe bonbon',
    sku: 'CREPE1',
    priceMinor: 3500,
    currency: 'USD',
    discountPercent: 0,
    bulkMinQuantity: 0,
    bulkDiscountPercent: 0,
  };
  const createdOrder = {
    _id: '507f1f77bcf86cd799439013',
    companyId: company._id,
    orderNumber: 'SO-TEST',
    status: 'draft',
    channel: 'restaurant_app',
    totalMinor: 3500,
    currency: 'USD',
    toObject() {
      return {
        _id: this._id,
        companyId: this.companyId,
        orderNumber: this.orderNumber,
        status: this.status,
        totalMinor: this.totalMinor,
      };
    },
  };

  context.mock.method(Company, 'findById', () => ({ select: () => ({ lean: async () => company }) }));
  context.mock.method(Product, 'find', () => ({ select: async () => [product] }));
  context.mock.method(SalesOrder, 'create', async () => createdOrder);
  context.mock.method(audit, 'logAuditEvent', async () => true);
  context.mock.method(businessEventEngine, 'publish', async () => ({}));
  context.mock.method(User, 'findById', async (id) => ({ _id: id, language: 'en' }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);

  const router = require('../routes/salesOrderRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/public/company/:companyId/checkout' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };

  await handler({
    ip: '203.0.113.24',
    params: { companyId: company._id },
    body: {
      currency: 'USD',
      customer: { name: 'Joe', phone: '8327142016' },
      tableNumber: '12',
      fulfillmentType: 'dine_in',
      paymentMethod: 'pay_at_venue',
      tipRateBps: 0,
      lines: [{ productId: product._id, quantity: 1 }],
    },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.success, true);
  assert.equal(notify.mock.callCount(), 1);
  const request = notify.mock.calls[0].arguments[0];
  assert.equal(request.receiver._id, 'owner-1');
  assert.equal(request.notification.title, 'New order');
  assert.equal(request.notification.type, 'order');
  assert.equal(request.notification.idempotencyKey, `order:${createdOrder._id}:merchant:created`);
  assert.equal(request.data.orderId, createdOrder._id);
  assert.equal(request.data.targetType, 'ORDER');
  assert.match(request.notification.message, /SO-TEST/);
});

test('public restaurant checkout sends no merchant notification when the owner orders', async (context) => {
  const Company = require('../models/company');
  const Product = require('../models/Product');
  const SalesOrder = require('../models/SalesOrder');
  const User = require('../models/User');
  const audit = require('../services/auditLogService');
  const { businessEventEngine } = require('../services/businessEventEngine');
  const { notificationEngine } = require('../services/notificationEngine');

  const company = {
    _id: '507f1f77bcf86cd799439021',
    name: 'Madison des Crepes',
    ownerId: 'owner-1',
    categoryIds: ['2'],
    setupStatus: 'ready',
  };
  const product = {
    _id: '507f1f77bcf86cd799439022',
    name: 'Crepe jean',
    sku: 'CREPE2',
    priceMinor: 4500,
    currency: 'USD',
    discountPercent: 0,
    bulkMinQuantity: 0,
    bulkDiscountPercent: 0,
  };
  const createdOrder = {
    _id: '507f1f77bcf86cd799439023',
    companyId: company._id,
    orderNumber: 'SO-OWNER',
    status: 'draft',
    channel: 'restaurant_app',
    totalMinor: 4500,
    currency: 'USD',
    toObject() {
      return { _id: this._id, companyId: this.companyId, orderNumber: this.orderNumber, totalMinor: this.totalMinor };
    },
  };

  context.mock.method(Company, 'findById', () => ({ select: () => ({ lean: async () => company }) }));
  context.mock.method(Product, 'find', () => ({ select: async () => [product] }));
  context.mock.method(SalesOrder, 'create', async () => createdOrder);
  context.mock.method(audit, 'logAuditEvent', async () => true);
  context.mock.method(businessEventEngine, 'publish', async () => ({}));
  // The signed-in user is the business owner.
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: 'owner-1' }) }));
  const findOwner = context.mock.method(User, 'findById', async (id) => ({ _id: id, language: 'en' }));
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);

  const router = require('../routes/salesOrderRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/public/company/:companyId/checkout' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };

  await handler({
    ip: '203.0.113.25',
    user: { uid: 'owner-firebase' },
    params: { companyId: company._id },
    body: {
      currency: 'USD',
      customer: { name: 'Ramp', phone: '8327142016' },
      tableNumber: '3',
      fulfillmentType: 'dine_in',
      paymentMethod: 'pay_at_venue',
      tipRateBps: 0,
      lines: [{ productId: product._id, quantity: 1 }],
    },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.success, true);
  assert.equal(notify.mock.callCount(), 0);
  assert.equal(findOwner.mock.callCount(), 0);
});

test('order status notifications are localized and skip unknown statuses', () => {
  const { buildOrderStatusCopy } = require('../services/orderNotificationService');
  const context = { company: 'Chez Awa', orderNumber: 'SO-1', takeaway: true };
  assert.match(buildOrderStatusCopy('fr', 'ready', context).message, /pr\u00eate \u00e0 \u00eatre r\u00e9cup\u00e9r\u00e9e/);
  assert.match(buildOrderStatusCopy('en', 'ready', context).message, /ready for pickup/);
  assert.equal(buildOrderStatusCopy('en', 'draft', context), null);
  assert.equal(buildOrderStatusCopy('xx', 'cancelled', context).title, 'Order cancelled');
  assert.match(buildOrderStatusCopy('en', 'ready', { ...context, retail: true, delivery: true }).message, /out for delivery/);
  assert.match(buildOrderStatusCopy('fr', 'ready', { ...context, retail: true, delivery: false }).message, /prete a etre recuperee/);
});
