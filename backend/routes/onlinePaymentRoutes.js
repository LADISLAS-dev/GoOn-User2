const express = require('express');
const mongoose = require('mongoose');
const Company = require('../models/company');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const { logAuditEvent } = require('../services/auditLogService');
const {
  authorizePaypalOrder,
  verifyStripeCheckoutSession,
} = require('../services/onlinePaymentService');
const paymentLogger = require('../utils/paymentLogger');

const router = express.Router();

function appReturnUrl(recordId, status, isAppointment = false) {
  const configured = String(process.env.ONLINE_PAYMENT_RETURN_URL || '').trim();
  let url;
  try {
    url = new URL(configured);
  } catch (_) {
    throw Object.assign(new Error('Une URL HTTPS de retour vers GoOn est requise.'), { status: 503 });
  }
  if (url.protocol !== 'https:') {
    throw Object.assign(new Error('L’URL de retour GoOn doit utiliser HTTPS.'), { status: 503 });
  }
  url.searchParams.set(isAppointment ? 'appointmentId' : 'orderId', String(recordId));
  if (isAppointment) url.searchParams.set('paymentType', 'appointment');
  url.searchParams.set('paymentStatus', status);
  return url.toString();
}

async function stripeReturnHandler(req, res) {
  let order;
  let appointment;
  try {
    const sessionId = String(req.query.session_id || '').trim();
    if (!sessionId) return res.status(400).send('Session de paiement manquante.');
    order = await SalesOrder.findOne({ stripeCheckoutSessionId: sessionId, channel: 'restaurant_app' });
    if (!order) appointment = await Appointment.findOne({ stripeCheckoutSessionId: sessionId, paymentMethod: 'stripe' });
    const payment = order || appointment;
    if (!payment) return res.status(404).send('Paiement introuvable.');
    const returnToApp = (status) => appReturnUrl(payment._id, status, Boolean(appointment));
    if (payment.paymentStatus === 'authorized') return res.redirect(returnToApp('authorized'));
    if (order && order.status !== 'draft') return res.redirect(returnToApp('failed'));
    if (appointment && appointment.status !== 'pending') return res.redirect(returnToApp('failed'));

    const company = await Company.findById(payment.companyId).select('paymentAccounts');
    if (!company) return res.status(404).send('Entreprise introuvable.');
    payment.stripePaymentIntentId = await verifyStripeCheckoutSession(payment, company, sessionId);
    payment.paymentStatus = 'authorized';
    await payment.save();
    await logAuditEvent(req, {
      companyId: payment.companyId,
      actorId: null,
      actorType: 'guest',
      action: appointment ? 'appointment.payment' : 'sales_order.payment',
      entityType: appointment ? 'appointment' : 'sales_order',
      entityId: payment._id,
      changedFields: ['paymentStatus'],
    });
    return res.redirect(returnToApp('authorized'));
  } catch (error) {
    paymentLogger.error('return', error, { provider: 'stripe' });
    if (appointment) return res.redirect(appReturnUrl(appointment._id, 'failed', true));
    if (order) return res.redirect(appReturnUrl(order._id, 'failed'));
    return res.status(503).send('Impossible de vérifier le paiement.');
  }
}

async function paypalReturnHandler(req, res) {
  let order;
  let appointment;
  try {
    const paypalOrderId = String(req.query.token || '').trim();
    if (!paypalOrderId) return res.status(400).send('Commande PayPal manquante.');
    order = await SalesOrder.findOne({ paypalOrderId, channel: 'restaurant_app' });
    if (!order) appointment = await Appointment.findOne({ paypalOrderId, paymentMethod: 'paypal' });
    const payment = order || appointment;
    if (!payment) return res.status(404).send('Paiement introuvable.');
    const returnToApp = (status) => appReturnUrl(payment._id, status, Boolean(appointment));
    if (payment.paymentStatus === 'authorized') return res.redirect(returnToApp('authorized'));
    if (order && order.status !== 'draft') return res.redirect(returnToApp('failed'));
    if (appointment && appointment.status !== 'pending') return res.redirect(returnToApp('failed'));

    const company = await Company.findById(payment.companyId).select('paymentAccounts');
    if (!company) return res.status(404).send('Entreprise introuvable.');
    payment.paypalAuthorizationId = await authorizePaypalOrder(payment, company, paypalOrderId);
    payment.paymentStatus = 'authorized';
    await payment.save();
    await logAuditEvent(req, {
      companyId: payment.companyId,
      actorId: null,
      actorType: 'guest',
      action: appointment ? 'appointment.payment' : 'sales_order.payment',
      entityType: appointment ? 'appointment' : 'sales_order',
      entityId: payment._id,
      changedFields: ['paymentStatus'],
    });
    return res.redirect(returnToApp('authorized'));
  } catch (error) {
    paymentLogger.error('return', error, { provider: 'paypal' });
    if (appointment) return res.redirect(appReturnUrl(appointment._id, 'failed', true));
    if (order) return res.redirect(appReturnUrl(order._id, 'failed'));
    return res.status(503).send('Impossible de vérifier le paiement.');
  }
}

async function cancelHandler(req, res) {
  const appointmentId = String(req.query.appointmentId || '').trim();
  if (mongoose.Types.ObjectId.isValid(appointmentId)) {
    try {
      const appointment = await Appointment.findById(appointmentId);
      if (!appointment) return res.status(404).send('Rendez-vous introuvable.');
      if (appointment.paymentStatus !== 'authorized' && appointment.paymentStatus !== 'paid') {
        appointment.status = 'cancelled';
        appointment.paymentStatus = 'failed';
        await appointment.save();
      }
      return res.redirect(appReturnUrl(appointment._id, 'cancelled', true));
    } catch (_) {
      return res.status(503).send('Impossible de retourner dans GoOn.');
    }
  }
  const orderId = String(req.query.orderId || '').trim();
  if (!mongoose.Types.ObjectId.isValid(orderId)) return res.status(400).send('Commande invalide.');
  try {
    return res.redirect(appReturnUrl(orderId, 'cancelled'));
  } catch (_) {
    return res.status(503).send('Impossible de retourner dans GoOn.');
  }
}

router.get('/stripe/return', stripeReturnHandler);
router.get('/paypal/return', paypalReturnHandler);
router.get('/cancel', cancelHandler);

router.stripeReturnHandler = stripeReturnHandler;
router.paypalReturnHandler = paypalReturnHandler;
router.cancelHandler = cancelHandler;

module.exports = router;
