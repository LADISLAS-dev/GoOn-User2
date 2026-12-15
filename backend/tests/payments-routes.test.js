const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  getPaypalReturnUrl,
  getStripeReturnUrl,
  getPaypalCancelUrl,
  getStripeCancelUrl,
} = require('../utils/paymentConfig');

function findRoute(router, method, routePath) {
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method]);
}

function routeHandler(router, method, routePath) {
  const layer = findRoute(router, method, routePath);
  assert.ok(layer, `route ${method.toUpperCase()} ${routePath} must exist`);
  return layer.route.stack.at(-1).handle;
}

test('new /api/payments routes are registered and legacy payment routes stay available', () => {
  const paymentRoutes = require('../routes/paymentRoutes');
  const onlinePaymentRoutes = require('../routes/onlinePaymentRoutes');
  const providerWebhookRoutes = require('../routes/providerWebhookRoutes');
  const paymentAccountRoutes = require('../routes/paymentAccountRoutes');

  for (const [method, routePath] of [
    ['post', '/paypal/create-order'],
    ['post', '/paypal/capture-order'],
    ['post', '/paypal/void-order'],
    ['post', '/paypal/refund'],
    ['post', '/paypal/webhook'],
    ['get', '/paypal/return'],
    ['get', '/paypal/cancel'],
    ['post', '/stripe/create-payment-intent'],
    ['post', '/stripe/confirm'],
    ['post', '/stripe/refund'],
    ['get', '/stripe/return'],
    ['get', '/stripe/cancel'],
    ['get', '/stripe/oauth/callback'],
  ]) {
    routeHandler(paymentRoutes, method, routePath);
  }

  for (const [method, routePath] of [
    ['get', '/stripe/return'],
    ['get', '/paypal/return'],
    ['get', '/cancel'],
  ]) {
    routeHandler(onlinePaymentRoutes, method, routePath);
  }
  routeHandler(providerWebhookRoutes.router, 'post', '/paypal');
  routeHandler(paymentAccountRoutes, 'get', '/stripe/oauth/callback');
  routeHandler(paymentAccountRoutes, 'get', '/company/:companyId');
  routeHandler(paymentAccountRoutes, 'post', '/company/:companyId/stripe/connect');
  routeHandler(paymentAccountRoutes, 'post', '/company/:companyId/paypal/connect');

  assert.equal(routeHandler(paymentRoutes, 'get', '/stripe/return'), routeHandler(onlinePaymentRoutes, 'get', '/stripe/return'));
  assert.equal(routeHandler(paymentRoutes, 'get', '/paypal/return'), routeHandler(onlinePaymentRoutes, 'get', '/paypal/return'));
  assert.equal(routeHandler(paymentRoutes, 'get', '/stripe/cancel'), routeHandler(onlinePaymentRoutes, 'get', '/cancel'));
  assert.equal(routeHandler(paymentRoutes, 'get', '/paypal/cancel'), routeHandler(onlinePaymentRoutes, 'get', '/cancel'));
  assert.equal(routeHandler(paymentRoutes, 'post', '/paypal/webhook'), routeHandler(providerWebhookRoutes.router, 'post', '/paypal'));
  assert.equal(
    routeHandler(paymentRoutes, 'get', '/stripe/oauth/callback'),
    paymentAccountRoutes.stripeOAuthCallbackHandler,
  );

  const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(serverSource, /app\.post\('\/api\/payments\/stripe\/webhook', express\.raw\(\{ type: 'application\/json' \}\), stripeWebhookHandler\);/);
  assert.match(serverSource, /app\.use\('\/api\/payments\/accounts', paymentAccountRoutes\);/);
  assert.match(serverSource, /app\.use\('\/api\/payments', paymentRoutes\);/);
  assert.match(serverSource, /app\.get\('\/health\/payments', paymentsHealthHandler\);/);
  assert.match(serverSource, /app\.use\('\/online-payments', onlinePaymentRoutes\);/);
  assert.match(serverSource, /app\.use\('\/payment-accounts', paymentAccountRoutes\);/);
});

test('payment return and cancel URLs derive from api.goonapp.com and respect env overrides', () => {
  const keys = [
    'ONLINE_PAYMENT_API_BASE_URL', 'PAYMENTS_API_BASE_URL', 'PAYPAL_RETURN_URL',
    'STRIPE_RETURN_URL', 'PAYPAL_CANCEL_URL', 'STRIPE_CANCEL_URL',
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  try {
    process.env.ONLINE_PAYMENT_API_BASE_URL = 'https://api.goonapp.com/';
    assert.equal(getPaypalReturnUrl(), 'https://api.goonapp.com/api/payments/paypal/return');
    assert.equal(
      getStripeReturnUrl(),
      'https://api.goonapp.com/api/payments/stripe/return?session_id={CHECKOUT_SESSION_ID}',
    );
    assert.equal(
      getPaypalCancelUrl({ _id: 'order-1', channel: 'restaurant_app' }),
      'https://api.goonapp.com/api/payments/paypal/cancel?orderId=order-1',
    );
    assert.equal(
      getStripeCancelUrl({ _id: 'appointment-1', type: 'appointment' }),
      'https://api.goonapp.com/api/payments/stripe/cancel?appointmentId=appointment-1',
    );

    process.env.PAYPAL_RETURN_URL = 'https://api.goonapp.com/custom/paypal-return';
    process.env.STRIPE_RETURN_URL = 'https://api.goonapp.com/custom/stripe-return?session_id={CHECKOUT_SESSION_ID}';
    process.env.PAYPAL_CANCEL_URL = 'https://api.goonapp.com/custom/paypal-cancel';
    assert.equal(getPaypalReturnUrl(), 'https://api.goonapp.com/custom/paypal-return');
    assert.equal(
      getStripeReturnUrl(),
      'https://api.goonapp.com/custom/stripe-return?session_id={CHECKOUT_SESSION_ID}',
    );
    assert.equal(
      getPaypalCancelUrl({ _id: 'order-1', channel: 'restaurant_app' }),
      'https://api.goonapp.com/custom/paypal-cancel?orderId=order-1',
    );

    delete process.env.ONLINE_PAYMENT_API_BASE_URL;
    process.env.PAYMENTS_API_BASE_URL = 'https://api.goonapp.com';
    assert.equal(getPaypalReturnUrl(), 'https://api.goonapp.com/custom/paypal-return');
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('payment target guards reject expired, cancelled and finalized payments', () => {
  const { assertPaymentTargetPayable, extractTargetRequest } = require('../controllers/paymentController');
  const now = Date.now();
  const fresh = {
    status: 'draft',
    paymentStatus: 'unpaid',
    createdAt: new Date(now - 60 * 1000),
  };
  assert.doesNotThrow(() => assertPaymentTargetPayable(fresh, 'order', { now }));

  assert.throws(
    () => assertPaymentTargetPayable({ ...fresh, createdAt: new Date(now - 25 * 60 * 60 * 1000) }, 'order', { now }),
    (error) => error.status === 409 && /expiré/.test(error.message),
  );
  assert.throws(
    () => assertPaymentTargetPayable({ ...fresh, status: 'cancelled' }, 'order', { now }),
    (error) => error.status === 409 && /annulé/.test(error.message),
  );
  assert.throws(
    () => assertPaymentTargetPayable({ ...fresh, paymentStatus: 'voided' }, 'order', { now }),
    (error) => error.status === 409,
  );
  assert.throws(
    () => assertPaymentTargetPayable({ ...fresh, paymentStatus: 'paid' }, 'order', { now }),
    (error) => error.status === 409,
  );
  assert.doesNotThrow(() => assertPaymentTargetPayable(
    { status: 'pending', paymentStatus: 'unpaid', createdAt: new Date(now) },
    'appointment',
    { now },
  ));
  assert.throws(
    () => assertPaymentTargetPayable(
      { status: 'cancelled', paymentStatus: 'unpaid', createdAt: new Date(now) },
      'appointment',
      { now },
    ),
    (error) => error.status === 409 && /annulé/.test(error.message),
  );

  assert.throws(() => extractTargetRequest({}), (error) => error.status === 400);
  assert.throws(() => extractTargetRequest({ orderId: 'bad' }), (error) => error.status === 400);
  assert.throws(
    () => extractTargetRequest({ orderId: '507f1f77bcf86cd799439011', appointmentId: '507f1f77bcf86cd799439011' }),
    (error) => error.status === 400,
  );
  assert.deepEqual(extractTargetRequest({ orderId: '507f1f77bcf86cd799439011' }), {
    orderId: '507f1f77bcf86cd799439011',
    appointmentId: null,
    targetType: 'order',
  });
});

test('GET /health/payments reports providers, MongoDB, webhook queue and never leaks secrets', async () => {
  const { paymentsHealthHandler } = require('../routes/paymentHealthRoutes');
  const keys = [
    'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_PARTNER_ID', 'PAYPAL_MODE',
    'PAYPAL_WEBHOOK_ID', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.PAYPAL_CLIENT_ID = 'paypal-client-placeholder';
  process.env.PAYPAL_CLIENT_SECRET = 'paypal-secret-placeholder';
  process.env.PAYPAL_PARTNER_ID = 'paypal-partner-placeholder';
  process.env.PAYPAL_MODE = 'sandbox';
  process.env.PAYPAL_WEBHOOK_ID = 'paypal-webhook-placeholder';
  process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder_secret';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_placeholder';
  try {
    const res = {
      statusCode: 0,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(value) { this.body = value; return this; },
    };
    await paymentsHealthHandler({}, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.paypal.configured, true);
    assert.equal(res.body.paypal.mode, 'sandbox');
    assert.equal(res.body.paypal.webhookConfigured, true);
    assert.equal(res.body.stripe.configured, true);
    assert.equal(res.body.stripe.mode, 'test');
    assert.equal(res.body.stripe.webhookConfigured, true);
    assert.equal(res.body.mongodb.connected, false);
    assert.ok(res.body.webhookQueue);
    assert.ok('lastWebhookReceived' in res.body);
    assert.ok('lastError' in res.body);
    const serialized = JSON.stringify(res.body);
    assert.equal(serialized.includes('sk_test_placeholder_secret'), false);
    assert.equal(serialized.includes('paypal-secret-placeholder'), false);
    assert.equal(serialized.includes('whsec_placeholder'), false);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
