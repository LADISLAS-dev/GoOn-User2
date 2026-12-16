const Appointment = require('../models/Appointment');
const AppointmentHold = require('../models/AppointmentHold');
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
const { computeDepositMinor, isSlotBookable } = require('../services/appointmentAvailabilityService');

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
    let paymentServiceTotalMinor = 0;
    let paymentDepositMinor = 0;
    let paymentCompany = null;
    let bookingHold = null;
    let slotLockAcquired = false;
    let autoAccepted = false;
    try {
      normalizedServiceSelections = normalizeAppointmentServiceSelections(serviceSelections, serviceSelection);
      rentalDetails = normalizeAppointmentRentalDetails(req.body.rentalDetails);
      try {
        const companyQuery = Company.findById(companyId);
        paymentCompany = companyQuery && typeof companyQuery.select === 'function'
          ? await companyQuery.select('services paymentAccounts bookingSettings')
          : await companyQuery;
      } catch (companyLookupError) {
        if (paymentMethod) throw companyLookupError;
        paymentCompany = null;
      }
      if (!paymentCompany && paymentMethod) return res.status(404).json({ error: 'Company not found' });
      const bookingSettings = paymentCompany?.bookingSettings;
      const enforceSlot = Boolean(bookingSettings?.enabled) && !rentalDetails && !req.body.marketplaceListingId;
      if (enforceSlot) {
        const startDate = new Date(date);
        if (!date || Number.isNaN(startDate.getTime()) || startDate.getTime() <= Date.now()) {
          return res.status(400).json({ error: 'Choisissez un créneau disponible.' });
        }
        const rangeStart = new Date(startDate.getTime() - 2 * 86400000).toISOString();
        const rangeEnd = new Date(startDate.getTime() + 2 * 86400000).toISOString();
        const [existingAppointments, activeHolds] = await Promise.all([
          Appointment.find({ companyId, status: { $in: ['pending', 'accepted'] }, date: { $gte: rangeStart, $lte: rangeEnd } })
            .select('_id date status').lean(),
          AppointmentHold.find({ companyId, expiresAt: { $gt: new Date() } })
            .select('_id userId startAt expiresAt').lean(),
        ]);
        // The client's own hold must not block their own booking.
        const otherHolds = activeHolds.filter((hold) => String(hold.userId) !== String(senderId));
        const bookable = isSlotBookable({
          settings: bookingSettings,
          startAt: startDate,
          appointments: existingAppointments,
          holds: otherHolds,
        });
        if (!bookable.ok) {
          return res.status(409).json({ error: bookable.reason });
        }
        if (req.body.holdId) {
          bookingHold = await AppointmentHold.findOne({
            _id: req.body.holdId,
            companyId,
            userId: senderId,
            startAt: startDate,
            expiresAt: { $gt: new Date() },
          });
          if (!bookingHold) {
            return res.status(409).json({ error: 'Le créneau réservé a expiré. Choisissez un autre créneau.' });
          }
        } else {
          const foreignHold = otherHolds.find((hold) => new Date(hold.startAt).getTime() === startDate.getTime());
          if (foreignHold) {
            return res.status(409).json({ error: 'Ce créneau est en cours de réservation par un autre client.' });
          }
          // Take a short atomic lock on this exact slot so two simultaneous requests cannot both win.
          await AppointmentHold.deleteMany({ companyId, startAt: startDate, expiresAt: { $lte: new Date() } }).catch(() => null);
          try {
            bookingHold = await AppointmentHold.create({
              companyId,
              userId: senderId,
              startAt: startDate,
              expiresAt: new Date(Date.now() + 2 * 60 * 1000),
            });
            slotLockAcquired = true;
          } catch (lockError) {
            if (lockError?.code !== 11000) throw lockError;
            const ownHold = await AppointmentHold.findOne({
              companyId,
              userId: senderId,
              startAt: startDate,
              expiresAt: { $gt: new Date() },
            });
            if (!ownHold) {
              return res.status(409).json({ error: 'Ce créneau est en cours de réservation par un autre client.' });
            }
            bookingHold = ownHold;
            slotLockAcquired = true;
          }
        }
        autoAccepted = Boolean(bookingSettings.autoAccept && !paymentMethod);
      }
      if (paymentMethod || bookingSettings?.deposit?.enabled) {
        if (paymentMethod && !['stripe', 'paypal'].includes(paymentMethod)) {
          return res.status(400).json({ error: 'Le mode de paiement en ligne est invalide.' });
        }
        const priced = priceAppointmentServiceSelections(normalizedServiceSelections, paymentCompany.services || [], rentalDetails?.rentalDays || 1);
        normalizedServiceSelections = priced.selections;
        paymentServiceTotalMinor = priced.totalMinor;
        paymentDepositMinor = computeDepositMinor(bookingSettings, paymentServiceTotalMinor);
        if (paymentMethod) {
          paymentTotalMinor = paymentDepositMinor > 0 ? paymentDepositMinor : paymentServiceTotalMinor;
          assertOnlinePaymentReady(paymentMethod, 'USD', paymentCompany);
        }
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
    let appointment;
    try {
      appointment = await Appointment.create({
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
        serviceTotalMinor: paymentServiceTotalMinor,
        depositMinor: paymentDepositMinor,
        currency: 'USD',
      } : (paymentServiceTotalMinor > 0 || paymentDepositMinor > 0 ? {
        ...(paymentServiceTotalMinor > 0 ? { serviceTotalMinor: paymentServiceTotalMinor } : {}),
        ...(paymentDepositMinor > 0 ? { depositMinor: paymentDepositMinor } : {}),
        currency: 'USD',
      } : {})),
      status: autoAccepted ? 'accepted' : 'pending',
      type: 'appointment', // 🔥 FIX IMPORTANT
      });
    } catch (createError) {
      if (slotLockAcquired && bookingHold?._id) {
        await AppointmentHold.deleteOne({ _id: bookingHold._id }).catch(() => null);
      }
      throw createError;
    }

    if (bookingHold || (paymentCompany?.bookingSettings?.enabled && !rentalDetails && !req.body.marketplaceListingId)) {
      await AppointmentHold.deleteMany({ companyId, startAt: new Date(date) }).catch(() => null);
    }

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