const express = require('express');
const mongoose = require('mongoose');
const BusinessActivityFeedEntry = require('../models/BusinessActivityFeedEntry');
const BusinessEvent = require('../models/BusinessEvent');
const Company = require('../models/company');
const authMiddleware = require('../middleware/authMiddleware');
const { hasPermission, resolveCompanyAccess } = require('../services/rbacService');
const { normalizePagination } = require('../services/customerService');
const { buildBusinessTimelineEntry } = require('../services/businessTimelineService');
const { createBusinessAnalyticsService } = require('../services/businessAnalyticsService');
const { createBusinessDiscoveryFeedService } = require('../services/businessDiscoveryFeedService');
const { normalizeCompanyLocationFields } = require('../services/companyDiscoveryService');

const businessAnalyticsService = createBusinessAnalyticsService();
const businessDiscoveryFeedService = createBusinessDiscoveryFeedService();

const router = express.Router();

function parseCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    const eventAt = new Date(parsed.eventAt);
    if (!mongoose.Types.ObjectId.isValid(parsed.id) || Number.isNaN(eventAt.getTime())) return null;
    return { id: new mongoose.Types.ObjectId(parsed.id), eventAt };
  } catch (_) {
    return null;
  }
}

router.get('/feed/personalized', authMiddleware, async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(50, Math.round(Number(req.query.limit) || 20)));
    const hasLatitude = req.query.latitude !== undefined;
    const hasLongitude = req.query.longitude !== undefined;
    if (hasLatitude !== hasLongitude) return res.status(400).json({ error: 'Latitude et longitude doivent etre fournies ensemble.' });
    const coordinates = hasLatitude ? { latitude: Number(req.query.latitude), longitude: Number(req.query.longitude) } : {};
    if (hasLatitude && (!Number.isFinite(coordinates.latitude) || coordinates.latitude < -90 || coordinates.latitude > 90
      || !Number.isFinite(coordinates.longitude) || coordinates.longitude < -180 || coordinates.longitude > 180)) {
      return res.status(400).json({ error: 'Coordonnées invalides.' });
    }
    const areaContext = req.query.respectServiceArea === 'true'
      ? { ...normalizeCompanyLocationFields(req.query), respectServiceArea: true }
      : {};
    const data = await businessDiscoveryFeedService.getPersonalizedFeed(req.user.uid, { limit, ...coordinates, ...areaContext });
    return res.json({ success: true, data });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    return res.status(status).json({ error: 'Impossible de charger votre fil de decouverte.' });
  }
});

router.get('/companies/:companyId', async (req, res) => {
  try {
    const { companyId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const company = await Company.findById(companyId).select('setupStatus profileValidatedAt').lean();
    if (!company || !(company.setupStatus === 'ready' || company.profileValidatedAt)) {
      return res.status(404).json({ error: 'Entreprise introuvable.' });
    }

    const limit = Math.max(1, Math.min(30, Math.round(Number(req.query.limit) || 10)));
    const cursorValue = req.query.cursor ? parseCursor(req.query.cursor) : null;
    if (req.query.cursor && !cursorValue) return res.status(400).json({ error: 'Curseur de pagination invalide.' });

    const now = new Date();
    const filter = {
      companyId,
      active: true,
      visibleFrom: { $lte: now },
      $and: [{ $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }],
    };
    if (cursorValue) {
      filter.$and.push({
        $or: [
          { eventAt: { $lt: cursorValue.eventAt } },
          { eventAt: cursorValue.eventAt, _id: { $lt: cursorValue.id } },
        ],
      });
    }

    const rows = await BusinessActivityFeedEntry.find(filter)
      .sort({ eventAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const last = data[data.length - 1];
    const nextCursor = hasMore && last
      ? Buffer.from(JSON.stringify({ eventAt: last.eventAt, id: String(last._id) })).toString('base64url')
      : null;

    return res.json({ success: true, data, nextCursor });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger le fil d’actualité.' });
  }
});

router.get('/companies/:companyId/timeline', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'audit:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });

    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = { businessId: access.company._id };
    const [events, total] = await Promise.all([
      BusinessEvent.find(filter)
        .select('eventId eventType occurredAt createdAt userId metadata')
        .populate('userId', 'name')
        .sort({ occurredAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      BusinessEvent.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      data: events.map(buildBusinessTimelineEntry).filter(Boolean),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger la chronologie métier.' });
  }
});

router.get('/companies/:companyId/analytics/events', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'analytics:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });

    const days = Number(req.query.days) || 90;
    if (!Number.isSafeInteger(days) || days < 1 || days > 365) {
      return res.status(400).json({ error: 'La période doit être comprise entre 1 et 365 jours.' });
    }
    const includeSales = access.isOwner || hasPermission(access.role, 'orders:read');
    const data = await businessAnalyticsService.getCompanyEventAnalytics(access.company._id, { days, includeSales });
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les statistiques événementielles.' });
  }
});

router.get('/companies/:companyId/analytics/products', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'analytics:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });

    const days = Number(req.query.days) || 90;
    if (!Number.isSafeInteger(days) || days < 1 || days > 365) {
      return res.status(400).json({ error: 'La période doit être comprise entre 1 et 365 jours.' });
    }
    const includeSales = Boolean(access.isOwner || hasPermission(access.role, 'orders:read'));
    const data = await businessAnalyticsService.getCompanyProductAnalytics(access.company._id, { days, includeSales });
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les statistiques produits.' });
  }
});

router.get('/companies/:companyId/analytics/services', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'analytics:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });

    const days = Number(req.query.days) || 90;
    if (!Number.isSafeInteger(days) || days < 1 || days > 365) {
      return res.status(400).json({ error: 'La période doit être comprise entre 1 et 365 jours.' });
    }
    const data = await businessAnalyticsService.getCompanyServiceAnalytics(access.company._id, { days });
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les statistiques services.' });
  }
});

module.exports = router;