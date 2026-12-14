const express = require('express');
const mongoose = require('mongoose');
const crypto = require('crypto');
const router = express.Router();

const Appointment = require('../models/Appointment');
const Company = require('../models/company');
const MarketplaceListing = require('../models/MarketplaceListing');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const { notificationEngine } = require('../services/notificationEngine');
const {
  buildAppointmentStatusUpdateCopy,
  getUserNotificationLanguage,
} = require('../utils/notificationLocalization');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const { hasPermission, resolveCompanyAccess } = require('../services/rbacService');
const { logAuditEvent } = require('../services/auditLogService');
const { captureOnlinePayment, getPublicPaymentOptions, recordCapturedAppointment, voidOnlinePayment } = require('../services/onlinePaymentService');
const { businessEventEngine } = require('../services/businessEventEngine');
const { buildAppointmentCancelledEvent, buildReviewCreatedEvent } = require('../services/businessEventPayloads');

const {
  createAppointment,
} = require('../controllers/appointmentController');

async function getCurrentMongoUser(req) {
  if (!req.user?.uid) return null;
  return User.findOne({ firebaseUid: req.user.uid });
}

router.get('/public/company/:companyId/payment-options', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const company = await Company.findById(req.params.companyId).select('paymentAccounts');
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });
    return res.json({ success: true, paymentOptions: getPublicPaymentOptions(company) });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les moyens de paiement.' });
  }
});

function summarizeAppreciations(appreciations = []) {
  const total = appreciations.length;
  const likes = appreciations.filter((a) => a.liked === true).length;
  const dislikes = appreciations.filter((a) => a.liked === false).length;
  const ratings = appreciations
    .map((a) => (typeof a.rating === 'number' ? a.rating : null))
    .filter((v) => v !== null);

  const averageRating = ratings.length
    ? Number((ratings.reduce((sum, v) => sum + v, 0) / ratings.length).toFixed(2))
    : null;

  return {
    total,
    likes,
    dislikes,
    averageRating,
  };
}

router.get('/:id/appreciations', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const appointment = await Appointment.findById(req.params.id)
      .populate('senderId', 'name email')
      .populate('receiverId', 'name email');

    if (!appointment) {
      return res.status(404).json({ error: 'Appointment not found' });
    }

    const senderId = String(appointment.senderId?._id || appointment.senderId);
    const receiverId = String(appointment.receiverId?._id || appointment.receiverId);
    const currentUserId = String(currentUser._id);
    const isParticipant = currentUserId === senderId || currentUserId === receiverId;

    if (!isParticipant) {
      const access = await resolveCompanyAccess({
        firebaseUid: req.user?.uid,
        companyId: appointment.companyId,
        permission: 'analytics:read',
      });
      if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    }

    const appreciations = await AppointmentAppreciation.find({ appointmentId: appointment._id })
      .populate('reviewerId', 'name email avatar')
      .populate('reviewedUserId', 'name email avatar')
      .sort({ createdAt: -1 });

    const mine = isParticipant ? appreciations.find(
      (a) => String(a.reviewerId?._id || a.reviewerId) === currentUserId
    ) || null : null;

    const fromOther = isParticipant ? appreciations.find(
      (a) => String(a.reviewedUserId?._id || a.reviewedUserId) === currentUserId
    ) || null : null;

    return res.json({
      appointmentId: String(appointment._id),
      status: appointment.status,
      mine,
      fromOther,
      summary: summarizeAppreciations(appreciations),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/:id/appreciations', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const appointment = await Appointment.findById(req.params.id)
      .populate('senderId', 'name email')
      .populate('receiverId', 'name email');

    if (!appointment) {
      return res.status(404).json({ error: 'Appointment not found' });
    }

    const senderId = String(appointment.senderId?._id || appointment.senderId);
    const receiverId = String(appointment.receiverId?._id || appointment.receiverId);
    const currentUserId = String(currentUser._id);

    if (currentUserId !== senderId && currentUserId !== receiverId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    if (String(appointment.status || '').toLowerCase() !== 'completed') {
      return res.status(400).json({ error: 'Appreciation is available only after completion' });
    }

    const liked = req.body?.liked;
    if (typeof liked !== 'boolean') {
      return res.status(400).json({ error: 'liked must be a boolean' });
    }

    let rating = null;
    if (req.body?.rating !== undefined && req.body?.rating !== null && req.body?.rating !== '') {
      const parsed = Number(req.body.rating);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5) {
        return res.status(400).json({ error: 'rating must be an integer between 1 and 5' });
      }
      rating = parsed;
    }

    const comment = String(req.body?.comment || '').trim().slice(0, 300);

    const reviewedUserId = currentUserId === senderId ? receiverId : senderId;
    const previousAppreciation = await AppointmentAppreciation.findOne({
      appointmentId: appointment._id,
      reviewerId: currentUser._id,
    }).select('_id').lean();

    const mine = await AppointmentAppreciation.findOneAndUpdate(
      {
        appointmentId: appointment._id,
        reviewerId: currentUser._id,
      },
      {
        appointmentId: appointment._id,
        companyId: appointment.companyId,
        reviewerId: currentUser._id,
        reviewedUserId,
        liked,
        rating,
        comment,
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      }
    )
      .populate('reviewerId', 'name email avatar')
      .populate('reviewedUserId', 'name email avatar');

    if (!previousAppreciation) {
      try {
        await businessEventEngine.publish(buildReviewCreatedEvent(mine));
      } catch (eventError) {
        console.error('REVIEW_CREATED event persistence failed:', eventError?.message || eventError);
      }
    }

    const appreciations = await AppointmentAppreciation.find({ appointmentId: appointment._id })
      .populate('reviewerId', 'name email avatar')
      .populate('reviewedUserId', 'name email avatar')
      .sort({ createdAt: -1 });

    const fromOther = appreciations.find(
      (a) => String(a.reviewedUserId?._id || a.reviewedUserId) === currentUserId
    ) || null;

    return res.status(201).json({
      success: true,
      appointmentId: String(appointment._id),
      mine,
      fromOther,
      summary: summarizeAppreciations(appreciations),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'Appreciation already exists for this user and appointment' });
    }
    return res.status(500).json({ error: err.message });
  }
});

router.patch('/:id/appreciations/:appreciationId/business-response', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id) || !mongoose.Types.ObjectId.isValid(req.params.appreciationId)) {
      return res.status(400).json({ error: 'Identifiant d’avis invalide.' });
    }
    if (typeof req.body?.businessResponse !== 'string') {
      return res.status(400).json({ error: 'La réponse doit être un texte.' });
    }
    const businessResponse = req.body.businessResponse.trim();
    if (businessResponse.length > 500) {
      return res.status(400).json({ error: 'La réponse est limitée à 500 caractères.' });
    }

    const appointment = await Appointment.findById(req.params.id).select('companyId');
    if (!appointment) return res.status(404).json({ error: 'Rendez-vous introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: appointment.companyId,
      permission: 'appointments:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });

    const review = await AppointmentAppreciation.findOne({
      _id: req.params.appreciationId,
      appointmentId: appointment._id,
      companyId: access.company._id,
    }).select('_id reviewerId businessResponse').lean();
    if (!review) return res.status(404).json({ error: 'Avis introuvable.' });

    const wasChanged = String(review.businessResponse || '') !== businessResponse;
    const updated = await AppointmentAppreciation.findByIdAndUpdate(review._id, {
      $set: {
        businessResponse,
        businessRespondedAt: businessResponse ? new Date() : null,
        businessResponderId: businessResponse ? access.user._id : null,
      },
    }, { new: true }).select('_id businessResponse businessRespondedAt').lean();

    if (businessResponse && wasChanged) {
      const digest = crypto.createHash('sha256').update(businessResponse).digest('hex').slice(0, 16);
      try {
        await businessEventEngine.publish({
          eventId: `review:${review._id}:response:${digest}`,
          eventType: 'REVIEW_RESPONDED',
          businessId: access.company._id,
          userId: access.user._id,
          priority: 'normal',
          source: 'appointments.appreciations.response',
          metadata: { reviewId: String(review._id), reviewerId: String(review.reviewerId) },
        });
      } catch (eventError) {
        console.error('REVIEW_RESPONDED event persistence failed:', eventError?.message || eventError);
      }
    }

    return res.json({ success: true, data: updated });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’enregistrer la réponse à cet avis.' });
  }
});

router.post('/', authMiddleware, async (req, res) => {
  const currentUser = await getCurrentMongoUser(req);
  if (!currentUser) {
    return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
  }

  const { companyId } = req.body;
  if (!companyId) {
    return res.status(400).json({ error: 'companyId is required' });
  }

  const company = await Company.findById(companyId);
  if (!company) {
    return res.status(404).json({ error: 'Company not found' });
  }

  if (req.body?.marketplaceListingId) {
    if (!mongoose.Types.ObjectId.isValid(req.body.marketplaceListingId)) return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    const listing = await MarketplaceListing.findOne({ _id: req.body.marketplaceListingId, companyId: company._id, listingType: 'property', status: 'active' }).select('_id').lean();
    if (!listing || !(company.profileValidatedAt || company.setupStatus === 'ready')) return res.status(404).json({ error: 'Cette annonce n’est plus disponible.' });
    const date = new Date(req.body.date);
    if (!req.body.date || Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return res.status(400).json({ error: 'Choisissez une date et une heure futures.' });
    req.body.marketplaceListingId = listing._id;
  }

  if (req.body?.serviceId) {
    const service = company.services.id(String(req.body.serviceId));
    if (!service) return res.status(404).json({ error: 'Service not found for this company' });
    const serviceImages = [
      ...(Array.isArray(service.images) ? service.images : []),
      service.image,
    ].map((image) => String(image || '').trim()).filter(Boolean);
    const selectedImage = String(req.body.selectedServiceImage || '').trim();
    if (selectedImage && !serviceImages.includes(selectedImage)) {
      return res.status(400).json({ error: 'Selected image does not belong to this service' });
    }
    req.body.serviceSelection = {
      serviceId: String(service._id),
      name: String(service.name || ''),
      categoryId: String(service.categoryId || ''),
      price: Number.isFinite(Number(service.price)) ? Number(service.price) : null,
      selectedImage,
    };
  }

  const isOwner = String(company.ownerId) === String(currentUser._id);
  const ownerUser = await User.findById(company.ownerId);

  // Prevent sender spoofing: sender is always the authenticated user.
  req.body.senderId = currentUser._id;
  req.body.companyId = company._id;

  // For non-owners, receiver is the company owner when available.
  // If owner account was deleted (orphan company), fallback to a valid payload receiver.
  if (!isOwner && ownerUser) {
    req.body.receiverId = ownerUser._id;
  } else if (!req.body.receiverId && ownerUser) {
    req.body.receiverId = ownerUser._id;
  }

  if (!req.body.receiverId) {
    return res.status(400).json({ error: 'receiverId is required' });
  }

  const fallbackReceiver = await User.findById(req.body.receiverId);
  if (!fallbackReceiver) {
    return res.status(404).json({
      error: 'Receiver not found. Company owner account may be missing.',
    });
  }

  return createAppointment(req, res);
});

router.get('/company/:companyId', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Invalid company ID' });
    }

    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'appointments:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!access.isOwner && !hasPermission(access.role, 'analytics:read')) {
      return res.status(403).json({ error: 'Analytics permission required' });
    }

    const ownerId = String(access.company.ownerId || '');

    const appointments = await Appointment.find({
      companyId: access.company._id,
      $or: [
        { senderId: ownerId },
        { receiverId: ownerId },
      ],
    })
      .populate('senderId', 'name email')
      .populate('receiverId', 'name email')
      .sort({ createdAt: -1 });

    res.json(appointments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/mine/company/:companyId', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const company = await Company.findById(req.params.companyId);
    if (!company) {
      return res.status(404).json({ error: 'Company not found' });
    }

    const ownerId = String(company.ownerId || '');

    const appointments = await Appointment.find({
      companyId: company._id,
      $or: [
        { senderId: currentUser._id },
        { receiverId: currentUser._id },
      ],
      $and: [
        {
          $or: [
            { senderId: ownerId },
            { receiverId: ownerId },
          ],
        },
      ],
    })
      .populate('senderId', 'name email')
      .populate('receiverId', 'name email')
      .sort({ createdAt: -1 });

    res.json(appointments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const appointment =
      await Appointment.findById(
        req.params.id
      )
        .populate('senderId', 'name email')
        .populate('receiverId', 'name email');

    if (!appointment) {
      return res.status(404).json({
        error: 'Appointment not found',
      });
    }

    const senderId = String(appointment.senderId?._id || appointment.senderId);
    const receiverId = String(appointment.receiverId?._id || appointment.receiverId);
    const isParticipant = senderId === String(currentUser._id) || receiverId === String(currentUser._id);

    if (!isParticipant) {
      const access = await resolveCompanyAccess({
        firebaseUid: req.user?.uid,
        companyId: appointment.companyId,
        permission: 'appointments:read',
      });
      if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    }

    res.json(appointment);

  } catch (e) {
    res.status(500).json({
      error: e.message,
    });
  }
});

router.patch('/:id', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const existing = await Appointment.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({
        error: 'Appointment not found',
      });
    }

    const isParticipant = [existing.senderId, existing.receiverId]
      .some((participantId) => String(participantId) === String(currentUser._id));
    const companyAccess = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: existing.companyId,
      permission: 'appointments:manage',
    });
    const isCompanyManager = !companyAccess.error;

    if (!isParticipant && !isCompanyManager) {
      if (companyAccess.error?.status === 401) {
        return res.status(companyAccess.error.status).json({ error: companyAccess.error.message });
      }
      return res.status(403).json({ error: 'Forbidden' });
    }

    const nextStatus = String(req.body.status || '').toLowerCase();
    const allowedStatuses = ['pending', 'accepted', 'rejected', 'completed', 'cancelled'];
    if (!allowedStatuses.includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    if (existing.paymentMethod && ['accepted', 'rejected'].includes(nextStatus) && companyAccess.error) {
      return res.status(403).json({ error: 'Seul le responsable de l’entreprise peut confirmer ou refuser un rendez-vous avec paiement.' });
    }
    if (existing.paymentStatus === 'paid' && ['rejected', 'cancelled'].includes(nextStatus)) {
      return res.status(409).json({ error: 'Le paiement a déjà été prélevé. Contacte l’entreprise pour gérer une annulation ou un remboursement.' });
    }

    const updatePayload = { status: nextStatus };
    if (nextStatus === 'cancelled' && req.body.cancellationReason) {
      updatePayload.cancellationReason = String(req.body.cancellationReason).trim();
    }

    if (existing.paymentMethod && ['stripe', 'paypal'].includes(existing.paymentMethod)) {
      const company = await Company.findById(existing.companyId).select('paymentAccounts');
      if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });
      if (nextStatus === 'accepted' && existing.paymentStatus !== 'authorized' && existing.paymentStatus !== 'paid') {
        return res.status(409).json({ error: 'Le paiement doit être autorisé avant de confirmer ce rendez-vous.' });
      }
      if (nextStatus === 'accepted' && existing.paymentStatus === 'authorized') {
        const capture = await captureOnlinePayment(existing, company);
        if (capture.amountMinor !== existing.totalMinor) {
          return res.status(409).json({ error: 'Le montant capturé ne correspond pas au rendez-vous.' });
        }
        await recordCapturedAppointment({
          appointmentId: existing._id, companyId: existing.companyId, provider: existing.paymentMethod,
          transactionId: capture.transactionId, amountMinor: capture.amountMinor, currency: existing.currency,
        });
        updatePayload.paymentStatus = 'paid';
        updatePayload.paidMinor = existing.totalMinor;
      } else if (['rejected', 'cancelled'].includes(nextStatus) && existing.paymentStatus === 'authorized') {
        await voidOnlinePayment(existing, company);
        updatePayload.paymentStatus = 'voided';
      } else if (['rejected', 'cancelled'].includes(nextStatus) && existing.paymentStatus === 'unpaid') {
        updatePayload.paymentStatus = 'voided';
      }
    }

    const appointment =
      await Appointment.findByIdAndUpdate(
        req.params.id,
        updatePayload,
        {
          new: true,
        }
      );

    const statusChanged = String(existing.status || '') !== nextStatus;
    if (statusChanged) {
      await logAuditEvent(req, {
        companyId: existing.companyId,
        actorId: currentUser._id,
        action: 'appointment.update',
        entityType: 'appointment',
        entityId: existing._id,
        changedFields: [
          'status',
          ...(updatePayload.cancellationReason ? ['cancellationReason'] : []),
          ...(updatePayload.paymentStatus ? ['paymentStatus'] : []),
        ],
      });
    }
    if (statusChanged && nextStatus === 'cancelled') {
      try {
        await businessEventEngine.publish(buildAppointmentCancelledEvent(existing, currentUser._id));
      } catch (eventError) {
        console.error('APPOINTMENT_CANCELLED event persistence failed:', eventError?.message || eventError);
      }
    }
    if (statusChanged) {
      const companyOwnerId = String(companyAccess.company?.ownerId || '');
      const targetUserId = isCompanyManager
        ? (String(existing.senderId) === companyOwnerId ? existing.receiverId : existing.senderId)
        : (String(existing.senderId) === String(currentUser._id) ? existing.receiverId : existing.senderId);

      const targetUser = await User.findById(targetUserId);
      if (targetUser) {
        const language = getUserNotificationLanguage(targetUser);
        const { title, message } = buildAppointmentStatusUpdateCopy(
          language,
          currentUser.name || 'Utilisateur',
          nextStatus
        );
        const previousVersion = existing.updatedAt instanceof Date && !Number.isNaN(existing.updatedAt.getTime())
          ? existing.updatedAt.getTime()
          : null;

        try {
          await notificationEngine.notify({
          receiver: targetUser,
          notification: {
            companyId: existing.companyId,
            appointmentId: existing._id,
            senderId: currentUser._id,
            title,
            message,
            type: 'appointment',
            status: nextStatus,
            date: existing.date || null,
            read: false,
            ...(previousVersion !== null ? {
              idempotencyKey: `appointment:${existing._id}:transition:${existing.status}:${nextStatus}:${previousVersion}`,
            } : {}),
          },
          data: {
            appointmentId: String(existing._id),
            companyId: String(existing.companyId),
            status: nextStatus,
            senderId: String(currentUser._id),
            senderName: currentUser.name || 'Utilisateur',
          },
          pushOptions: { tokens: extractAllPushTokens(targetUser) },
          });
        } catch (notificationError) {
          console.error('Appointment status notification failed:', notificationError?.message || notificationError);
        }
      }
    }

    res.json(appointment);

  } catch (e) {
    res.status(500).json({
      error: e.message,
    });
  }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const existing = await Appointment.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Appointment not found' });
    }

    const isParticipant = [existing.senderId, existing.receiverId]
      .some((participantId) => String(participantId) === String(currentUser._id));
    const companyAccess = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: existing.companyId,
      permission: 'appointments:manage',
    });
    if (!isParticipant && companyAccess.error) {
      if (companyAccess.error.status === 401) {
        return res.status(companyAccess.error.status).json({ error: companyAccess.error.message });
      }
      return res.status(403).json({ error: 'Forbidden' });
    }

    const status = String(existing.status || '').toLowerCase();
    const deletableStatuses = ['completed', 'cancelled', 'rejected'];
    if (!deletableStatuses.includes(status)) {
      return res.status(400).json({
        error: 'Only completed or cancelled appointments can be deleted',
      });
    }

    await Appointment.deleteOne({ _id: existing._id });
    await logAuditEvent(req, {
      companyId: existing.companyId,
      actorId: currentUser._id,
      action: 'appointment.delete',
      entityType: 'appointment',
      entityId: existing._id,
    });

    return res.json({
      success: true,
      deletedId: String(existing._id),
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

module.exports = router;