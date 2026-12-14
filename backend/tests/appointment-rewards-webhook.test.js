const test = require('node:test');
const assert = require('node:assert/strict');
const Stripe = require('stripe');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const Company = require('../models/company');
const payments = require('../services/onlinePaymentService');
const accounts = require('../services/paymentAccountService');

const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });

function loadWebhooks() {
  const path = require.resolve('../routes/providerWebhookRoutes');
  delete require.cache[path];
  return require(path);
}

test('signed Stripe appointment capture checks the connected account before reconciliation', async (context) => {
  const previousKey = process.env.STRIPE_SECRET_KEY;
  const previousSecret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  process.env.STRIPE_SECRET_KEY = 'sk_test_example';
  process.env.STRIPE_CONNECT_WEBHOOK_SECRET = 'whsec_example';
  context.after(() => {
    if (previousKey === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = previousKey;
    if (previousSecret === undefined) delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET; else process.env.STRIPE_CONNECT_WEBHOOK_SECRET = previousSecret;
  });
  context.mock.method(SalesOrder, 'findOne', async () => null);
  context.mock.method(Appointment, 'findOne', async () => ({ _id: 'appointment-1', companyId: 'company-1', stripeAccountId: 'acct_expected' }));
  context.mock.method(Company, 'findById', () => ({ select: async () => ({ paymentAccounts: {} }) }));
  const recorded = context.mock.method(payments, 'recordCapturedAppointment', async () => {});
  const { stripeWebhookHandler } = loadWebhooks();
  const send = async (account, validSignature = true) => {
    const body = JSON.stringify({ type: 'payment_intent.succeeded', account, data: { object: { id: 'pi-1', object: 'payment_intent', status: 'succeeded', amount_received: 1200, currency: 'usd' } } });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload: body, secret: validSignature ? 'whsec_example' : 'whsec_wrong' });
    const result = response();
    await stripeWebhookHandler({ body: Buffer.from(body), get: () => signature }, result);
    return result;
  };
  assert.equal((await send('acct_expected', false)).statusCode, 400);
  assert.equal((await send('acct_other')).statusCode, 400);
  assert.equal(recorded.mock.callCount(), 0);
  assert.deepEqual((await send('acct_expected')).body, { received: true });
  assert.deepEqual(recorded.mock.calls[0].arguments[0], { appointmentId: 'appointment-1', companyId: 'company-1', provider: 'stripe', transactionId: 'pi-1', amountMinor: 1200, currency: 'usd' });
});

test('verified PayPal appointment capture requires a related order and delegates amount validation', async (context) => {
  const previousId = process.env.PAYPAL_WEBHOOK_ID;
  process.env.PAYPAL_WEBHOOK_ID = 'webhook-example';
  context.after(() => { if (previousId === undefined) delete process.env.PAYPAL_WEBHOOK_ID; else process.env.PAYPAL_WEBHOOK_ID = previousId; });
  context.mock.method(accounts, 'paypalAccessToken', async () => 'test-token');
  context.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ verification_status: 'SUCCESS' }) }));
  context.mock.method(SalesOrder, 'findOne', async () => null);
  const findAppointment = context.mock.method(Appointment, 'findOne', async () => ({ _id: 'appointment-1', companyId: 'company-1' }));
  context.mock.method(Company, 'findById', () => ({ select: async () => ({ paymentAccounts: { paypal: { merchantId: 'merchant-1' } } }) }));
  const recorded = context.mock.method(payments, 'recordCapturedAppointment', async () => {});
  const { router } = loadWebhooks();
  const handler = router.stack.find((layer) => layer.route?.path === '/paypal').route.stack.at(-1).handle;
  const event = { event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: 'capture-1', status: 'COMPLETED', amount: { value: '12.00', currency_code: 'USD' } } };
  await handler({ body: event, get: () => '' }, response());
  assert.equal(findAppointment.mock.callCount(), 0);
  event.resource.supplementary_data = { related_ids: { order_id: 'order-1' } };
  const result = response();
  await handler({ body: event, get: () => '' }, result);
  assert.deepEqual(result.body, { received: true });
  assert.deepEqual(findAppointment.mock.calls[0].arguments[0], { paypalOrderId: 'order-1', paymentMethod: 'paypal' });
  assert.deepEqual(recorded.mock.calls[0].arguments[0], { appointmentId: 'appointment-1', companyId: 'company-1', provider: 'paypal', transactionId: 'capture-1', amountMinor: 1200, currency: 'USD' });
});