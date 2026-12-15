const express = require('express');
const router = express.Router();

const Banner = require('../models/Banner');
const User = require('../models/User');
const PublicationView = require('../models/PublicationView');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const { mediaUpload } = require('../middleware/upload');
const { storeUploadedFile } = require('../services/mediaService');

const sanitizeBg = (bg) => {
  if (!Array.isArray(bg)) return undefined;
  const clean = bg
    .map((c) => String(c || '').trim())
    .filter(Boolean)
    .slice(0, 2);
  return clean.length >= 2 ? clean : undefined;
};

const MIN_BANNER_DURATION_DAYS = 1;
const MAX_BANNER_DURATION_DAYS = 90;
const DEFAULT_BANNER_DURATION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const sanitizeDurationDays = (value) => {
  if (value !== undefined && value !== null && String(value).trim() !== '') {
    const days = Number(value);
    if (Number.isFinite(days)) {
      return Math.min(MAX_BANNER_DURATION_DAYS, Math.max(MIN_BANNER_DURATION_DAYS, Math.round(days)));
    }
  }
  return DEFAULT_BANNER_DURATION_DAYS;
};
const computeExpiresAt = (durationDays) => new Date(Date.now() + sanitizeDurationDays(durationDays) * DAY_MS);

const normalizeBanner = (banner) => ({
  _id: String(banner._id),
  ownerId: banner.ownerId,
  title: banner.title,
  subtitle: banner.subtitle || '',
  description: banner.description || '',
  price: banner.price || '',
  ctaLabel: banner.ctaLabel || 'Voir',
  ctaUrl: banner.ctaUrl || '',
  mediaUrl: banner.mediaUrl || '',
  mediaType: banner.mediaType || 'none',
  durationDays: Number(banner.durationDays) > 0 ? Math.round(Number(banner.durationDays)) : null,
  expiresAt: banner.expiresAt || null,
  displayOptions: Object.fromEntries(['title', 'subtitle', 'price', 'button', 'media'].map((field) => [field, banner.displayOptions?.[field] !== false])),
  bg: Array.isArray(banner.bg) && banner.bg.length >= 2 ? banner.bg : ['#2D1B69', '#7B2FBE'],
  isActive: banner.isActive !== false,
  sortOrder: banner.sortOrder || 0,
  createdAt: banner.createdAt,
  updatedAt: banner.updatedAt,
});

async function getCurrentMongoUser(req) {
  if (!req.user?.uid) return null;
  return User.findOne({ firebaseUid: req.user.uid });
}

router.post('/:id/view', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: 'Identifiant de publicité invalide.' });
    const [user, banner] = await Promise.all([
      getCurrentMongoUser(req),
      Banner.findOne({ _id: req.params.id, isActive: true }).select('_id ownerId').lean(),
    ]);
    if (!user || !banner) return res.status(404).json({ error: 'Publicité introuvable.' });
    if (String(banner.ownerId) === String(user._id)) return res.json({ success: true, counted: false });
    try {
      const result = await PublicationView.updateOne({ kind: 'banner', publicationId: banner._id, userId: user._id }, { $setOnInsert: { kind: 'banner', publicationId: banner._id, ownerId: banner.ownerId, userId: user._id } }, { upsert: true });
      return res.json({ success: true, counted: Boolean(result.upsertedCount) });
    } catch (error) {
      if (error?.code === 11000) return res.json({ success: true, counted: false });
      throw error;
    }
  } catch (_) {
    return res.status(500).json({ error: 'Impossible d’enregistrer la consultation.' });
  }
});

router.get('/mine/view-counts', authMiddleware, async (req, res) => {
  try {
    const user = await getCurrentMongoUser(req);
    if (!user) return res.status(401).json({ error: 'Utilisateur authentifié introuvable.' });
    const banners = await Banner.find({ ownerId: user._id }).select('_id').lean();
    const ids = banners.map((banner) => banner._id);
    const rows = ids.length ? await PublicationView.aggregate([
      { $match: { kind: 'banner', ownerId: user._id, publicationId: { $in: ids } } },
      { $group: { _id: '$publicationId', count: { $sum: 1 } } },
    ]) : [];
    const counts = new Map(rows.map((row) => [String(row._id), Number(row.count) || 0]));
    return res.json({ success: true, data: banners.map((banner) => ({ id: String(banner._id), viewCount: counts.get(String(banner._id)) || 0 })) });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger les consultations.' });
  }
});

router.post('/upload-media', authMiddleware, mediaUpload.single('media'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Aucun media reçu' });
    }

    const url = await storeUploadedFile(req.file, {
      folder: 'goon/banners',
      localPrefix: '/uploads/',
    });

    const mime = String(req.file.mimetype || '');
    const mediaType = mime.startsWith('video/') ? 'video' : 'image';

    return res.json({
      url,
      mediaType,
      mime,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const now = new Date();
    const data = await Banner.aggregate([
      { $match: { isActive: true, $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] } },
      { $addFields: { sortOrder: { $ifNull: ['$sortOrder', 0] } } },
      { $sort: { sortOrder: 1, createdAt: -1, _id: -1 } },
      { $limit: 50 },
    ]);
    await Banner.populate(data, { path: 'ownerId', select: 'name email avatar' });

    return res.json({ banners: data.map(normalizeBanner) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const title = String(req.body?.title || '').trim();
    if (!title) {
      return res.status(400).json({ error: 'title is required' });
    }

    const durationDays = sanitizeDurationDays(req.body?.durationDays);
    const payload = {
      ownerId: currentUser._id,
      title,
      subtitle: String(req.body?.subtitle || '').trim(),
      description: String(req.body?.description || '').trim(),
      price: String(req.body?.price || '').trim(),
      ctaLabel: String(req.body?.ctaLabel || 'Voir').trim() || 'Voir',
      ctaUrl: String(req.body?.ctaUrl || '').trim(),
      mediaUrl: String(req.body?.mediaUrl || '').trim(),
      mediaType: String(req.body?.mediaType || '').trim() || 'none',
      durationDays,
      expiresAt: computeExpiresAt(durationDays),
      isActive: req.body?.isActive !== false,
    };

    const bg = sanitizeBg(req.body?.bg);
    if (bg) payload.bg = bg;
    if (req.body?.displayOptions !== undefined) payload.displayOptions = req.body.displayOptions;

    const created = await Banner.create(payload);
    const populated = await Banner.findById(created._id).populate('ownerId', 'name email avatar');

    return res.status(201).json(normalizeBanner(populated));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const banner = await Banner.findById(req.params.id);
    if (!banner) return res.status(404).json({ error: 'Banner not found' });

    if (String(banner.ownerId) !== String(currentUser._id)) {
      return res.status(403).json({ error: 'Forbidden: you can edit only your banners' });
    }

    const nextTitle = req.body?.title !== undefined ? String(req.body.title || '').trim() : banner.title;
    if (!nextTitle) {
      return res.status(400).json({ error: 'title is required' });
    }

    banner.title = nextTitle;
    if (req.body?.subtitle !== undefined) banner.subtitle = String(req.body.subtitle || '').trim();
    if (req.body?.description !== undefined) banner.description = String(req.body.description || '').trim();
    if (req.body?.price !== undefined) banner.price = String(req.body.price || '').trim();
    if (req.body?.ctaLabel !== undefined) banner.ctaLabel = String(req.body.ctaLabel || '').trim() || 'Voir';
    if (req.body?.ctaUrl !== undefined) banner.ctaUrl = String(req.body.ctaUrl || '').trim();
    if (req.body?.mediaUrl !== undefined) banner.mediaUrl = String(req.body.mediaUrl || '').trim();
    if (req.body?.mediaType !== undefined) {
      const nextMediaType = String(req.body.mediaType || '').trim();
      if (['image', 'video', 'none'].includes(nextMediaType)) {
        banner.mediaType = nextMediaType;
      }
    }
    if (req.body?.durationDays !== undefined) {
      const nextDurationDays = sanitizeDurationDays(req.body.durationDays);
      const currentDurationDays = Number(banner.durationDays);
      if (nextDurationDays !== currentDurationDays || !banner.expiresAt) {
        banner.durationDays = nextDurationDays;
        banner.expiresAt = computeExpiresAt(nextDurationDays);
      }
    }
    if (req.body?.isActive !== undefined) banner.isActive = req.body.isActive !== false;
    if (req.body?.displayOptions !== undefined) {
      for (const field of ['title', 'subtitle', 'price', 'button', 'media']) {
        if (req.body.displayOptions?.[field] !== undefined) banner.set(`displayOptions.${field}`, req.body.displayOptions[field]);
      }
    }

    const bg = sanitizeBg(req.body?.bg);
    if (bg) banner.bg = bg;

    await banner.save();

    const populated = await Banner.findById(banner._id).populate('ownerId', 'name email avatar');
    return res.json(normalizeBanner(populated));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const banner = await Banner.findById(req.params.id);
    if (!banner) return res.status(404).json({ error: 'Banner not found' });

    if (String(banner.ownerId) !== String(currentUser._id)) {
      return res.status(403).json({ error: 'Forbidden: you can delete only your banners' });
    }

    await PublicationView.deleteMany({ kind: 'banner', publicationId: banner._id });
    await Banner.deleteOne({ _id: banner._id });
    return res.json({ success: true, deletedId: String(banner._id) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
