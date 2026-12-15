const mongoose = require('mongoose');
const SalesOrder = require('../models/SalesOrder');
const SalesOrderPayment = require('../models/SalesOrderPayment');
const Appointment = require('../models/Appointment');
const { getSalesOrderPaymentStatus } = require('./salesOrderService');
const { awardLoyaltyPointsForPaidOrder, commitLoyaltyReservationForPaidOrder } = require('./loyaltyService');
const { awardGoOnPointsForPaidOrderSafely, awardGoOnPointsForPaidAppointmentSafely } = require('./goOnRewardsService');
const { commitCouponReservation } = require('./promotionCouponService');
const { logAuditEvent } = require('./auditLogService');
const { getPaypalBaseUrl, getStripeMode, paypalAccessToken } = require('./paymentAccountService');
const { publishIntegrationEventSafe } = require('./integrationEventService');
const {
  getConfiguredPaymentApiBaseUrl,
  getPaymentsApiBaseUrl,
  getPaypalReturnUrl,
  getStripeReturnUrl,
  getPaypalCancelUrl,
  getStripeCancelUrl,
  getStripeWebhookSecret,
} = require('../utils/paymentConfig');
const { recordPaymentTransaction, recordCaptureTransaction, updatePaymentTransactionsStatus } = require('./paymentTransactionService');
const paymentLogger = require('../utils/paymentLogger');

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw fail(503, 'Stripe Connect n’est pas configuré sur le serveur.');
  const Stripe = require('stripe');
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

function getOnlinePaymentApiBaseUrl() {
  return getPaymentsApiBaseUrl();
}

function getPaymentTransactionTargets(payment) {
  const appointment = isAppointmentPayment(payment);
  return {
    orderId: appointment ? null : payment._id,
    appointmentId: appointment ? payment._id : null,
    customerId: appointment ? (payment.senderId || null) : (payment.createdBy || null),
  };
}

function getCompanyPaymentAccount(company, provider) {
  const account = company.paymentAccounts?.[provider];
  if (provider === 'stripe' && (!account?.accountId || account.mode !== getStripeMode() || !account.chargesEnabled || !account.payoutsEnabled)) {
    throw fail(409, 'Le compte Stripe du restaurant doit terminer son activation.');
  }
  if (provider === 'paypal' && (!account?.merchantId || account.onboardingStatus !== 'connected')) {
    throw fail(409, 'Le compte PayPal du restaurant doit terminer son activation.');
  }
  return account;
}

function isAppointmentPayment(payment) {
  return payment?.type === 'appointment' && !payment?.channel;
}

function getPaymentMetadata(payment, company) {
  return isAppointmentPayment(payment)
    ? { appointmentId: String(payment._id), companyId: String(company._id) }
    : { salesOrderId: String(payment._id), companyId: String(company._id) };
}

function getPaymentCancelUrl(payment, provider = payment?.paymentMethod) {
  return provider === 'paypal' ? getPaypalCancelUrl(payment) : getStripeCancelUrl(payment);
}

function calculateStripeApplicationFee(amountMinor) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 1) {
    throw fail(400, 'Le montant Stripe est invalide.');
  }
  return Math.min(amountMinor, Math.round(amountMinor * 0.03) + 30);
}

function getStripeAccountIdForOrder(order, company) {
  if (order?.stripeAccountId) return order.stripeAccountId;
  const stripeStatus = company.paymentAccounts?.stripe || {};
  const legacyMode = order?.stripeMode || (stripeStatus.legacyTestAccountId ? 'test' : 'live');
  const legacyAccountId = legacyMode === 'live'
    ? stripeStatus.legacyLiveAccountId
    : stripeStatus.legacyTestAccountId;
  return legacyAccountId || stripeStatus.accountId || '';
}

function assertOnlineOrder(order) {
  if (!['stripe', 'paypal'].includes(order.paymentMethod)) throw fail(400, 'Le mode de paiement en ligne est invalide.');
  if (order.currency !== 'USD' || !Number.isSafeInteger(order.totalMinor) || order.totalMinor < 1) {
    throw fail(400, 'Le paiement en ligne exige un total positif en USD.');
  }
}

function assertOnlinePaymentReady(paymentMethod, currency, company) {
  assertOnlineOrder({ paymentMethod, currency, totalMinor: 1 });
  getOnlinePaymentApiBaseUrl();
  const returnUrl = String(process.env.ONLINE_PAYMENT_RETURN_URL || '').trim();
  if (!returnUrl.startsWith('https://')) throw fail(503, 'Une URL HTTPS de retour vers GoOn est requise.');
  getCompanyPaymentAccount(company, paymentMethod);
  if (paymentMethod === 'stripe') {
    getStripe();
    if (!getStripeWebhookSecret()) throw fail(503, 'Le webhook Stripe Connect n’est pas configuré.');
  } else {
    if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET || !process.env.PAYPAL_PARTNER_ID) {
      throw fail(503, 'PayPal Commerce Platform n’est pas configuré sur le serveur.');
    }
    if (!process.env.PAYPAL_WEBHOOK_ID) throw fail(503, 'Le webhook PayPal n’est pas configuré.');
  }
}

function getPublicPaymentOptions(company) {
  const apiBase = getConfiguredPaymentApiBaseUrl();
  const appReturn = String(process.env.ONLINE_PAYMENT_RETURN_URL || '').trim();
  const urlsReady = /^https:\/\//i.test(apiBase) && /^https:\/\//i.test(appReturn);
  return {
    stripe: Boolean(
      urlsReady
      && process.env.STRIPE_SECRET_KEY
      && getStripeWebhookSecret()
      && company.paymentAccounts?.stripe?.accountId
      && company.paymentAccounts?.stripe?.mode === getStripeMode()
      && company.paymentAccounts?.stripe?.chargesEnabled
      && company.paymentAccounts?.stripe?.payoutsEnabled
    ),
    paypal: Boolean(
      urlsReady
      && process.env.PAYPAL_CLIENT_ID
      && process.env.PAYPAL_CLIENT_SECRET
      && process.env.PAYPAL_PARTNER_ID
      && process.env.PAYPAL_WEBHOOK_ID
      && company.paymentAccounts?.paypal?.merchantId
      && company.paymentAccounts?.paypal?.onboardingStatus === 'connected'
    ),
  };
}

function paypalAuthAssertion(merchantId) {
  const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ iss: process.env.PAYPAL_CLIENT_ID, payer_id: merchantId })).toString('base64url');
  return `${header}.${payload}.`;
}

async function paypalRequest(path, { method = 'GET', body, merchantId, requestId } = {}) {
  const token = await paypalAccessToken();
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'PayPal-Auth-Assertion': paypalAuthAssertion(merchantId),
  };
  if (process.env.PAYPAL_PARTNER_ATTRIBUTION_ID) headers['PayPal-Partner-Attribution-Id'] = process.env.PAYPAL_PARTNER_ATTRIBUTION_ID;
  if (requestId) headers['PayPal-Request-Id'] = requestId;
  const response = await fetch(`${getPaypalBaseUrl()}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = response.status === 204 ? {} : await response.json();
  if (!response.ok) throw fail(502, payload.message || 'La requête PayPal a échoué.');
  return payload;
}

async function createStripeCheckoutSession(order, company) {
  assertOnlineOrder(order);
  const account = getCompanyPaymentAccount(company, 'stripe');
  const applicationFeeAmount = calculateStripeApplicationFee(order.totalMinor);
  order.stripeAccountId = account.accountId;
  order.stripeMode = getStripeMode();
  order.stripeApplicationFeeMinor = applicationFeeAmount;
  const apiBase = getOnlinePaymentApiBaseUrl();
  const metadata = getPaymentMetadata(order, company);
  const paymentLabel = isAppointmentPayment(order) ? 'Service appointment' : order.channel === 'retail_app' ? 'Retail order' : 'Restaurant order';
  const session = await getStripe().checkout.sessions.create({
    mode: 'payment',
    allowed_payment_method_types: ['card'],
    line_items: [{
      price_data: {
        currency: 'usd',
        product_data: { name: `${paymentLabel} ${order.orderNumber || order._id}` },
        unit_amount: order.totalMinor,
      },
      quantity: 1,
    }],
    payment_intent_data: {
      capture_method: 'manual',
      application_fee_amount: applicationFeeAmount,
          metadata,
    },
        metadata,
    success_url: getStripeReturnUrl(),
        cancel_url: getPaymentCancelUrl(order, 'stripe'),
  }, { stripeAccount: account.accountId, idempotencyKey: `goon_checkout_${order._id}` });
  if (!session.url) throw new Error('Stripe n’a pas retourné de lien de paiement.');
  const targets = getPaymentTransactionTargets(order);
  await recordPaymentTransaction({
    idempotencyKey: `create:stripe:checkout:${order._id}:${session.id}`,
    provider: 'stripe',
    externalId: session.payment_intent || session.id,
    amount: order.totalMinor,
    currency: order.currency,
    orderId: targets.orderId,
    appointmentId: targets.appointmentId,
    merchantId: company._id,
    customerId: targets.customerId,
    status: 'pending',
  }).catch(() => null);
  paymentLogger.create('stripe', {
    orderId: targets.orderId ? String(targets.orderId) : undefined,
    appointmentId: targets.appointmentId ? String(targets.appointmentId) : undefined,
    companyId: String(company._id),
    transactionId: session.id,
    amountMinor: order.totalMinor,
    currency: order.currency,
  });
  return { url: session.url, stripeCheckoutSessionId: session.id, stripePaymentIntentId: session.payment_intent || '' };
}

async function createPaypalOrder(order, company) {
  assertOnlineOrder(order);
  const account = getCompanyPaymentAccount(company, 'paypal');
  const payload = await paypalRequest('/v2/checkout/orders', {
    method: 'POST',
    merchantId: account.merchantId,
    requestId: `goon_order_${order._id}`,
    body: {
      intent: 'AUTHORIZE',
      purchase_units: [{
        reference_id: String(order._id),
        custom_id: String(order._id),
        invoice_id: order.orderNumber || `APT-${order._id}`,
        payee: { merchant_id: account.merchantId },
        amount: { currency_code: 'USD', value: (order.totalMinor / 100).toFixed(2) },
      }],
      payment_source: {
        paypal: {
          experience_context: {
            return_url: getPaypalReturnUrl(),
            cancel_url: getPaymentCancelUrl(order, 'paypal'),
            user_action: 'PAY_NOW',
            shipping_preference: 'NO_SHIPPING',
          },
        },
      },
    },
  });
  const approvalUrl = payload.links?.find((link) => ['payer-action', 'approve'].includes(link.rel))?.href;
  if (!payload.id || !approvalUrl) throw new Error('PayPal n’a pas retourné de lien de validation.');
  const targets = getPaymentTransactionTargets(order);
  await recordPaymentTransaction({
    idempotencyKey: `create:paypal:order:${order._id}:${payload.id}`,
    provider: 'paypal',
    externalId: payload.id,
    amount: order.totalMinor,
    currency: order.currency,
    orderId: targets.orderId,
    appointmentId: targets.appointmentId,
    merchantId: company._id,
    customerId: targets.customerId,
    status: 'pending',
  }).catch(() => null);
  paymentLogger.create('paypal', {
    orderId: targets.orderId ? String(targets.orderId) : undefined,
    appointmentId: targets.appointmentId ? String(targets.appointmentId) : undefined,
    companyId: String(company._id),
    transactionId: payload.id,
    amountMinor: order.totalMinor,
    currency: order.currency,
  });
  return { url: approvalUrl, paypalOrderId: payload.id };
}

async function authorizePaypalOrder(order, company, paypalOrderId) {
  if (String(order.paypalOrderId) !== String(paypalOrderId)) throw fail(400, 'La commande PayPal ne correspond pas à cette commande GoOn.');
  const account = getCompanyPaymentAccount(company, 'paypal');
  const payload = await paypalRequest(`/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/authorize`, {
    method: 'POST',
    merchantId: account.merchantId,
    requestId: `goon_authorize_${order._id}`,
  });
  const authorization = payload.purchase_units?.[0]?.payments?.authorizations?.[0];
  if (!authorization?.id || !['CREATED', 'PENDING'].includes(authorization.status)) throw fail(402, 'PayPal n’a pas autorisé le paiement.');
  return authorization.id;
}

async function verifyStripeCheckoutSession(order, company, sessionId) {
  if (String(order.stripeCheckoutSessionId) !== String(sessionId)) throw fail(400, 'La session Stripe ne correspond pas à cette commande.');
  const stripeAccountId = getStripeAccountIdForOrder(order, company);
  if (!stripeAccountId) throw fail(409, 'Le compte Stripe de cette commande est introuvable.');
  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId, {}, { stripeAccount: stripeAccountId });
  if (session.mode !== 'payment'
    || String(isAppointmentPayment(order) ? session.metadata?.appointmentId : session.metadata?.salesOrderId) !== String(order._id)
    || session.amount_total !== order.totalMinor
    || String(session.currency).toUpperCase() !== order.currency) {
    throw fail(409, 'Les informations de paiement Stripe ne correspondent pas à la commande.');
  }
  const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntentId) throw fail(402, 'Stripe n’a pas créé de paiement.');
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, {}, { stripeAccount: stripeAccountId });
  if (intent.status !== 'requires_capture' || intent.amount !== order.totalMinor || intent.currency.toUpperCase() !== order.currency) {
    throw fail(402, 'Le paiement Stripe n’est pas autorisé.');
  }
  return paymentIntentId;
}

async function authorizeSavedStripeCard(order, company, user, paymentMethodId) {
  assertOnlineOrder(order);
  if (order.paymentMethod !== 'stripe') throw fail(400, 'Une carte Stripe est requise.');
  if (!user?.stripeCustomerId || !user?.stripeCardConsentAt) {
    throw fail(403, 'Enregistre une carte et accepte son utilisation future dans ton profil.');
  }
  const account = getCompanyPaymentAccount(company, 'stripe');
  const stripe = getStripe();
  const applicationFeeAmount = calculateStripeApplicationFee(order.totalMinor);
  const originalMethod = await stripe.paymentMethods.retrieve(String(paymentMethodId));
  const originalCustomerId = typeof originalMethod.customer === 'string'
    ? originalMethod.customer
    : originalMethod.customer?.id;
  if (originalMethod.type !== 'card' || originalCustomerId !== String(user.stripeCustomerId)) {
    throw fail(404, 'Cette carte n’appartient pas à votre compte.');
  }

  const clonedMethod = await stripe.paymentMethods.create({
    customer: user.stripeCustomerId,
    payment_method: originalMethod.id,
  }, {
    stripeAccount: account.accountId,
    idempotencyKey: `goon_clone_${order._id}`,
  });
  const paymentIntent = await stripe.paymentIntents.create({
    amount: order.totalMinor,
    currency: 'usd',
    payment_method: clonedMethod.id,
    confirm: true,
    off_session: true,
    capture_method: 'manual',
    application_fee_amount: applicationFeeAmount,
    metadata: { salesOrderId: String(order._id), companyId: String(company._id), goonUserId: String(user._id) },
  }, {
    stripeAccount: account.accountId,
    idempotencyKey: `goon_saved_card_${order._id}`,
  });
  if (paymentIntent.status !== 'requires_capture' || paymentIntent.amount !== order.totalMinor) {
    throw fail(402, 'La carte n’a pas pu autoriser le paiement. Réessaie avec un paiement sécurisé.');
  }
  order.stripeAccountId = account.accountId;
  order.stripeMode = getStripeMode();
  order.stripeApplicationFeeMinor = applicationFeeAmount;
  const targets = getPaymentTransactionTargets(order);
  await recordPaymentTransaction({
    idempotencyKey: `create:stripe:saved:${order._id}:${paymentIntent.id}`,
    provider: 'stripe',
    externalId: paymentIntent.id,
    amount: order.totalMinor,
    currency: order.currency,
    orderId: targets.orderId,
    appointmentId: targets.appointmentId,
    merchantId: company._id,
    customerId: targets.customerId,
    status: 'authorized',
  }).catch(() => null);
  paymentLogger.create('stripe', {
    orderId: targets.orderId ? String(targets.orderId) : undefined,
    appointmentId: targets.appointmentId ? String(targets.appointmentId) : undefined,
    companyId: String(company._id),
    transactionId: paymentIntent.id,
    amountMinor: order.totalMinor,
    currency: order.currency,
  });
  return paymentIntent.id;
}

async function captureOnlinePayment(order, company) {
  assertOnlineOrder(order);
  if (order.paymentStatus !== 'authorized') throw fail(409, 'La commande ne possède pas de paiement autorisé à capturer.');
  if (order.paymentMethod === 'stripe') {
    const stripeAccountId = getStripeAccountIdForOrder(order, company);
    if (!stripeAccountId) throw fail(409, 'Le compte Stripe de cette commande est introuvable.');
    const intent = await getStripe().paymentIntents.capture(order.stripePaymentIntentId, {}, {
      stripeAccount: stripeAccountId,
      idempotencyKey: `goon_capture_${order._id}`,
    });
    if (intent.status !== 'succeeded') throw fail(402, 'Stripe n’a pas capturé le paiement.');
    paymentLogger.capture('stripe', {
      orderId: isAppointmentPayment(order) ? undefined : String(order._id),
      appointmentId: isAppointmentPayment(order) ? String(order._id) : undefined,
      companyId: String(company._id),
      transactionId: intent.id,
      amountMinor: intent.amount_received || order.totalMinor,
    });
    return { transactionId: intent.id, amountMinor: intent.amount_received || order.totalMinor };
  }

  const account = getCompanyPaymentAccount(company, 'paypal');
  const capture = await paypalRequest(`/v2/payments/authorizations/${encodeURIComponent(order.paypalAuthorizationId)}/capture`, {
    method: 'POST',
    merchantId: account.merchantId,
    requestId: `goon_capture_${order._id}`,
    body: { amount: { currency_code: 'USD', value: (order.totalMinor / 100).toFixed(2) }, final_capture: true },
  });
  if (capture.status !== 'COMPLETED') throw fail(402, 'PayPal n’a pas capturé le paiement.');
  paymentLogger.capture('paypal', {
    orderId: isAppointmentPayment(order) ? undefined : String(order._id),
    appointmentId: isAppointmentPayment(order) ? String(order._id) : undefined,
    companyId: String(company._id),
    transactionId: capture.id,
    amountMinor: Math.round(Number(capture.amount?.value || 0) * 100),
  });
  return { transactionId: capture.id, amountMinor: Math.round(Number(capture.amount?.value || 0) * 100) };
}

async function voidOnlinePayment(order, company) {
  if (!['stripe', 'paypal'].includes(order.paymentMethod) || order.paymentStatus !== 'authorized') return;
  const targets = getPaymentTransactionTargets(order);
  if (order.paymentMethod === 'stripe') {
    const stripeAccountId = getStripeAccountIdForOrder(order, company);
    if (!stripeAccountId) throw fail(409, 'Le compte Stripe de cette commande est introuvable.');
    const intent = await getStripe().paymentIntents.cancel(order.stripePaymentIntentId, {}, {
      stripeAccount: stripeAccountId,
      idempotencyKey: `goon_void_${order._id}`,
    });
    if (intent.status !== 'canceled') throw fail(502, 'Stripe n’a pas libéré l’autorisation.');
    await updatePaymentTransactionsStatus({
      provider: 'stripe',
      orderId: targets.orderId,
      appointmentId: targets.appointmentId,
      fromStatuses: ['pending', 'authorized'],
      status: 'voided',
    }).catch(() => 0);
    paymentLogger.voidPayment('stripe', {
      orderId: targets.orderId ? String(targets.orderId) : undefined,
      appointmentId: targets.appointmentId ? String(targets.appointmentId) : undefined,
      companyId: String(company._id),
      transactionId: order.stripePaymentIntentId,
    });
    return;
  }
  const account = getCompanyPaymentAccount(company, 'paypal');
  const result = await paypalRequest(`/v2/payments/authorizations/${encodeURIComponent(order.paypalAuthorizationId)}/void`, {
    method: 'POST',
    merchantId: account.merchantId,
    requestId: `goon_void_${order._id}`,
  });
  if (result.status && result.status !== 'VOIDED') throw fail(502, 'PayPal n’a pas libéré l’autorisation.');
  await updatePaymentTransactionsStatus({
    provider: 'paypal',
    orderId: targets.orderId,
    appointmentId: targets.appointmentId,
    fromStatuses: ['pending', 'authorized'],
    status: 'voided',
  }).catch(() => 0);
  paymentLogger.voidPayment('paypal', {
    orderId: targets.orderId ? String(targets.orderId) : undefined,
    appointmentId: targets.appointmentId ? String(targets.appointmentId) : undefined,
    companyId: String(company._id),
    transactionId: order.paypalAuthorizationId,
  });
}

async function recordCapturedAppointment({ appointmentId, companyId, provider, transactionId, amountMinor, currency }) {
  if (!['stripe', 'paypal'].includes(provider) || !transactionId || !Number.isSafeInteger(amountMinor) || amountMinor < 1) {
    throw fail(400, 'Les informations de capture sont invalides.');
  }
  const session = await mongoose.startSession();
  let finalAppointment;
  try {
    await session.withTransaction(async () => {
      const appointment = await Appointment.findOne({ _id: appointmentId, companyId }).session(session);
      if (!appointment) throw fail(404, 'Rendez-vous introuvable.');
      if (appointment.paymentMethod !== provider || appointment.currency !== String(currency || '').toUpperCase()
        || appointment.totalMinor !== amountMinor || !['authorized', 'paid'].includes(appointment.paymentStatus)
        || (provider === 'stripe' && String(appointment.stripePaymentIntentId) !== String(transactionId))
        || (appointment.paymentStatus === 'paid' && appointment.paidMinor !== amountMinor)) {
        throw fail(409, 'La capture ne correspond pas au rendez-vous.');
      }
      if (appointment.paymentStatus === 'paid') {
        finalAppointment = appointment;
        return;
      }
      appointment.paymentStatus = 'paid';
      appointment.paidMinor = amountMinor;
      await appointment.save({ session });
      finalAppointment = appointment;
    });
  } finally {
    await session.endSession();
  }
  // Points are awarded after the payment is saved: a Rewards failure never fails a valid capture.
  await recordCaptureTransaction({
    provider,
    companyId,
    orderId: null,
    appointmentId,
    customerId: finalAppointment?.senderId || null,
    transactionId,
    amountMinor,
    currency: String(currency || '').toUpperCase(),
  }).catch(() => null);
  paymentLogger.capture(provider, {
    appointmentId: String(appointmentId),
    companyId: String(companyId),
    transactionId,
    amountMinor,
    currency: String(currency || '').toUpperCase(),
  });
  await awardGoOnPointsForPaidAppointmentSafely(finalAppointment);
  return finalAppointment;
}

async function recordCapturedPayment({ orderId, companyId, provider, transactionId, amountMinor, currency }) {
  if (!['stripe', 'paypal'].includes(provider)
    || !transactionId
    || !Number.isSafeInteger(amountMinor)
    || amountMinor < 1) {
    throw fail(400, 'Les informations de capture sont invalides.');
  }
  const session = await mongoose.startSession();
  let finalOrder;
  let payment;
  try {
    await session.withTransaction(async () => {
      const order = await SalesOrder.findOne({ _id: orderId, companyId }).session(session);
      if (!order) throw fail(404, 'Commande introuvable.');
      if (order.paymentMethod !== provider
        || order.currency !== String(currency || '').toUpperCase()
        || amountMinor !== order.totalMinor) {
        throw fail(409, 'La capture ne correspond pas au montant de la commande.');
      }
      const idempotencyKey = `online_${provider}_${transactionId}`;
      payment = await SalesOrderPayment.findOne({ companyId, idempotencyKey }).session(session);
      if (!payment) {
        [payment] = await SalesOrderPayment.create([{
          companyId,
          salesOrderId: order._id,
          recordedBy: null,
          idempotencyKey,
          amountMinor,
          currency: order.currency,
          method: provider,
          reference: transactionId,
          providerTransactionId: transactionId,
          status: 'captured',
        }], { session });
      }
      order.paidMinor = amountMinor;
      order.paymentStatus = getSalesOrderPaymentStatus(order.totalMinor, order.paidMinor);
      await order.save({ session });
      if (order.paymentStatus === 'paid'
        && order.promotionCouponId
        && order.promotionReservationStatus === 'reserved') {
        await commitCouponReservation(order.promotionCouponId, session);
        order.promotionReservationStatus = 'redeemed';
        await order.save({ session });
      }
      await commitLoyaltyReservationForPaidOrder(order, session);
      await awardLoyaltyPointsForPaidOrder(order, { session });
      finalOrder = order;
    });
  } finally {
    await session.endSession();
  }
  // Points are awarded after the payment is saved: a Rewards failure never fails a valid capture.
  await recordCaptureTransaction({
    provider,
    companyId,
    orderId,
    appointmentId: null,
    customerId: finalOrder?.createdBy || null,
    transactionId,
    amountMinor,
    currency: String(currency || '').toUpperCase(),
  }).catch(() => null);
  paymentLogger.capture(provider, {
    orderId: String(orderId),
    companyId: String(companyId),
    transactionId,
    amountMinor,
    currency: String(currency || '').toUpperCase(),
  });
  await awardGoOnPointsForPaidOrderSafely(finalOrder);
  if (finalOrder?.paymentStatus === 'paid') {
    void publishIntegrationEventSafe({
      companyId,
      eventType: 'order.paid',
      idempotencyKey: `order.paid:${finalOrder._id}:${provider}:${transactionId}`,
      source: 'payments',
      data: {
        order_id: String(finalOrder._id), order_number: finalOrder.orderNumber,
        provider, transaction_id: String(transactionId), amount_minor: amountMinor,
        currency: finalOrder.currency, paid_at: new Date().toISOString(),
      },
    });
  }
  await logAuditEvent({ ip: '', get: () => '' }, {
    companyId,
    actorId: null,
    actorType: 'system',
    action: 'sales_order.payment',
    entityType: 'sales_order_payment',
    entityId: payment._id,
    changedFields: ['amountMinor', 'method', 'paymentStatus', 'reference'],
  });
  return { order: finalOrder, payment };
}

module.exports = {
  assertOnlinePaymentReady,
  authorizePaypalOrder,
  authorizeSavedStripeCard,
  calculateStripeApplicationFee,
  captureOnlinePayment,
  createPaypalOrder,
  createStripeCheckoutSession,
  getCompanyPaymentAccount,
  getPaymentCancelUrl,
  getPublicPaymentOptions,
  getStripe,
  getStripeAccountIdForOrder,
  paypalRequest,
  recordCapturedAppointment,
  recordCapturedPayment,
  verifyStripeCheckoutSession,
  voidOnlinePayment,
};
