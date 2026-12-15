const express = require('express');
const HeaderDecoration = require('../models/HeaderDecoration');
const { activeHeaderDecorationFilter, serializeHeaderDecoration } = require('../services/headerDecorationService');

const router = express.Router();

// Public: the app asks for the decoration to show in the home header at the current time.
router.get('/active', async (_req, res) => {
  try {
    const now = new Date();
    const decoration = await HeaderDecoration.findOne(activeHeaderDecorationFilter(now))
      .sort({ sortOrder: 1, updatedAt: -1, _id: -1 })
      .lean();
    return res.json({ success: true, data: decoration ? serializeHeaderDecoration(decoration) : null });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger la décoration de l’accueil.' });
  }
});

module.exports = router;
