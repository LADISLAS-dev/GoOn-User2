const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const { hasPermission, resolveCompanyAccess } = require('../services/rbacService');
const Company = require('../models/company');
const Appointment = require('../models/Appointment');
const AppointmentHold = require('../models/AppointmentHold');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const SalesOrder = require('../models/SalesOrder');
const Product = require('../models/Product');
const { normalizeBusinessConversation } = require('../services/businessAssistantService');
const { buildPublicAssistantContext } = require('../services/publicAssistantKnowledgeService');
const {
  addDaysToDateKey,
  formatDateKey,
  getAvailabilityDays,
  normalizeBookingSettings,
} = require('../services/appointmentAvailabilityService');
const {
  generateBookingAssistantReply,
  generateReviewReply,
  generateWeeklyCampaignPlan,
  rankCompaniesByText,
  rankCompaniesSemantically,
  selectOpenSlots,
  suggestPricingAndHours,
  summarizeRequests,
  translateTextsWithAi,
} = require('../services/aiBusinessSuiteService');

const router = express.Router();
const requestWindows = new Map();
const RATE_LIMIT = 12;
const RATE_WINDOW_MS = 60 * 1000;
const MAX_SEMANTIC_CANDIDATES = 120;

function allowAiRequest(key) {
  const now = Date.now();
  const window = requestWindows.get(key);
  if (!window || now - window.startedAt >= RATE_WINDOW_MS) {
    if (requestWindows.size >= 5000 && !requestWindows.has(key)) {
      requestWindows.delete(requestWindows.keys().next().value);
    }
    requestWindows.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (window.count >= RATE_LIMIT) return false;
  window.count += 1;
  return true;
}

function normalizeLanguage(value, fallback = 'fr') {
  const raw = String(value || '').trim().toLowerCase();
  return /^[a-z]{2,3}$/.test(raw) ? raw : fallback;
}

function sendError(res, error, fallbackMessage) {
  const status = Number.isInteger(error?.status) ? error.status : 502;
  return res.status(status).json({ error: error?.message || fallbackMessage });
}

function rateLimited(res) {
  return res.status(429).json({ error: 'Trop de demandes IA. Réessayez dans une minute.' });
}

async function resolveCompany(req, res, companyId, permission, { ownerOnly = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const access = await resolveCompanyAccess({
    firebaseUid: req.user?.uid,
    companyId,
    permission,
  });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  if (ownerOnly && !access.isOwner) {
    res.status(403).json({ error: 'Seul le propriétaire peut utiliser cet outil IA.' });
    return null;
  }
  return access;
}

function publicCompanySummary(company, score) {
  return {
    _id: company._id,
    name: company.name || '',
    description: company.description || '',
    location: company.location || '',
    city: company.city || '',
    logo: company.logo || '',
    score,
  };
}

// 1. Draft reply to a customer review. Nothing is published: the owner copies or edits it.
router.post('/companies/:companyId/reviews/reply', authMiddleware, async (req, res) => {
  try {
    const access = await resolveCompany(req, res, req.params.companyId, 'appointments:manage');
    if (!access) return;
    if (!allowAiRequest(`user:${req.user.uid}`)) return rateLimited(res);

    const reviewId = String(req.body?.reviewId || '').trim();
    if (!mongoose.Types.ObjectId.isValid(reviewId)) {
      return res.status(400).json({ error: 'Identifiant d’avis invalide.' });
    }
    const review = await AppointmentAppreciation.findOne({
      _id: reviewId,
      companyId: access.company._id,
      hiddenAt: null,
    }).select('_id rating comment liked').lean();
    if (!review) return res.status(404).json({ error: 'Avis introuvable.' });
    if (!String(review.comment || '').trim() && review.rating === null) {
      return res.status(400).json({ error: 'Cet avis ne contient pas de contenu à commenter.' });
    }

    const data = await generateReviewReply({
      company: access.company,
      review,
      language: normalizeLanguage(req.body?.language),
      instruction: typeof req.body?.instruction === 'string' ? req.body.instruction.slice(0, 200) : '',
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de proposer une réponse à cet avis.');
  }
});

// 2. Short summaries of pending bookings and orders.
router.get('/companies/:companyId/requests/summary', authMiddleware, async (req, res) => {
  try {
    const access = await resolveCompany(req, res, req.params.companyId, 'appointments:read');
    if (!access) return;
    if (!allowAiRequest(`user:${req.user.uid}`)) return rateLimited(res);

    const companyId = access.company._id;
    const ownerId = String(access.company.ownerId || '');
    const canReadOrders = access.isOwner || hasPermission(access.role, 'orders:read');
    const [appointments, orders] = await Promise.all([
      Appointment.find({ companyId, status: 'pending' })
        .select('senderId receiverId date message serviceSelection serviceSelections totalMinor currency createdAt status')
        .populate('senderId', 'name')
        .populate('receiverId', 'name')
        .sort({ createdAt: -1 })
        .limit(8)
        .lean(),
      canReadOrders
        ? SalesOrder.find({ companyId, status: { $in: ['confirmed', 'ready'] } })
          .select('orderNumber status paymentStatus totalMinor currency customer lines createdAt')
          .sort({ createdAt: -1 })
          .limit(6)
          .lean()
        : Promise.resolve([]),
    ]);

    const sources = [
      ...appointments.map((appointment) => {
        const senderId = String(appointment.senderId?._id || appointment.senderId || '');
        const client = senderId === ownerId
          ? appointment.receiverId?.name || ''
          : appointment.senderId?.name || '';
        const serviceNames = [
          ...(Array.isArray(appointment.serviceSelections) ? appointment.serviceSelections : []),
          appointment.serviceSelection,
        ]
          .filter(Boolean)
          .map((item) => String(item?.name || item?.serviceName || item?.service || '').trim())
          .filter(Boolean);
        return {
          id: String(appointment._id),
          kind: 'appointment',
          title: serviceNames.join(', ') || String(appointment.message || '').slice(0, 120) || 'Rendez-vous',
          client: client || '',
          status: appointment.status || 'pending',
          date: appointment.date || null,
          amount: Number(appointment.totalMinor) > 0
            ? { value: Number(appointment.totalMinor) / 100, currency: String(appointment.currency || 'USD') }
            : null,
          details: String(appointment.message || '').slice(0, 200),
        };
      }),
      ...orders.map((order) => ({
        id: String(order._id),
        kind: 'order',
        title: `Commande ${order.orderNumber || ''}`.trim(),
        client: order.customer?.name || '',
        status: order.status || '',
        paymentStatus: order.paymentStatus || '',
        date: order.createdAt || null,
        amount: { value: Number(order.totalMinor || 0) / 100, currency: String(order.currency || 'USD') },
        details: (Array.isArray(order.lines) ? order.lines : [])
          .slice(0, 4)
          .map((line) => `${line.productName || ''} x${line.quantity || 0}`)
          .join(', '),
      })),
    ];

    const data = sources.length
      ? await summarizeRequests({
        company: { name: access.company.name },
        sources,
        language: normalizeLanguage(req.query.language),
      })
      : { items: [] };

    return res.json({
      success: true,
      data: {
        generatedAt: new Date().toISOString(),
        totalAppointments: appointments.length,
        totalOrders: orders.length,
        items: data.items,
      },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de résumer les demandes en attente.');
  }
});

// 3. Draft price list and opening hours suggestions.
router.post('/companies/:companyId/suggestions', authMiddleware, async (req, res) => {
  try {
    const access = await resolveCompany(req, res, req.params.companyId, 'analytics:read');
    if (!access) return;
    if (!allowAiRequest(`user:${req.user.uid}`)) return rateLimited(res);

    const company = await Company.findById(access.company._id)
      .select('name description location categoryId categoryIds businessTypeId services currency')
      .lean();
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });

    const data = await suggestPricingAndHours({
      company,
      language: normalizeLanguage(req.body?.language),
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de proposer des prix et des horaires.');
  }
});

// 4. Translate short texts (any signed-in user).
router.post('/translate', authMiddleware, async (req, res) => {
  try {
    if (!allowAiRequest(`user:${req.user.uid}`)) return rateLimited(res);
    const targetLanguage = normalizeLanguage(req.body?.targetLanguage, '');
    if (!targetLanguage) return res.status(400).json({ error: 'Langue cible invalide.' });
    const texts = Array.isArray(req.body?.texts) ? req.body.texts.map((text) => String(text ?? '')) : null;
    if (!texts || !texts.length) {
      return res.status(400).json({ error: 'Envoyez au moins un texte à traduire.' });
    }

    const data = await translateTextsWithAi({
      texts,
      targetLanguage,
      language: normalizeLanguage(req.body?.language),
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de traduire ce contenu.');
  }
});

// 5. Three campaign ideas for the coming week.
router.post('/companies/:companyId/marketing/weekly-plan', authMiddleware, async (req, res) => {
  try {
    const access = await resolveCompany(req, res, req.params.companyId, 'analytics:read', { ownerOnly: true });
    if (!access) return;
    if (!allowAiRequest(`user:${req.user.uid}`)) return rateLimited(res);

    const companyId = access.company._id;
    const since = new Date(Date.now() - (30 * 24 * 60 * 60 * 1000));
    const [company, pendingAppointments, completedAppointments30Days, orders30Days] = await Promise.all([
      Company.findById(companyId)
        .select('name description location services')
        .lean(),
      Appointment.countDocuments({ companyId, status: 'pending' }),
      Appointment.countDocuments({ companyId, status: 'completed', createdAt: { $gte: since } }),
      SalesOrder.countDocuments({ companyId, status: { $ne: 'cancelled' }, createdAt: { $gte: since } }),
    ]);
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });

    const data = await generateWeeklyCampaignPlan({
      company,
      snapshot: { pendingAppointments, completedAppointments30Days, orders30Days },
      language: normalizeLanguage(req.body?.language),
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer les idées de campagne.');
  }
});

// 6. Semantic business search with NVIDIA embeddings, keyword fallback.
router.post('/search/semantic', authMiddleware, async (req, res) => {
  try {
    if (!allowAiRequest(`user:${req.user.uid}`)) return rateLimited(res);
    const query = String(req.body?.query || '').trim().slice(0, 200);
    if (query.length < 2) return res.status(400).json({ error: 'Tapez au moins 2 caractères.' });
    const limit = Math.min(Math.max(Number(req.body?.limit) || 8, 1), 20);

    const companies = await Company.find({
      $or: [
        { setupStatus: 'ready' },
        { profileValidatedAt: { $type: 'date' } },
      ],
    })
      .select('_id name description location city logo services.name services.description categoryId categoryIds businessTypeId')
      .sort({ createdAt: -1, _id: -1 })
      .limit(MAX_SEMANTIC_CANDIDATES)
      .lean();

    if (!companies.length) return res.json({ success: true, data: { mode: 'semantic', data: [] } });

    try {
      const ranked = await rankCompaniesSemantically({ query, companies, limit });
      return res.json({
        success: true,
        data: { mode: 'semantic', data: ranked.map((row) => publicCompanySummary(row.company, row.score)) },
      });
    } catch (embeddingError) {
      const ranked = rankCompaniesByText(query, companies, limit);
      return res.json({
        success: true,
        data: { mode: 'keyword', data: ranked.map((row) => publicCompanySummary(row.company, row.score)) },
      });
    }
  } catch (error) {
    return sendError(res, error, 'La recherche intelligente a échoué.');
  }
});

// 7. Public booking assistant: answers with real open slots only.
router.post('/public/companies/:companyId/booking-assistant', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    let messages;
    try {
      messages = normalizeBusinessConversation(req.body?.messages);
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
    const requester = req.ip || req.socket?.remoteAddress || 'unknown';
    if (!allowAiRequest(`booking:${req.params.companyId}:${requester}`)) return rateLimited(res);

    const company = await Company.findOne({
      _id: req.params.companyId,
      $or: [
        { setupStatus: 'ready' },
        { profileValidatedAt: { $type: 'date' } },
      ],
    })
      .select('name description location neighborhood city state country openingHours phone email website services bookingSettings')
      .lean();
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });

    const settings = normalizeBookingSettings(company.bookingSettings);
    let slots = [];
    if (settings.enabled) {
      const now = new Date();
      const timeZone = settings.timezone;
      const todayKey = formatDateKey(now, timeZone);
      const days = 10;
      const rangeStart = new Date(`${addDaysToDateKey(todayKey, -1)}T00:00:00Z`).toISOString();
      const rangeEnd = new Date(`${addDaysToDateKey(todayKey, days + 2)}T00:00:00Z`).toISOString();
      const [appointments, holds] = await Promise.all([
        Appointment.find({
          companyId: company._id,
          status: { $in: ['pending', 'accepted'] },
          date: { $gte: rangeStart, $lte: rangeEnd },
        }).select('_id date status').lean(),
        AppointmentHold.find({ companyId: company._id, expiresAt: { $gt: now } })
          .select('_id userId startAt expiresAt').lean(),
      ]);
      const availabilityDays = getAvailabilityDays({ settings, from: todayKey, days, now, appointments, holds });
      slots = selectOpenSlots(availabilityDays, 12);
    }

    const services = (Array.isArray(company.services) ? company.services : [])
      .slice(0, 12)
      .map((service) => ({
        name: service?.name || '',
        description: service?.description || '',
        price: service?.price ?? null,
      }))
      .filter((service) => service.name);

    const [products, recentReviews, ratingRows] = await Promise.all([
      Product.find({ companyId: company._id, status: 'active', isAvailable: { $ne: false } })
        .select('name description category priceMinor currency')
        .sort({ isFeatured: -1, name: 1 })
        .limit(10)
        .lean(),
      AppointmentAppreciation.find({ companyId: company._id, comment: { $exists: true, $ne: '' } })
        .select('rating comment businessResponse')
        .sort({ createdAt: -1 })
        .limit(4)
        .lean(),
      AppointmentAppreciation.aggregate([
        { $match: { companyId: company._id } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            likes: { $sum: { $cond: [{ $eq: ['$liked', true] }, 1, 0] } },
            ratingsSum: { $sum: { $cond: [{ $gt: ['$rating', 0] }, '$rating', 0] } },
            ratingsCount: { $sum: { $cond: [{ $gt: ['$rating', 0] }, 1, 0] } },
          },
        },
      ]),
    ]);
    const ratingRow = ratingRows?.[0];
    const assistantContext = buildPublicAssistantContext({
      company,
      products,
      reviews: recentReviews,
      ratingSummary: {
        total: ratingRow?.total || 0,
        likes: ratingRow?.likes || 0,
        averageRating: ratingRow?.ratingsCount > 0
          ? Number((ratingRow.ratingsSum / ratingRow.ratingsCount).toFixed(2))
          : null,
      },
      slots,
    });

    const data = await generateBookingAssistantReply({
      company,
      services,
      slots,
      messages,
      language: normalizeLanguage(req.body?.language),
      extraContext: assistantContext,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de répondre pour le moment.');
  }
});

module.exports = router;
