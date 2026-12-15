const test = require('node:test');
const assert = require('node:assert/strict');
const Stripe = require('stripe');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const Company = require('../models/company');
const payments = require('../services/onlinePaymentService');
const accounts = require('../services/paymentAccountService');
const { resetWebhookStore, getWebhookQueueStats } = require('../services/paymentWebhookService');

const response = () => ({
  status(code) { this.statusCode = code; return this; },
  json(value) { this.body = value; return this; },
});

function loadWebhooks() {
  const path = require.resolve('../routes/providerWebhookRoutes');
  delete require.cache[path];
  return require(path);
}

function restoreEnv(keys, previous) {
  for (const key of keys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
}

test('Stripe webhook verifies STRIPE_WEBHOOK_SECRET and ignores duplicate events', async (context) => {
  const keys = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_CONNECT_WEBHOOK_SECRET'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.STRIPE_SECRET_KEY = 'sk_test_example';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_new_secret';
  delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  resetWebhookStore();
  context.after(() => {
    restoreEnv(keys, previous);
    resetWebhookStore();
  });

  const order = {
    _id: 'order-1',
    companyId: 'company-1',
    currency: 'USD',
    totalMinor: 1200,
    paymentStatus: 'unpaid',
    status: 'draft',
    stripeAccountId: 'acct_expected',
    toObject() { return { ...order }; },
    async save() {},
  };
  const findOrder = context.mock.method(SalesOrder, 'findOne', async () => order);
  context.mock.method(Company, 'findById', () => ({
    select: async () => ({ paymentAccounts: { stripe: { accountId: 'acct_expected', mode: 'test' } } }),
  }));
  const recorded = context.mock.method(payments, 'recordCapturedPayment', async () => ({ order, payment: {} }));

  const { stripeWebhookHandler } = loadWebhooks();
  const body = JSON.stringify({
    id: 'evt_duplicate_stripe_1',
    type: 'payment_intent.succeeded',
    account: 'acct_expected',
    data: {
      object: {
        id: 'pi_1', object: 'payment_intent', status: 'succeeded',
        amount: 1200, amount_received: 1200, currency: 'usd',
      },
    },
  });
  const send = async (signature) => {
    const result = response();
    await stripeWebhookHandler({ body: Buffer.from(body), get: () => signature }, result);
    return result;
  };

  const invalid = await send(Stripe.webhooks.generateTestHeaderString({ payload: body, secret: 'whsec_wrong' }));
  assert.equal(invalid.statusCode, 400);
  assert.equal(findOrder.mock.callCount(), 0);

  const signature = Stripe.webhooks.generateTestHeaderString({ payload: body, secret: 'whsec_new_secret' });
  const first = await send(signature);
  assert.equal(first.statusCode || 200, 200);
  assert.deepEqual(first.body, { received: true });
  assert.equal(recorded.mock.callCount(), 1);

  const duplicate = await send(signature);
  assert.equal(duplicate.statusCode || 200, 200);
  assert.deepEqual(duplicate.body, { received: true });
  assert.equal(findOrder.mock.callCount(), 1);
  assert.equal(recorded.mock.callCount(), 1);

  const stats = await getWebhookQueueStats();
  assert.equal(stats.processed, 1);
  assert.equal(stats.lastEvent.eventId, 'evt_duplicate_stripe_1');
});

test('PayPal webhook verifies the signature, processes once and ignores duplicates', async (context) => {
  const previousId = process.env.PAYPAL_WEBHOOK_ID;
  process.env.PAYPAL_WEBHOOK_ID = 'paypal-webhook-1';
  resetWebhookStore();
  context.after(() => {
    if (previousId === undefined) delete process.env.PAYPAL_WEBHOOK_ID;
    else process.env.PAYPAL_WEBHOOK_ID = previousId;
    resetWebhookStore();
  });
  context.mock.method(accounts, 'paypalAccessToken', async () => 'token-placeholder');
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({ verification_status: 'SUCCESS' }),
  }));
  context.mock.method(SalesOrder, 'findOne', async () => null);
  context.mock.method(Appointment, 'findOne', async () => ({ _id: 'appointment-1', companyId: 'company-1' }));
  context.mock.method(Company, 'findById', () => ({
    select: async () => ({ paymentAccounts: { paypal: { merchantId: 'merchant-1' } } }),
  }));
  const recorded = context.mock.method(payments, 'recordCapturedAppointment', async () => {});

  const { router } = loadWebhooks();
  const handler = router.stack.find((layer) => layer.route?.path === '/paypal').route.stack.at(-1).handle;
  const event = {
    id: 'WH-DUPLICATE-1',
    event_type: 'PAYMENT.CAPTURE.COMPLETED',
    resource: {
      id: 'capture-1',
      status: 'COMPLETED',
      amount: { value: '12.00', currency_code: 'USD' },
      supplementary_data: { related_ids: { order_id: 'order-1' } },
    },
  };

  const first = response();
  await handler({ body: event, get: () => '' }, first);
  assert.equal(first.statusCode || 200, 200);
  assert.deepEqual(first.body, { received: true });
  assert.equal(recorded.mock.callCount(), 1);

  const duplicate = response();
  await handler({ body: event, get: () => '' }, duplicate);
  assert.deepEqual(duplicate.body, { received: true });
  assert.equal(recorded.mock.callCount(), 1);
  assert.equal(fetchMock.mock.callCount(), 2);
});

test('PayPal webhook rejects an invalid signature without processing', async (context) => {
  const previousId = process.env.PAYPAL_WEBHOOK_ID;
  process.env.PAYPAL_WEBHOOK_ID = 'paypal-webhook-2';
  resetWebhookStore();
  context.after(() => {
    if (previousId === undefined) delete process.env.PAYPAL_WEBHOOK_ID;
    else process.env.PAYPAL_WEBHOOK_ID = previousId;
    resetWebhookStore();
  });
  context.mock.method(accounts, 'paypalAccessToken', async () => 'token-placeholder');
  context.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({ verification_status: 'FAILURE' }),
  }));
  const findOrder = context.mock.method(SalesOrder, 'findOne', async () => null);
  const recorded = context.mock.method(payments, 'recordCapturedAppointment', async () => {});

  const { router } = loadWebhooks();
  const handler = router.stack.find((layer) => layer.route?.path === '/paypal').route.stack.at(-1).handle;
  const result = response();
  await handler({
    body: { id: 'WH-INVALID-1', event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: 'capture-2' } },
    get: () => '',
  }, result);
  assert.equal(result.statusCode, 400);
  assert.equal(result.body.error, 'Signature PayPal invalide.');
  assert.equal(findOrder.mock.callCount(), 0);
  assert.equal(recorded.mock.callCount(), 0);
});

test('failed webhook events can be retried and count retries', async (context) => {
  const previousId = process.env.PAYPAL_WEBHOOK_ID;
  process.env.PAYPAL_WEBHOOK_ID = 'paypal-webhook-3';
  resetWebhookStore();
  context.after(() => {
    if (previousId === undefined) delete process.env.PAYPAL_WEBHOOK_ID;
    else process.env.PAYPAL_WEBHOOK_ID = previousId;
    resetWebhookStore();
  });
  context.mock.method(accounts, 'paypalAccessToken', async () => 'token-placeholder');
  context.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({ verification_status: 'SUCCESS' }),
  }));
  context.mock.method(SalesOrder, 'findOne', async () => ({
    _id: 'order-retry',
    companyId: 'company-1',
    currency: 'USD',
    totalMinor: 1200,
    paymentStatus: 'unpaid',
    status: 'draft',
    paypalOrderId: 'pp-order-1',
    toObject() { return { ...this }; },
    async save() {},
  }));
  context.mock.method(Company, 'findById', () => ({
    select: async () => ({ paymentAccounts: { paypal: { merchantId: 'merchant-1' } } }),
  }));

  const { router } = loadWebhooks();
  const handler = router.stack.find((layer) => layer.route?.path === '/paypal').route.stack.at(-1).handle;
  const event = {
    id: 'WH-RETRY-1',
    event_type: 'PAYMENT.AUTHORIZATION.CREATED',
    resource: { id: 'auth-1', status: 'CREATED', amount: { value: '10.00', currency_code: 'USD' } },
  };
  const failed = response();
  await handler({ body: event, get: () => '' }, failed);
  assert.equal(failed.statusCode, 400);

  event.resource.amount.value = '12.00';
  const retried = response();
  await handler({ body: event, get: () => '' }, retried);
  assert.equal(retried.statusCode || 200, 200);
  assert.deepEqual(retried.body, { received: true });

  const stats = await getWebhookQueueStats();
  assert.equal(stats.failed, 0);
  assert.equal(stats.processed, 1);
});
