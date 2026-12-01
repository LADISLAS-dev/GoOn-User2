const Appointment = require('../models/Appointment');
const Company = require('../models/company');
const User = require('../models/User');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const { notificationEngine } = require('../services/notificationEngine');
const { businessEventEngine } = require('../services/businessEventEngine');
const { buildAppointmentCreatedEvent } = require('../services/businessEventPayloads');
const {
  buildAppointmentCreatedTitle,
  getUserNotificationLanguage,
} = require('../utils/notificationLocalization');
const { normalizeAppointmentRentalDetails, normalizeAppointmentServiceSelections, priceAppointmentServiceSelections } = require('../services/appointmentSelectionService');
const { assertOnlinePaymentReady, createPaypalOrder, createStripeCheckoutSession } = require('../services/onlinePaymentService');

exports.createAppointment = async (req, res) => {
  try {
    const { companyId, senderId, receiverId, message, date, serviceSelection, serviceSelections } = req.body;

    // ================= VALIDATION =================
    if (!companyId || !senderId || !receiverId || !message) {
      return res.status(400).json({
        error: 'companyId, senderId, receiverId, message required',
      });
    }

    let normalizedServiceSelections;
    let rentalDetails = null;
    let paymentMethod = String(req.body.paymentMethod || '').trim();
    let paymentTotalMinor = 0;
    let paymentCompany = null;
    try {
      normalizedServiceSelections = normalizeAppointmentServiceSelections(serviceSelections, serviceSelection);
      rentalDetails = normalizeAppointmentRentalDetails(req.body.rentalDetails);
      if (paymentMethod) {
        if (!['stripe', 'paypal'].includes(paymentMethod)) {
          return res.status(400).json({ error: 'Le mode de paiement en ligne est invalide.' });
        }
        paymentCompany = await Company.findById(companyId).select('services paymentAccounts');
        if (!paymentCompany) return res.status(404).json({ error: 'Company not found' });
        const priced = priceAppointmentServiceSelections(normalizedServiceSelections, paymentCompany.services || [], rentalDetails?.rentalDays || 1);
        normalizedServiceSelections = priced.selections;
        paymentTotalMinor = priced.totalMinor;
        assertOnlinePaymentReady(paymentMethod, 'USD', paymentCompany);
      }
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }

    // ================= USERS =================
    const sender = await User.findById(senderId);
    const receiver = await User.findById(receiverId);

    if (!sender || !receiver) {
      return res.status(404).json({ error: 'User not found' });
    }

    const sameMongoUser = String(sender._id) === String(receiver._id);
    const sameFirebaseUser =
      !!sender?.firebaseUid &&
      !!receiver?.firebaseUid &&
      String(sender.firebaseUid) === String(receiver.firebaseUid);

    if (sameMongoUser || sameFirebaseUser) {
      return res.status(400).json({ error: 'Cannot create an appointment with yourself' });
    }

    // ================= CREATE APPOINTMENT =================
    const appointment = await Appointment.create({
      companyId,
      senderId,
      receiverId,
      message: message.trim(),
      date: date || null,
      ...(req.body.marketplaceListingId ? { marketplaceListingId: req.body.marketplaceListingId } : {}),
      ...(normalizedServiceSelections.length ? {
        serviceSelection: normalizedServiceSelections[0],
        serviceSelections: normalizedServiceSelections,
      } : {}),
      ...(rentalDetails ? { rentalDetails } : {}),
      ...(paymentMethod ? {
        paymentMethod,
        paymentStatus: 'unpaid',
        totalMinor: paymentTotalMinor,
        currency: 'USD',
      } : {}),
      status: 'pending',
      type: 'appointment', // 🔥 FIX IMPORTANT
    });

    let checkoutUrl = '';
    if (paymentMethod) {
      try {
        const checkout = paymentMethod === 'stripe'
          ? await createStripeCheckoutSession(appointment, paymentCompany)
          : await createPaypalOrder(appointment, paymentCompany);
        if (paymentMethod === 'stripe') {
          appointment.stripeCheckoutSessionId = checkout.stripeCheckoutSessionId;
          appointment.stripePaymentIntentId = checkout.stripePaymentIntentId;
        } else {
          appointment.paypalOrderId = checkout.paypalOrderId;
        }
        checkoutUrl = checkout.url;
        await appointment.save();
      } catch (error) {
        await Appointment.deleteOne({ _id: appointment._id });
        return res.status(error.status || 502).json({ error: error.message || 'Impossible de préparer le paiement.' });
      }
    }

    try {
      await businessEventEngine.publish(buildAppointmentCreatedEvent(appointment));
    } catch (eventError) {
      console.error('APPOINTMENT_CREATED event persistence failed:', eventError?.message || eventError);
    }

    try {
      await notificationEngine.notify({
      receiver,
      notification: {
        companyId,
        appointmentId: appointment._id,
        senderId,
        message: message.trim(),
        title: sender.name,
        type: 'appointment',
        date: date || null,
        read: false,
        status: 'pending',
        idempotencyKey: `appointment:${appointment._id}:created`,
      },
      push: { title: `📅 ${buildAppointmentCreatedTitle(getUserNotificationLanguage(receiver))}`, body: message },
      data: {
        appointmentId: appointment._id.toString(),
        senderId: String(sender._id),
        receiverId: String(receiver._id),
      },
      pushOptions: { tokens: extractAllPushTokens(receiver) },
      legacyDeliveryStatus: true,
      });
    } catch (notificationError) {
      console.error('Appointment notification failed:', notificationError?.message || notificationError);
    }

    return res.status(201).json({
      success: true,
      appointment,
      ...(checkoutUrl ? { checkoutUrl } : {}),
    });

  } catch (error) {
    return res.status(500).json({
      error: error.message,
    });
  }
};