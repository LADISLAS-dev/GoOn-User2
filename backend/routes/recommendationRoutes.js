const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const { createRecommendationService } = require('../services/recommendationService');
const { createNearbyBusinessService } = require('../services/nearbyBusinessService');
const { normalizeCompanyLocationFields } = require('../services/companyDiscoveryService');

const router = express.Router();
const recommendationService = createRecommendationService();
const nearbyBusinessService = createNearbyBusinessService();

router.get('/nearby-regions', authMiddleware, async (req, res) => {
  try {
    const data = await nearbyBusinessService.getNearbyBusinessRegions(req.user.uid);
    return res.json({ success: true, data });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    return res.status(status).json({ error: 'Impossible de charger les zones de proximite.' });
  }
});

router.post('/nearby-check', authMiddleware, async (req, res) => {
  try {
    const { latitude, longitude, businessId } = req.body || {};
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      return res.status(400).json({ error: 'Latitude et longitude doivent etre numeriques.' });
    }
    if (businessId !== undefined && (typeof businessId !== 'string' || !mongoose.Types.ObjectId.isValid(businessId))) {
      return res.status(400).json({ error: 'Identifiant de commerce invalide.' });
    }
    const data = await nearbyBusinessService.checkNearbyBusinesses(req.user.uid, { latitude, longitude, businessId });
    return res.json({ success: true, data });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    return res.status(status).json({ error: 'Impossible de verifier les commerces a proximite.' });
  }
});

router.post('/category-search', authMiddleware, async (req, res) => {
  try {
    const categoryId = String(req.body?.categoryId || '').trim();
    if (!/^[a-z0-9_-]{1,36}$/i.test(categoryId)) {
      return res.status(400).json({ error: 'Identifiant de catégorie invalide.' });
    }
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    const dayKey = new Date().toISOString().slice(0, 10);
    await require('../services/businessEventEngine').businessEventEngine.publish({
      eventId: `category-search:${user._id}:${categoryId}:${dayKey}`,
      eventType: 'CATEGORY_SEARCHED',
      userId: user._id,
      priority: 'low',
      source: 'recommendations.category-search',
      metadata: { categoryId },
    });
    return res.status(202).json({ success: true, recorded: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’enregistrer cette recherche.' });
  }
});

router.get('/businesses', authMiddleware, async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 10;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20) {
      return res.status(400).json({ error: 'Le nombre de recommandations doit être compris entre 1 et 20.' });
    }
    const hasLatitude = req.query.latitude !== undefined;
    const hasLongitude = req.query.longitude !== undefined;
    if (hasLatitude !== hasLongitude) return res.status(400).json({ error: 'Latitude et longitude doivent être fournies ensemble.' });
    let coordinates = {};
    if (hasLatitude) {
      const latitude = Number(req.query.latitude);
      const longitude = Number(req.query.longitude);
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
        return res.status(400).json({ error: 'Coordonnées invalides.' });
      }
      coordinates = { latitude, longitude };
    }
    const areaContext = req.query.respectServiceArea === 'true'
      ? { ...normalizeCompanyLocationFields(req.query), respectServiceArea: true }
      : {};
    const data = await recommendationService.getBusinessRecommendations(req.user.uid, { limit, ...coordinates, ...areaContext });
    return res.json({ success: true, data });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    return res.status(status).json({ error: 'Impossible de charger les recommandations.' });
  }
});

module.exports = router;
