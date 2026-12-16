const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  createPaypalOnboarding,
  createStripeOnboarding,
  createStripeOAuthAuthorizationUrl,
  createStripeOAuthStart,
  completeStripeOAuth,
  disconnectStripeOAuthAccount,
  getStripeConnectClientId,
  getStripeConnectCountry,
  getStripeConnectCurrency,
  getStripeMode,
  getPaymentAccountStatus,
} = require('../services/paymentAccountService');
const {
  assertOnlinePaymentReady,
  calculateStripeApplicationFee,
  getStripeAccountIdForOrder,
  getPublicPaymentOptions,
} = require('../services/onlinePaymentService');
const User = require('../models/User');
const Company = require('../models/company');

test('payment account status reports unconnected providers without external calls', async () => {
  const company = { paymentAccounts: { stripe: {}, paypal: {} } };

  assert.deepEqual(await getPaymentAccountStatus(company), {
    stripe: {
      connected: false,
      accountType: 'v2_full',
      detailsSubmitted: false,
      chargesEnabled: false,
      payoutsEnabled: false,
      payoutDestination: null,
      capabilities: { cardPayments: 'inactive', payouts: 'inactive' },
      requirementsDue: [],
    },
    paypal: { connected: false, pending: false },
  });
});

test('Stripe onboarding fails closed when the platform secret is missing', async () => {
  const originalSecret = process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_SECRET_KEY;
  try {
    await assert.rejects(
      createStripeOnboarding({ _id: 'company-test', paymentAccounts: { stripe: {} } }),
      (error) => error.status === 503 && /pas configuré/.test(error.message)
    );
  } finally {
    if (originalSecret === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = originalSecret;
  }
});

test('Stripe mode follows the configured secret key without exposing it', () => {
  const originalSecret = process.env.STRIPE_SECRET_KEY;
  try {
    process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';
    assert.equal(getStripeMode(), 'test');
    process.env.STRIPE_SECRET_KEY = 'sk_live_placeholder';
    assert.equal(getStripeMode(), 'live');
    delete process.env.STRIPE_SECRET_KEY;
    assert.equal(getStripeMode(), null);
  } finally {
    if (originalSecret === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = originalSecret;
  }
});

test('Stripe OAuth uses separate client IDs for test and live modes', () => {
  const previous = {
    test: process.env.STRIPE_CONNECT_CLIENT_ID_TEST,
    live: process.env.STRIPE_CONNECT_CLIENT_ID_LIVE,
    generic: process.env.STRIPE_CONNECT_CLIENT_ID,
  };
  process.env.STRIPE_CONNECT_CLIENT_ID_TEST = 'ca_test_platform';
  process.env.STRIPE_CONNECT_CLIENT_ID_LIVE = 'ca_live_platform';
  delete process.env.STRIPE_CONNECT_CLIENT_ID;
  try {
    assert.equal(getStripeConnectClientId('test'), 'ca_test_platform');
    assert.equal(getStripeConnectClientId('live'), 'ca_live_platform');
    assert.equal(getStripeConnectClientId('unknown'), '');
  } finally {
    if (previous.test === undefined) delete process.env.STRIPE_CONNECT_CLIENT_ID_TEST;
    else process.env.STRIPE_CONNECT_CLIENT_ID_TEST = previous.test;
    if (previous.live === undefined) delete process.env.STRIPE_CONNECT_CLIENT_ID_LIVE;
    else process.env.STRIPE_CONNECT_CLIENT_ID_LIVE = previous.live;
    if (previous.generic === undefined) delete process.env.STRIPE_CONNECT_CLIENT_ID;
    else process.env.STRIPE_CONNECT_CLIENT_ID = previous.generic;
  }
});

test('Stripe onboarding creates a V2 account with Stripe as losses collector', async () => {
  const keys = [
    'STRIPE_SECRET_KEY',
    'STRIPE_CONNECT_RETURN_URL',
    'STRIPE_CONNECT_REFRESH_URL',
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    STRIPE_SECRET_KEY: 'sk_test_placeholder',
    STRIPE_CONNECT_RETURN_URL: 'https://app.example.test/payment-result',
    STRIPE_CONNECT_REFRESH_URL: 'https://app.example.test/payment-setup',
  });

  const calls = [];
  let saveCount = 0;
  const company = {
    _id: 'company-test',
    email: 'owner@example.test',
    name: 'Fallback Test',
    paymentAccounts: { stripe: {} },
    async save() { saveCount += 1; },
  };
  const stripe = {
    v2: {
      core: {
        accounts: {
      async create(params, options) {
        calls.push({ type: 'create-account', params, options });
        return { id: 'acct_v2_test' };
      },
        },
        accountLinks: {
          async create(params) {
        calls.push({ type: 'create-link', params });
        return { url: 'https://connect.stripe.test/onboarding' };
      },
        },
      },
    },
  };

  try {
    const result = await createStripeOnboarding(company, stripe);
    assert.deepEqual(result, { url: 'https://connect.stripe.test/onboarding', accountId: 'acct_v2_test' });
    assert.equal(calls[0].type, 'create-account');
    assert.equal(Object.hasOwn(calls[0].params, 'type'), false);
    assert.equal(calls[0].params.contact_email, 'owner@example.test');
    assert.equal(calls[0].params.display_name, 'Fallback Test');
    assert.equal(calls[0].params.identity.business_details.registered_name, 'Fallback Test');
    assert.equal(Object.hasOwn(calls[0].params, 'contact_phone'), true);
    assert.equal(calls[0].params.contact_phone, undefined);
    assert.equal(calls[0].params.defaults.responsibilities.fees_collector, 'application');
    assert.equal(calls[0].params.defaults.responsibilities.losses_collector, 'stripe');
    assert.equal('requirements_collector' in calls[0].params.defaults.responsibilities, false);
    assert.equal(calls[0].params.configuration.merchant.capabilities.card_payments.requested, true);
    assert.equal(calls[0].options.idempotencyKey, 'goon_connect_v2_company-test');
    assert.deepEqual(calls[1], {
      type: 'create-link',
      params: {
        account: 'acct_v2_test',
        use_case: {
          type: 'account_onboarding',
          account_onboarding: {
            refresh_url: 'https://app.example.test/payment-setup',
            return_url: 'https://app.example.test/payment-result',
          },
        },
      },
    });
    assert.equal(company.paymentAccounts.stripe.accountType, 'v2_full');
    assert.equal(company.paymentAccounts.stripe.testAccountId, 'acct_v2_test');
    assert.equal(saveCount, 1);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('Stripe onboarding keeps the V1 account-link flow for existing Express accounts', async () => {
  const keys = ['STRIPE_SECRET_KEY', 'STRIPE_CONNECT_RETURN_URL', 'STRIPE_CONNECT_REFRESH_URL'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    STRIPE_SECRET_KEY: 'sk_test_placeholder',
    STRIPE_CONNECT_RETURN_URL: 'https://app.example.test/payment-result',
    STRIPE_CONNECT_REFRESH_URL: 'https://app.example.test/payment-setup',
  });
  const calls = [];
  const stripe = {
    accountLinks: {
      async create(params) {
        calls.push(params);
        return { url: 'https://connect.stripe.test/legacy-onboarding' };
      },
    },
  };
  const company = {
    _id: 'company-legacy',
    paymentAccounts: { stripe: { accountId: 'acct_legacy', accountType: 'express' } },
  };

  try {
    const result = await createStripeOnboarding(company, stripe);
    assert.deepEqual(result, { url: 'https://connect.stripe.test/legacy-onboarding', accountId: 'acct_legacy' });
    assert.equal(calls[0].type, 'account_onboarding');
    assert.equal(calls[0].account, 'acct_legacy');
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('connected account country and currency come from configuration', () => {
  const previous = {
    country: process.env.STRIPE_CONNECT_COUNTRY,
    currency: process.env.STRIPE_CONNECT_CURRENCY,
  };
  delete process.env.STRIPE_CONNECT_COUNTRY;
  delete process.env.STRIPE_CONNECT_CURRENCY;
  try {
    assert.equal(getStripeConnectCountry(), 'US');
    assert.equal(getStripeConnectCurrency(), 'usd');

    process.env.STRIPE_CONNECT_COUNTRY = 'fr';
    assert.equal(getStripeConnectCountry(), 'FR');
    assert.equal(getStripeConnectCurrency(), 'eur');

    process.env.STRIPE_CONNECT_CURRENCY = 'CAD';
    assert.equal(getStripeConnectCurrency(), 'cad');

    process.env.STRIPE_CONNECT_COUNTRY = 'not-a-country';
    assert.equal(getStripeConnectCountry(), 'US');
  } finally {
    for (const [key, value] of [['STRIPE_CONNECT_COUNTRY', previous.country], ['STRIPE_CONNECT_CURRENCY', previous.currency]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Stripe OAuth authorization URL carries the configured country and currency', () => {
  const previous = {
    country: process.env.STRIPE_CONNECT_COUNTRY,
    currency: process.env.STRIPE_CONNECT_CURRENCY,
  };
  process.env.STRIPE_CONNECT_COUNTRY = 'CA';
  delete process.env.STRIPE_CONNECT_CURRENCY;
  try {
    const url = new URL(createStripeOAuthAuthorizationUrl({
      clientId: 'ca_test_platform',
      redirectUri: 'https://api.example.test/payment-accounts/stripe/oauth/callback',
      state: 'random-state-value',
    }));
    assert.equal(url.searchParams.get('stripe_user[country]'), 'CA');
    assert.equal(url.searchParams.get('stripe_user[currency]'), 'cad');
  } finally {
    for (const [key, value] of [['STRIPE_CONNECT_COUNTRY', previous.country], ['STRIPE_CONNECT_CURRENCY', previous.currency]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Stripe OAuth authorization URL binds client, redirect, state and requested capability', () => {
  const url = new URL(createStripeOAuthAuthorizationUrl({
    clientId: 'ca_test_platform',
    redirectUri: 'https://api.example.test/payment-accounts/stripe/oauth/callback',
    state: 'random-state-value',
    email: 'owner@example.test',
    businessName: 'GoOn Test Restaurant',
  }));

  assert.equal(url.origin, 'https://connect.stripe.com');
  assert.equal(url.searchParams.get('client_id'), 'ca_test_platform');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://api.example.test/payment-accounts/stripe/oauth/callback');
  assert.equal(url.searchParams.get('state'), 'random-state-value');
  assert.equal(url.searchParams.get('stripe_user[email]'), 'owner@example.test');
  assert.equal(url.searchParams.get('stripe_user[business_name]'), 'GoOn Test Restaurant');
  assert.deepEqual(url.searchParams.getAll('stripe_user[requested_capabilities][]'), ['card_payments']);
});

test('Stripe OAuth start stores a hashed state and returns an authorization URL', async () => {
  const keys = [
    'STRIPE_SECRET_KEY',
    'STRIPE_CONNECT_CLIENT_ID',
    'STRIPE_CONNECT_CLIENT_ID_TEST',
    'STRIPE_CONNECT_REDIRECT_URI',
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    STRIPE_SECRET_KEY: 'sk_test_placeholder',
    STRIPE_CONNECT_CLIENT_ID_TEST: 'ca_test_platform',
    STRIPE_CONNECT_REDIRECT_URI: 'https://api.example.test/payment-accounts/stripe/oauth/callback',
  });
  delete process.env.STRIPE_CONNECT_CLIENT_ID;

  let saveCount = 0;
  const company = {
    _id: 'company-test',
    email: 'owner@example.test',
    name: 'GoOn Test',
    paymentAccounts: { stripe: {} },
    async save() { saveCount += 1; },
  };

  try {
    const result = await createStripeOAuthStart(company);
    const url = new URL(result.url);
    const state = url.searchParams.get('state');
    assert.equal(url.origin, 'https://connect.stripe.com');
    assert.equal(url.searchParams.get('client_id'), 'ca_test_platform');
    assert.equal(url.searchParams.get('redirect_uri'), 'https://api.example.test/payment-accounts/stripe/oauth/callback');
    assert.equal(url.searchParams.get('stripe_user[email]'), 'owner@example.test');
    assert.equal(url.searchParams.get('stripe_user[business_name]'), 'GoOn Test');
    assert.ok(state && state.length >= 32);
    assert.equal(company.paymentAccounts.stripe.oauthStateHash, crypto.createHash('sha256').update(state).digest('hex'));
    assert.ok(company.paymentAccounts.stripe.oauthStateExpiresAt > new Date());
    assert.equal(saveCount, 1);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('Stripe OAuth start fails closed when the client id is missing', async () => {
  const keys = ['STRIPE_SECRET_KEY', 'STRIPE_CONNECT_CLIENT_ID', 'STRIPE_CONNECT_CLIENT_ID_TEST', 'STRIPE_CONNECT_CLIENT_ID_LIVE'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';
  delete process.env.STRIPE_CONNECT_CLIENT_ID;
  delete process.env.STRIPE_CONNECT_CLIENT_ID_TEST;
  delete process.env.STRIPE_CONNECT_CLIENT_ID_LIVE;
  try {
    await assert.rejects(
      createStripeOAuthStart({ _id: 'company-test', paymentAccounts: { stripe: {} }, async save() {} }),
      (error) => error.status === 503 && /client id/.test(error.message)
    );
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('Stripe OAuth callback rejects invalid state before reading any company', async () => {
  await assert.rejects(
    completeStripeOAuth({ code: 'one-time-code', state: 'short' }),
    (error) => error.status === 400 && error.message.includes('invalide')
  );
});

test('Stripe OAuth deauthorization archives the Standard account and clears active capabilities', async () => {
  const company = {
    paymentAccounts: {
      stripe: {
        accountId: 'acct_standard_live',
        accountType: 'standard',
        mode: 'live',
        liveAccountId: 'acct_standard_live',
        chargesEnabled: true,
        payoutsEnabled: true,
      },
    },
    async save() {},
  };

  assert.equal(await disconnectStripeOAuthAccount(company, 'acct_standard_live', 'live'), true);
  assert.equal(company.paymentAccounts.stripe.accountId, '');
  assert.equal(company.paymentAccounts.stripe.liveAccountId, '');
  assert.equal(company.paymentAccounts.stripe.legacyLiveAccountId, 'acct_standard_live');
  assert.equal(company.paymentAccounts.stripe.chargesEnabled, false);
  assert.equal(company.paymentAccounts.stripe.payoutsEnabled, false);
  assert.equal(await disconnectStripeOAuthAccount(company, 'acct_standard_live', 'live'), false);
});

test('Stripe restaurant fee is 3 percent plus 30 cents and never exceeds the order', () => {
  assert.equal(calculateStripeApplicationFee(1000), 60);
  assert.equal(calculateStripeApplicationFee(10000), 330);
  assert.equal(calculateStripeApplicationFee(20), 20);
});

test('Stripe orders keep using their original connected account after migration', () => {
  const company = {
    paymentAccounts: {
      stripe: {
        accountId: 'acct_custom_live',
        mode: 'live',
        legacyTestAccountId: 'acct_standard_test',
      },
    },
  };

  assert.equal(getStripeAccountIdForOrder({ stripeAccountId: 'acct_order_snapshot' }, company), 'acct_order_snapshot');
  assert.equal(getStripeAccountIdForOrder({ stripeMode: 'test' }, company), 'acct_standard_test');
  assert.equal(getStripeAccountIdForOrder({ stripeMode: 'live' }, company), 'acct_custom_live');
});

test('PayPal onboarding requires explicit data-sharing consent', async () => {
  await assert.rejects(
    createPaypalOnboarding({ _id: 'company-test' }, { shareDataConsent: false }),
    (error) => error.status === 400 && /consentement PayPal/.test(error.message)
  );
});

test('PayPal onboarding falls back to the online payment return URL', async () => {
  const keys = [
    'PAYPAL_CONNECT_RETURN_URL',
    'ONLINE_PAYMENT_RETURN_URL',
    'PAYPAL_CLIENT_ID',
    'PAYPAL_CLIENT_SECRET',
    'PAYPAL_PARTNER_ID',
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  delete process.env.PAYPAL_CONNECT_RETURN_URL;
  Object.assign(process.env, {
    ONLINE_PAYMENT_RETURN_URL: 'https://app.example.test/payment-result',
    PAYPAL_CLIENT_ID: 'client-placeholder',
    PAYPAL_CLIENT_SECRET: 'secret-placeholder',
    PAYPAL_PARTNER_ID: 'partner-placeholder',
  });

  const originalFetch = global.fetch;
  const requests = [];
  global.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), options });
    if (String(url).endsWith('/v1/oauth2/token')) {
      return { ok: true, json: async () => ({ access_token: 'token-placeholder' }) };
    }
    return {
      ok: true,
      json: async () => ({ links: [{ rel: 'action_url', href: 'https://paypal.example.test/onboarding' }] }),
    };
  };
  const company = { _id: 'company-paypal', paymentAccounts: { paypal: {} }, async save() {} };

  try {
    const result = await createPaypalOnboarding(company, { shareDataConsent: true });
    assert.equal(result.url, 'https://paypal.example.test/onboarding');
    assert.equal(requests.length, 2);
    const referralBody = JSON.parse(requests[1].options.body);
    assert.equal(referralBody.partner_config_override.return_url, 'https://app.example.test/payment-result');
    assert.equal(company.paymentAccounts.paypal.onboardingStatus, 'pending');
  } finally {
    global.fetch = originalFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('public checkout hides online providers until merchant and platform are ready', () => {
  assert.deepEqual(getPublicPaymentOptions({ paymentAccounts: {} }), { stripe: false, paypal: false });
});

test('public checkout never exposes a sandbox connected account in live mode', () => {
  const keys = [
    'ONLINE_PAYMENT_API_BASE_URL',
    'ONLINE_PAYMENT_RETURN_URL',
    'STRIPE_SECRET_KEY',
    'STRIPE_CONNECT_WEBHOOK_SECRET',
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    ONLINE_PAYMENT_API_BASE_URL: 'https://api.example.test',
    ONLINE_PAYMENT_RETURN_URL: 'https://app.example.test/payment-result',
    STRIPE_SECRET_KEY: 'sk_live_placeholder',
    STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_placeholder',
  });
  try {
    assert.equal(getPublicPaymentOptions({
      paymentAccounts: {
        stripe: {
          accountId: 'acct_test',
          mode: 'test',
          chargesEnabled: true,
          payoutsEnabled: true,
        },
      },
    }).stripe, false);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('Stripe checkout refuses a connected account that cannot accept charges', () => {
  const keys = [
    'ONLINE_PAYMENT_API_BASE_URL',
    'ONLINE_PAYMENT_RETURN_URL',
    'STRIPE_SECRET_KEY',
    'STRIPE_CONNECT_WEBHOOK_SECRET',
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    ONLINE_PAYMENT_API_BASE_URL: 'https://api.example.test',
    ONLINE_PAYMENT_RETURN_URL: 'https://app.example.test/payment-result',
    STRIPE_SECRET_KEY: 'sk_test_not_used',
    STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_not_used',
  });
  try {
    assert.throws(
      () => assertOnlinePaymentReady('stripe', 'USD', {
        paymentAccounts: { stripe: { accountId: 'acct_test', chargesEnabled: false, payoutsEnabled: false } },
      }),
      (error) => error.status === 409
    );
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('Stripe OAuth refuses a Stripe account already linked to another company', async (context) => {
  const previousSecret = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';
  const stripePath = require.resolve('stripe');
  const originalStripe = require(stripePath);
  require.cache[stripePath].exports = function FakeStripe() {
    this.oauth = {
      token: async () => ({ stripe_user_id: 'acct_shared', livemode: false }),
    };
  };
  const company = {
    _id: 'company-1',
    paymentAccounts: { stripe: {} },
    async save() {},
  };
  let lookupCount = 0;
  context.mock.method(Company, 'findOne', (filter) => {
    lookupCount += 1;
    if (lookupCount === 1) return { select: async () => company };
    assert.equal(filter._id.$ne, 'company-1');
    assert.ok(filter.$or.some((entry) => entry['paymentAccounts.stripe.accountId'] === 'acct_shared'));
    assert.ok(filter.$or.some((entry) => entry['paymentAccounts.stripe.testAccountId'] === 'acct_shared'));
    assert.ok(filter.$or.some((entry) => entry['paymentAccounts.stripe.liveAccountId'] === 'acct_shared'));
    return { select: async () => ({ _id: 'other-company' }) };
  });

  try {
    await assert.rejects(
      completeStripeOAuth({ code: 'one-time-code', state: 's'.repeat(32) }),
      (error) => error.status === 409 && error.code === 'PAYMENT_ACCOUNT_ALREADY_LINKED' && /déjà relié/.test(error.message)
    );
    assert.equal(company.paymentAccounts.stripe.accountId, undefined);
  } finally {
    require.cache[stripePath].exports = originalStripe;
    if (previousSecret === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = previousSecret;
  }
});

test('PayPal onboarding refuses a merchant already linked to another company', async (context) => {
  const keys = [
    'STRIPE_SECRET_KEY',
    'PAYPAL_CLIENT_ID',
    'PAYPAL_CLIENT_SECRET',
    'PAYPAL_PARTNER_ID',
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  delete process.env.STRIPE_SECRET_KEY;
  process.env.PAYPAL_CLIENT_ID = 'client-placeholder';
  process.env.PAYPAL_CLIENT_SECRET = 'secret-placeholder';
  process.env.PAYPAL_PARTNER_ID = 'partner-placeholder';
  context.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).endsWith('/v1/oauth2/token')) {
      return { ok: true, json: async () => ({ access_token: 'token-placeholder' }) };
    }
    return {
      ok: true,
      json: async () => ([
        {
          merchant_id: 'MERCHANT-SHARED',
          payments_receivable: true,
          primary_email_confirmed: true,
          oauth_integrations: [{ oauth_third_party: [{}] }],
        },
      ]),
    };
  });
  const company = {
    _id: 'company-paypal',
    paymentAccounts: { stripe: {}, paypal: { trackingId: 'track-1', onboardingStatus: 'pending' } },
    async save() {},
  };
  context.mock.method(Company, 'findOne', (filter) => {
    assert.equal(filter['paymentAccounts.paypal.merchantId'], 'MERCHANT-SHARED');
    assert.equal(filter._id.$ne, 'company-paypal');
    return { select: async () => ({ _id: 'other-company' }) };
  });

  try {
    await assert.rejects(
      getPaymentAccountStatus(company),
      (error) => error.status === 409 && error.code === 'PAYMENT_ACCOUNT_ALREADY_LINKED' && /PayPal/.test(error.message) && /déjà relié/.test(error.message)
    );
    assert.equal(company.paymentAccounts.paypal.merchantId, '');
    assert.equal(company.paymentAccounts.paypal.trackingId, '');
    assert.equal(company.paymentAccounts.paypal.onboardingStatus, 'not_connected');
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('user card vault stores only a hidden Stripe customer reference, never raw card data', () => {
  assert.equal(User.schema.path('stripeCustomerId').options.select, false);
  assert.equal(User.schema.path('stripeCardConsentAt').options.select, false);
  assert.equal(User.schema.path('stripeCardConsentVersion').options.select, false);
  assert.equal(User.schema.path('stripeCardSetupSessionId').options.select, false);
  for (const field of ['cardNumber', 'cardCvc', 'cardExpiry', 'pan']) {
    assert.equal(User.schema.path(field), undefined);
  }
});
