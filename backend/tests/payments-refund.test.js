const test = require('node:test');
const assert = require('node:assert/strict');
const PaymentRefund = require('../models/PaymentRefund');
const SalesOrderPayment = require('../models/SalesOrderPayment');
const {
  refundPayment,
  mapStripeReason,
  buildRefundIdempotencyKey,
} = require('../services/paymentRefundService');
const {
  recordPaymentTransaction,
  resetInMemoryPaymentTransactions,
} = require('../services/paymentTransactionService');

function mockRefundModel(context, { existing = null, createError = null } = {}) {
  const state = { created: null, saveCount: 0, findOneCalls: 0, createdPayload: null };
  context.mock.method(PaymentRefund, 'findOne', async () => {
    state.findOneCalls += 1;
    if (typeof existing === 'function') return existing(state.findOneCalls);
    return existing;
  });
  context.mock.method(PaymentRefund, 'create', async (input) => {
    if (createError) throw createError;
    state.createdPayload = input;
    state.created = {
      ...input,
      _id: 'refund-record-1',
      async save() {
        state.saveCount += 1;
      },
    };
    return state.created;
  });
  return state;
}

function mockPayment(context, payment) {
  context.mock.method(SalesOrderPayment, 'findOne', async () => payment);
}

function buildOrder(overrides = {}) {
  const state = { saves: 0 };
  const order = {
    _id: 'order-1',
    companyId: 'company-1',
    paymentMethod: 'stripe',
    paymentStatus: 'paid',
    status: 'confirmed',
    totalMinor: 5000,
    refundedMinor: 0,
    currency: 'USD',
    stripePaymentIntentId: 'pi_test_1',
    stripeAccountId: 'acct_test_1',
    createdBy: 'customer-1',
    async save() {
      state.saves += 1;
    },
    ...overrides,
  };
  return { order, state };
}

test('Stripe partial refund calls Stripe Connect refund API and updates order, payment, history and audit', async (context) => {
  const { order, state: orderState } = buildOrder();
  const paymentState = { saves: 0 };
  const payment = {
    _id: 'payment-1',
    amountMinor: 5000,
    refundedMinor: 0,
    status: 'captured',
    providerTransactionId: 'pi_test_1',
    async save() {
      paymentState.saves += 1;
    },
  };
  const company = { _id: 'company-1', name: 'Chez Test', paymentAccounts: { stripe: {} } };
  const refundModel = mockRefundModel(context);
  mockPayment(context, payment);

  const stripeCalls = [];
  const stripe = {
    refunds: {
      async create(params, options) {
        stripeCalls.push({ params, options });
        return { id: 're_test_1', status: 'succeeded' };
      },
    },
  };
  let auditEvent = null;

  const result = await refundPayment({
    provider: 'stripe',
    target: order,
    targetType: 'order',
    company,
    amountMinor: 2000,
    reason: 'requested_by_customer',
    idempotencyKey: 'refund-key-stripe-1',
    actorId: 'merchant-user-1',
    deps: {
      stripe,
      logAudit: async (_req, event) => {
        auditEvent = event;
        return true;
      },
    },
  });

  assert.equal(result.duplicate, false);
  assert.equal(stripeCalls.length, 1);
  assert.equal(stripeCalls[0].params.payment_intent, 'pi_test_1');
  assert.equal(stripeCalls[0].params.amount, 2000);
  assert.equal(stripeCalls[0].params.reason, 'requested_by_customer');
  assert.equal(stripeCalls[0].params.refund_application_fee, true);
  assert.equal(stripeCalls[0].options.stripeAccount, 'acct_test_1');
  assert.equal(stripeCalls[0].options.idempotencyKey, 'goon_refund_refund-key-stripe-1');

  assert.equal(refundModel.created.status, 'succeeded');
  assert.equal(refundModel.created.refundId, 're_test_1');
  assert.equal(refundModel.created.transactionId, 'pi_test_1');
  assert.equal(refundModel.created.companyId, 'company-1');
  assert.equal(refundModel.created.merchantName, 'Chez Test');
  assert.equal(refundModel.created.actorId, 'merchant-user-1');
  assert.equal(refundModel.created.customerId, 'customer-1');
  assert.equal(refundModel.created.amountMinor, 2000);

  assert.equal(order.refundedMinor, 2000);
  assert.equal(order.paymentStatus, 'partially_refunded');
  assert.equal(orderState.saves, 1);
  assert.equal(payment.refundedMinor, 2000);
  assert.equal(payment.status, 'partially_refunded');
  assert.equal(paymentState.saves, 1);

  assert.equal(auditEvent.action, 'payment.refund');
  assert.equal(auditEvent.companyId, 'company-1');
  assert.equal(auditEvent.actorId, 'merchant-user-1');
  assert.equal(auditEvent.reason, 'requested_by_customer');
});

test('PayPal full refund calls PayPal capture refund API and marks the payment refunded', async (context) => {
  const { order, state: orderState } = buildOrder({
    _id: 'order-2',
    companyId: 'company-2',
    paymentMethod: 'paypal',
    stripePaymentIntentId: '',
    stripeAccountId: '',
    totalMinor: 2500,
    createdBy: 'customer-2',
  });
  const payment = {
    _id: 'payment-2',
    amountMinor: 2500,
    refundedMinor: 0,
    status: 'captured',
    providerTransactionId: 'CAP-9',
    async save() {},
  };
  const company = {
    _id: 'company-2',
    name: 'Boutique Test',
    paymentAccounts: { paypal: { merchantId: 'merchant-9' } },
  };
  const refundModel = mockRefundModel(context);
  mockPayment(context, payment);

  const requests = [];
  const requestPaypal = async (path, options) => {
    requests.push({ path, options });
    return { id: 'REFUND-1', status: 'COMPLETED' };
  };

  const result = await refundPayment({
    provider: 'paypal',
    target: order,
    targetType: 'order',
    company,
    reason: 'client request',
    idempotencyKey: 'refund-key-paypal-1',
    actorId: 'merchant-user-2',
    deps: { requestPaypal, logAudit: async () => true },
  });

  assert.equal(result.duplicate, false);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, '/v2/payments/captures/CAP-9/refund');
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.merchantId, 'merchant-9');
  assert.deepEqual(requests[0].options.body.amount, { currency_code: 'USD', value: '25.00' });
  assert.equal(requests[0].options.body.note_to_payer, 'client request');
  assert.match(requests[0].options.requestId, /^goon_rf_[a-f0-9]{24}$/);

  assert.equal(refundModel.created.status, 'succeeded');
  assert.equal(refundModel.created.refundId, 'REFUND-1');
  assert.equal(refundModel.created.transactionId, 'CAP-9');
  assert.equal(order.refundedMinor, 2500);
  assert.equal(order.paymentStatus, 'refunded');
  assert.equal(payment.refundedMinor, 2500);
  assert.equal(payment.status, 'refunded');
  assert.equal(orderState.saves, 1);
});

test('refund is idempotent: same key returns the existing history without calling the provider', async (context) => {
  const { order } = buildOrder({ refundedMinor: 5000, paymentStatus: 'refunded' });
  const existing = {
    _id: 'existing-refund',
    provider: 'stripe',
    idempotencyKey: 'same-key',
    status: 'succeeded',
    amountMinor: 5000,
    currency: 'USD',
  };
  mockRefundModel(context, { existing });
  const stripeCalls = [];
  const stripe = {
    refunds: {
      async create(params, options) {
        stripeCalls.push({ params, options });
        return { id: 'should-not-happen', status: 'succeeded' };
      },
    },
  };
  const result = await refundPayment({
    provider: 'stripe',
    target: order,
    targetType: 'order',
    company: { _id: 'company-1', paymentAccounts: { stripe: {} } },
    idempotencyKey: 'same-key',
    deps: { stripe, logAudit: async () => true },
  });
  assert.equal(result.duplicate, true);
  assert.equal(result.refund, existing);
  assert.equal(stripeCalls.length, 0);
});

test('duplicate refund creation race returns the winner record', async (context) => {
  const { order } = buildOrder();
  mockPayment(context, null);
  const existing = {
    _id: 'winner-refund',
    provider: 'stripe',
    idempotencyKey: 'race-key',
    status: 'succeeded',
    amountMinor: 5000,
    currency: 'USD',
  };
  mockRefundModel(context, {
    createError: Object.assign(new Error('duplicate key'), { code: 11000 }),
  });
  let findOneCall = 0;
  context.mock.method(PaymentRefund, 'findOne', async () => {
    findOneCall += 1;
    return findOneCall === 1 ? null : existing;
  });
  const stripeCalls = [];
  const result = await refundPayment({
    provider: 'stripe',
    target: order,
    targetType: 'order',
    company: { _id: 'company-1', paymentAccounts: { stripe: {} } },
    idempotencyKey: 'race-key',
    deps: {
      stripe: { refunds: { async create() { stripeCalls.push(1); return {}; } } },
      logAudit: async () => true,
    },
  });
  assert.equal(result.duplicate, true);
  assert.equal(result.refund, existing);
  assert.equal(stripeCalls.length, 0);
});

test('refund rejects authorized, voided, cancelled and already refunded payments', async (context) => {
  const company = { _id: 'company-1', paymentAccounts: { stripe: {}, paypal: { merchantId: 'm' } } };
  let stripeCalls = 0;
  const deps = {
    stripe: { refunds: { async create() { stripeCalls += 1; return { id: 're', status: 'succeeded' }; } } },
    requestPaypal: async () => { stripeCalls += 1; return { id: 're', status: 'COMPLETED' }; },
    logAudit: async () => true,
  };
  context.mock.method(PaymentRefund, 'findOne', async () => null);

  const authorized = buildOrder({ paymentStatus: 'authorized' }).order;
  await assert.rejects(
    refundPayment({ provider: 'stripe', target: authorized, targetType: 'order', company, deps }),
    (error) => error.status === 409 && /autorisé/.test(error.message),
  );

  const voided = buildOrder({ paymentStatus: 'voided' }).order;
  await assert.rejects(
    refundPayment({ provider: 'stripe', target: voided, targetType: 'order', company, deps }),
    (error) => error.status === 409 && /annulé/.test(error.message),
  );

  const cancelled = buildOrder({ status: 'cancelled', paymentStatus: 'unpaid' }).order;
  await assert.rejects(
    refundPayment({ provider: 'stripe', target: cancelled, targetType: 'order', company, deps }),
    (error) => error.status === 409 && /annulée/.test(error.message),
  );

  const fullyRefunded = buildOrder({ refundedMinor: 5000, paymentStatus: 'refunded' }).order;
  await assert.rejects(
    refundPayment({ provider: 'stripe', target: fullyRefunded, targetType: 'order', company, idempotencyKey: 'other-key', deps }),
    (error) => error.status === 409 && /déjà entièrement remboursé/.test(error.message),
  );

  assert.equal(stripeCalls, 0);
});

test('refund helpers normalize keys and Stripe reasons', () => {
  assert.equal(mapStripeReason('fraudulent'), 'fraudulent');
  assert.equal(mapStripeReason('client asked'), undefined);
  assert.equal(
    buildRefundIdempotencyKey({ provider: 'paypal', orderId: 'o1', appointmentId: null, amountMinor: 1200, explicitKey: '' }),
    'refund:paypal:order:o1:amount:1200',
  );
  assert.equal(
    buildRefundIdempotencyKey({ provider: 'stripe', orderId: null, appointmentId: 'a1', amountMinor: null, explicitKey: '' }),
    'refund:stripe:appointment:a1:full',
  );
});

test('duplicate payment transactions are never created twice for the same idempotency key', async () => {
  resetInMemoryPaymentTransactions();
  const input = {
    idempotencyKey: 'tx-key-1',
    provider: 'stripe',
    externalId: 'pi_1',
    amount: 1500,
    currency: 'usd',
    orderId: 'order-1',
    merchantId: 'company-1',
    customerId: 'customer-1',
    status: 'pending',
  };
  const first = await recordPaymentTransaction(input);
  const second = await recordPaymentTransaction({ ...input });
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(second.transaction._id, first.transaction._id);
  assert.equal(first.transaction.amount, 1500);
  assert.equal(first.transaction.currency, 'USD');

  await assert.rejects(
    recordPaymentTransaction({ ...input, amount: 9900 }),
    (error) => error.status === 409,
  );
  resetInMemoryPaymentTransactions();
});
