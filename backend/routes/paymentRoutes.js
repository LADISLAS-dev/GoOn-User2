const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const paymentAccountRoutes = require('./paymentAccountRoutes');
const onlinePaymentRoutes = require('./onlinePaymentRoutes');
const { paypalWebhookHandler } = require('./providerWebhookRoutes');
const controller = require('../controllers/paymentController');

const router = express.Router();

/*
 * Public payment routes: provider redirects, OAuth callback and webhooks.
 * Old routes under /online-payments and /payment-accounts stay mounted in server.js.
 */
router.get('/stripe/oauth/callback', paymentAccountRoutes.stripeOAuthCallbackHandler);
router.get('/stripe/return', onlinePaymentRoutes.stripeReturnHandler);
router.get('/stripe/cancel', onlinePaymentRoutes.cancelHandler);
router.get('/paypal/return', onlinePaymentRoutes.paypalReturnHandler);
router.get('/paypal/cancel', onlinePaymentRoutes.cancelHandler);
router.post('/paypal/webhook', paypalWebhookHandler);

/*
 * Stripe webhook is mounted in server.js before express.json() with express.raw()
 * so the raw body is available for signature verification:
 * POST /api/payments/stripe/webhook
 */

router.use(authMiddleware);

router.post('/paypal/create-order', controller.createPaypalOrderHandler);
router.post('/paypal/capture-order', controller.capturePaypalOrderHandler);
router.post('/paypal/void-order', controller.voidPaypalOrderHandler);
router.post('/paypal/refund', controller.refundPaypalHandler);

router.post('/stripe/create-payment-intent', controller.createStripePaymentIntentHandler);
router.post('/stripe/confirm', controller.confirmStripePaymentHandler);
router.post('/stripe/refund', controller.refundStripeHandler);

module.exports = router;
