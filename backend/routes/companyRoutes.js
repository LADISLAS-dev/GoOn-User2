const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const path = require('path');
const mongoose = require('mongoose');
const Company = require('../models/company');
const BusinessFollower = require('../models/BusinessFollower');
const UserHiddenBusiness = require('../models/UserHiddenBusiness');
const BusinessType = require('../models/BusinessType');
const Employee = require('../models/Employee');
const {
  buildCompanyModuleAssignmentsFromDatabase,
  buildCompanyModuleAssignments,
  buildDefaultModuleAssignmentsFromDatabase,
  getCompanyModules,
} = require('../services/businessModuleService');
const User = require('../models/User');
const { getCompanyEntitlements, isModuleAllowed } = require('../services/subscriptionEntitlementsService');
const { hasPermission, resolveCompanyAccess } = require('../services/rbacService');
const { logAuditEvent } = require('../services/auditLogService');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const { findActiveAssistanceSession } = require('../services/adminAssistanceService');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const upload = require(path.join(__dirname, '../middleware/upload'));
const { mediaUpload } = require(path.join(__dirname, '../middleware/upload'));
const authMiddleware = require('../middleware/authMiddleware');
const admin = require('../services/firebaseAdmin');
const { storeUploadedFile } = require('../services/mediaService');
const { normalizeDeliveryZones } = require('../services/deliveryService');
const { isProductCatalogCategory } = require('../services/productService');
const {
  BUSINESS_DESIGN_PRESET_IDS,
  normalizeBusinessDesignPresetId,
} = require('../services/businessDesignService');
const { normalizeCompanyServiceDrafts } = require('../services/companyServiceDraftService');
const { normalizeBusinessContentDraft } = require('../services/aiBusinessDraftService');
const { normalizeServiceCategories } = require('../services/businessServiceCategoryService');
const { getBusinessStarterTemplate } = require('../services/businessStarterTemplateService');
const {
  buildDefaultBusinessExperience,
  normalizeBusinessExperience,
} = require('../services/businessExperienceService');
const { normalizePlatformConfig } = require('../services/platformTemplateService');
const { businessEventEngine } = require('../services/businessEventEngine');
const { removePublicationViews } = require('../services/publicationViewCleanup');
const { getPublicBookingSettings, normalizeBookingSettings } = require('../services/appointmentAvailabilityService');
const { getUniqueBusinessContentViews } = require('../services/publicationViewCounts');
const { buildCoordinateFilter, distanceBetweenCoordinatesKm, isValidCoordinate } = require('../services/nearbyBusinessService');
const {
  createBusinessDiscoveryService,
  normalizeCompanyLocationFields,
  normalizeServiceArea,
  parseCoordinatePair,
} = require('../services/companyDiscoveryService');

const businessDiscoveryService = createBusinessDiscoveryService();
const { createDiscoveryLocationService } = require('../services/discoveryLocationService');
const discoveryLocationService = createDiscoveryLocationService();

function isCompanyPublic(company) {
  return company?.setupStatus === 'ready' || Boolean(company?.profileValidatedAt);
}

function toAbsoluteMediaUrl(req, url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;

  const getHeader = typeof req?.get === 'function' ? (name) => req.get(name) : () => '';
  const host = getHeader('x-forwarded-host') || getHeader('host');
  const proto = getHeader('x-forwarded-proto') || req?.protocol || 'https';
  if (!host) return raw;

  const normalizedPath = raw.startsWith('/') ? raw : `/${raw}`;
  return `${proto}://${host}${normalizedPath}`;
}

function normalizeVehicleServiceFields(input = {}) {
  const normalizeText = (value, maxLength) => String(value || '').trim().slice(0, maxLength);
  const normalizeCount = (value, min, max, label) => {
    if (value === undefined || value === null || String(value).trim() === '') return null;
    const count = Number(value);
    if (!Number.isInteger(count) || count < min || count > max) {
      throw Object.assign(new Error(`${label} est invalide.`), { status: 400 });
    }
    return count;
  };
  const features = Array.isArray(input.features)
    ? input.features
    : String(input.features || '').split(',');

  return {
    brand: normalizeText(input.brand, 60),
    vehicleType: normalizeText(input.vehicleType, 36),
    transmission: normalizeText(input.transmission, 24),
    fuelType: normalizeText(input.fuelType, 24),
    seats: normalizeCount(input.seats, 1, 100, 'Le nombre de sièges'),
    luggage: normalizeCount(input.luggage, 0, 100, 'Le nombre de bagages'),
    priceUnit: ['day', 'week', 'month'].includes(String(input.priceUnit || '').toLowerCase())
      ? String(input.priceUnit).toLowerCase()
      : 'day',
    trunkCapacity: normalizeText(input.trunkCapacity, 32),
    engine: normalizeText(input.engine, 32),
    fuelEconomy: normalizeText(input.fuelEconomy, 40),
    features: [...new Set(features.map((value) => normalizeText(value, 48)).filter(Boolean))].slice(0, 12),
  };
}

async function resolveAuthenticatedOwnerId(req) {
  const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id');
  return user?._id || null;
}

// Résout l'id du propriétaire à partir du token (sans authMiddleware).
// Retourne null si pas de token / token invalide / utilisateur inconnu.
async function resolveOwnerIdFromToken(req) {
  const raw = req.headers.authorization;
  const token = raw?.split(' ')[1];
  if (!token) return null;
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    const user = await User.findOne({ firebaseUid: decoded.uid }).select('_id');
    return user?._id || null;
  } catch (_) {
    return null;
  }
}

async function resolveRequesterContextFromToken(req) {
  const raw = req.headers.authorization;
  const token = raw?.split(' ')[1];
  if (!token) return { userId: null, isSuperAdmin: false };
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    const user = await User.findOne({ firebaseUid: decoded.uid }).select('_id +adminAccessStatus');
    if (!user || user.adminAccessStatus === 'suspended') return { userId: null, isSuperAdmin: false };
    return { userId: user._id, isSuperAdmin: superAdminMiddleware.isSuperAdmin(decoded) };
  } catch (_) {
    return { userId: null, isSuperAdmin: false };
  }
}

async function resolveOwnedCompany(req, companyId) {
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return { error: { status: 400, message: 'ID d\'entreprise invalide' } };
  }

  const ownerId = await resolveAuthenticatedOwnerId(req);
  if (!ownerId) {
    return { error: { status: 404, message: 'Utilisateur introuvable' } };
  }

  const company = await Company.findById(companyId);
  if (!company) {
    return { error: { status: 404, message: 'Entreprise non trouvée' } };
  }
  if (company.archive?.archivedAt) {
    return { error: { status: 403, message: 'Cette entreprise est archivée.' } };
  }

  if (String(company.ownerId) !== String(ownerId)) {
    return {
      error: {
        status: 403,
        message: 'Accès refusé. Seul le propriétaire peut modifier cette entreprise.',
      },
    };
  }

  return { company, ownerId };
}

function buildPublicCompanyVisibilityFilter() {
  return {
    $or: [
      { setupStatus: 'ready' },
      { profileValidatedAt: { $ne: null } },
    ],
  };
}

router.get('/nearby', async (req, res) => {
  try {
    const latitudeValue = String(req.query.latitude ?? '').trim();
    const longitudeValue = String(req.query.longitude ?? '').trim();
    const latitude = Number(latitudeValue);
    const longitude = Number(longitudeValue);
    if (!latitudeValue || !longitudeValue || !isValidCoordinate(latitude, longitude)) {
      return res.status(400).json({ error: 'Coordonnées invalides.' });
    }
    const userId = await resolveOwnerIdFromToken(req);
    if (req.headers.authorization && !userId) {
      return res.status(401).json({ error: 'Authentification invalide.' });
    }
    const hidden = userId ? await UserHiddenBusiness.find({ userId }).select('companyId').lean() : [];
    const origin = { latitude, longitude };
    const companies = await Company.find({
      ...buildPublicCompanyVisibilityFilter(),
      ...buildCoordinateFilter(latitude, longitude, 5),
      ...(hidden.length ? { _id: { $nin: hidden.map((row) => row.companyId) } } : {}),
    }).select('_id name logo location latitude longitude').lean();
    const nearby = companies
      .filter((company) => isValidCoordinate(company.latitude, company.longitude))
      .map((company) => ({
        ...company,
        distanceKm: distanceBetweenCoordinatesKm(origin, { latitude: company.latitude, longitude: company.longitude }),
      }))
      .filter((company) => company.distanceKm <= 5)
      .sort((left, right) => left.distanceKm - right.distanceKm || String(left._id).localeCompare(String(right._id)))
      .slice(0, 20);
    return res.json({ success: true, data: nearby });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les entreprises à proximité.' });
  }
});

router.post('/discovery-location', async (req, res) => {
  try {
    const data = await discoveryLocationService.search(req.body?.address);
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(Number.isInteger(error?.status) ? error.status : 503).json({ error: error?.message || 'Recherche de localisation indisponible.' });
  }
});

router.get('/discover', async (req, res) => {
  try {
    const userId = await resolveOwnerIdFromToken(req);
    const rawQuery = String(req.query.q || '').trim().slice(0, 100);
    let categoryId = String(req.query.categoryId || '').trim();
    let query = rawQuery;
    if (!categoryId && rawQuery) {
      const escapedQuery = rawQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matchingCategory = await BusinessType.findOne({
        active: true,
        $or: [
          { key: new RegExp(`^${escapedQuery}$`, 'i') },
          { 'labels.en': new RegExp(`^${escapedQuery}$`, 'i') },
          { 'labels.fr': new RegExp(`^${escapedQuery}$`, 'i') },
        ],
      }).select('key').lean();
      if (matchingCategory) {
        categoryId = String(matchingCategory.key);
        query = '';
      }
    }
    const result = await businessDiscoveryService.discover({
      section: req.query.section,
      query,
      categoryId,
      latitude: req.query.latitude,
      longitude: req.query.longitude,
      radiusKm: req.query.radiusKm,
      city: req.query.city,
      state: req.query.state,
      country: req.query.country,
      cursor: req.query.cursor,
      limit: req.query.limit,
      userId,
      respectServiceArea: req.query.respectServiceArea === 'true',
    });
    return res.json({ success: true, ...result });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    return res.status(status).json({ error: error?.message || 'Impossible de charger la découverte.' });
  }
});

/* ──────────────────────────────────────────────
   POST /companies/upload-temp → upload temporaire d'image
────────────────────────────────────────────── */
router.post('/upload-temp', authMiddleware, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Aucun fichier reçu' });
    }
    const storedUrl = await storeUploadedFile(req.file, {
      folder: 'goon/companies',
      localPrefix: '/uploads/',
    });
    const url = toAbsoluteMediaUrl(req, storedUrl);

    // In production, local filesystem URLs are not durable across restarts.
    if (process.env.NODE_ENV === 'production' && String(storedUrl || '').startsWith('/uploads/')) {
      return res.status(500).json({
        error: 'Stockage media indisponible en mode persistant. Verifiez la configuration Cloudinary.',
        code: 'MEDIA_PERSISTENCE_NOT_CONFIGURED',
      });
    }

    res.json({
      url,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   POST /companies/:id/upload-image → upload d'image pour une entreprise existante
────────────────────────────────────────────── */
router.post('/:id/upload-image', authMiddleware, upload.single('image'), async (req, res) => {
  try {
    const owned = await resolveOwnedCompany(req, req.params.id);
    if (owned.error) {
      return res.status(owned.error.status).json({ error: owned.error.message });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Aucun fichier reçu' });
    }
    const storedUrl = await storeUploadedFile(req.file, {
      folder: 'goon/companies',
      localPrefix: '/uploads/',
    });
    const url = toAbsoluteMediaUrl(req, storedUrl);

    // In production, local filesystem URLs are not durable across restarts.
    if (process.env.NODE_ENV === 'production' && String(storedUrl || '').startsWith('/uploads/')) {
      return res.status(500).json({
        error: 'Stockage media indisponible en mode persistant. Verifiez la configuration Cloudinary.',
        code: 'MEDIA_PERSISTENCE_NOT_CONFIGURED',
      });
    }

    res.json({
      url,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   POST /companies/:id/upload-media → upload image/video pour une entreprise existante
────────────────────────────────────────────── */
router.post('/:id/upload-media', authMiddleware, mediaUpload.single('media'), async (req, res) => {
  try {
    const owned = await resolveOwnedCompany(req, req.params.id);
    if (owned.error) {
      return res.status(owned.error.status).json({ error: owned.error.message });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Aucun fichier reçu' });
    }

    const mime = req.file?.mimetype || '';
    const resourceType = mime.startsWith('video/') ? 'video' : 'image';

    const storedUrl = await storeUploadedFile(req.file, {
      folder: 'goon/companies',
      localPrefix: '/uploads/',
    });
    const url = toAbsoluteMediaUrl(req, storedUrl);

    // In production, local filesystem URLs are not durable across restarts.
    if (process.env.NODE_ENV === 'production' && String(storedUrl || '').startsWith('/uploads/')) {
      return res.status(500).json({
        error: 'Stockage media indisponible en mode persistant. Verifiez la configuration Cloudinary.',
        code: 'MEDIA_PERSISTENCE_NOT_CONFIGURED',
      });
    }

    res.json({
      url,
      resourceType,
      mime,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   POST /companies → créer une entreprise
────────────────────────────────────────────── */
router.post('/', authMiddleware, upload.array('images', 10), async (req, res) => {
  try {
    console.log('📤 POST /companies - Request received');
    console.log('   User UID:', req.user?.uid);
    console.log('   Body keys:', Object.keys(req.body));
    console.log('   Files:', req.files?.length || 0);

    const designPresetId = req.body?.designPresetId === undefined
      ? 'signature'
      : normalizeBusinessDesignPresetId(req.body.designPresetId, null);
    if (!designPresetId) {
      return res.status(400).json({ error: `Le style doit être l’un de ces choix : ${BUSINESS_DESIGN_PRESET_IDS.join(', ')}.` });
    }

    let serviceDrafts;
    try {
      serviceDrafts = normalizeCompanyServiceDrafts(req.body?.services);
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }

    const imagePaths = req.files
      ? await Promise.all(
          req.files.map((file) =>
            storeUploadedFile(file, {
              folder: 'goon/companies',
              localPrefix: '/uploads/',
            })
          )
        )
      : [];

    // Récupérer (ou créer) l'utilisateur connecté pour garantir un ownerId cohérent.
    let user = await User.findOne({ firebaseUid: req.user.uid });

    if (!user) {
      const fallbackName = String(req.user?.name || 'User').trim() || 'User';
      const fallbackEmail = String(
        req.user?.email || `${req.user.uid}@firebase.local`
      ).trim().toLowerCase();

      user = await User.findOneAndUpdate(
        { firebaseUid: req.user.uid },
        {
          $setOnInsert: {
            firebaseUid: req.user.uid,
            name: fallbackName,
            email: fallbackEmail,
          },
        },
        {
          new: true,
          upsert: true,
          runValidators: false,
          setDefaultsOnInsert: true,
        }
      );
      console.warn('⚠️ Auto-created missing user profile for company owner:', req.user.uid);
    }

    const resolvedOwnerId = user?._id;
    if (!resolvedOwnerId) {
      console.error('❌ Owner resolution failed for UID:', req.user.uid);
      return res.status(500).json({ error: 'Impossible de resoudre le proprietaire' });
    }
    console.log('✅ Owner resolved:', resolvedOwnerId);

    // Récupérer les données du formulaire
    const { 
      name, 
      description, 
      phone, 
      email, 
      website, 
      location, 
      categoryId, 
      categoryIds,
      businessTypeId,
      logo,
      backgroundImage,
      latitude,
      longitude,
      locationAddress
    } = req.body;

    console.log('📝 Company name:', name);
    console.log('📍 Location:', location);
    console.log('🎨 Background Image:', backgroundImage ? '✓' : '✗');
    console.log('🗺️  Coordinates:', latitude, longitude);

    let parsedCategoryIds = [];
    if (Array.isArray(categoryIds)) {
      parsedCategoryIds = categoryIds;
    } else if (typeof categoryIds === 'string' && categoryIds.trim()) {
      try {
        const jsonParsed = JSON.parse(categoryIds);
        if (Array.isArray(jsonParsed)) {
          parsedCategoryIds = jsonParsed;
        } else {
          parsedCategoryIds = categoryIds.split(',');
        }
      } catch {
        parsedCategoryIds = categoryIds.split(',');
      }
    }

    const normalizedCategoryIds = [...new Set(
      parsedCategoryIds
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )];
    const primaryCategoryId = String(categoryId || normalizedCategoryIds[0] || '').trim();
    const requestedBusinessTypeId = String(businessTypeId || '').trim();
    let requestedBusinessTypeModuleKeys = [];
    const useStarterTemplate = ['true', '1'].includes(String(req.body?.useStarterTemplate || '').trim().toLowerCase());
    let requestedBusinessExperience = null;
    if (req.body?.businessExperience) {
      try {
        requestedBusinessExperience = typeof req.body.businessExperience === 'string'
          ? JSON.parse(req.body.businessExperience)
          : req.body.businessExperience;
      } catch {
        return res.status(400).json({ error: 'Le modèle d’interface proposé est invalide.' });
      }
    }
    let requestedPlatformConfig = null;
    if (req.body?.platformConfig) {
      try {
        requestedPlatformConfig = typeof req.body.platformConfig === 'string'
          ? JSON.parse(req.body.platformConfig)
          : req.body.platformConfig;
      } catch {
        return res.status(400).json({ error: 'La configuration de plateforme est invalide.' });
      }
    }
    let requestedAiContentDraft = null;
    if (req.body?.aiContentDraft) {
      try {
        requestedAiContentDraft = typeof req.body.aiContentDraft === 'string'
          ? JSON.parse(req.body.aiContentDraft)
          : req.body.aiContentDraft;
      } catch {
        return res.status(400).json({ error: 'Le contenu IA proposé est invalide.' });
      }
    }

    if (requestedBusinessTypeId) {
      const businessType = await BusinessType.findOne({ key: requestedBusinessTypeId, active: true })
        .select('moduleKeys')
        .lean();
      if (!businessType) {
        return res.status(400).json({ error: 'Domaine d’activité inconnu ou désactivé.' });
      }
      requestedBusinessTypeModuleKeys = businessType.moduleKeys || [];
    }

    if (primaryCategoryId && !normalizedCategoryIds.includes(primaryCategoryId)) {
      normalizedCategoryIds.unshift(primaryCategoryId);
    }

    const businessImageTemplate = getBusinessStarterTemplate({
      businessTypeId: requestedBusinessTypeId || primaryCategoryId,
      language: req.body?.language,
      selectedServices: serviceDrafts,
      companyName: name,
      description,
    });
    const starterTemplate = useStarterTemplate ? businessImageTemplate : null;
    const companyServices = starterTemplate?.services || serviceDrafts.map((service, index) => ({
      ...service,
      image: businessImageTemplate.services[index]?.image || '',
      imageSource: 'industry-template',
    }));
    const businessExperience = requestedBusinessExperience
      ? normalizeBusinessExperience(
        requestedBusinessExperience,
        requestedBusinessTypeId || primaryCategoryId,
        req.body?.language,
        requestedBusinessExperience.source === 'ai' ? 'ai' : 'template',
      )
      : starterTemplate?.businessExperience || buildDefaultBusinessExperience(
        requestedBusinessTypeId || primaryCategoryId,
        req.body?.language,
      );
    const platformConfig = normalizePlatformConfig(
      requestedPlatformConfig,
      requestedBusinessTypeId || primaryCategoryId,
      req.body?.language,
      undefined,
      requestedBusinessTypeModuleKeys,
    );
    const aiContentDraft = requestedAiContentDraft
      ? { version: 1, source: 'ai', reviewed: false, ...normalizeBusinessContentDraft(requestedAiContentDraft) }
      : undefined;
    let coordinates;
    let locationFields;
    let serviceArea;
    try {
      coordinates = parseCoordinatePair(latitude, longitude);
      locationFields = normalizeCompanyLocationFields(req.body || {});
      serviceArea = normalizeServiceArea(req.body?.serviceArea, {
        businessTypeId: requestedBusinessTypeId || primaryCategoryId,
        categoryIds: normalizedCategoryIds,
        city: locationFields.city,
        state: locationFields.state,
        country: locationFields.country,
      });
    } catch (validationError) {
      return res.status(validationError.status || 400).json({ error: validationError.message });
    }

    const company = await Company.create({
      name,
      description: String(description || '').trim() || starterTemplate?.description || '',
      phone,
      email,
      website,
      location: location || locationAddress,
      ...locationFields,
      latitude: coordinates?.latitude,
      longitude: coordinates?.longitude,
      serviceArea,
      businessTypeId: requestedBusinessTypeId || '',
      ...(aiContentDraft ? { aiContentDraft } : {}),
      platformConfig,
      designPresetId,
      businessExperience,
      categoryId: primaryCategoryId,
      categoryIds: normalizedCategoryIds,
      enabledModules: await buildCompanyModuleAssignmentsFromDatabase([
        ...platformConfig.modules.required,
        ...platformConfig.modules.optional,
      ]),
      isVerified: false,
      ownerId: resolvedOwnerId,
      setupStatus: 'draft',
      profileValidatedAt: null,
      logo: logo || '',
      backgroundImage: backgroundImage || '',
      images: imagePaths,
      carouselImages: starterTemplate?.carouselImages || [],
      galleryImages: starterTemplate?.galleryImages || [],
      services: companyServices,
      starterMenuSuggestions: starterTemplate?.menuSuggestions || [],
    });

    console.log('✅ Company created:', company._id);
    console.log('✅ Company created:', company._id);
    const responseCompany = company.toObject();
    delete responseCompany.aiContentDraft;
    res.status(201).json({ success: true, data: responseCompany });
  } catch (err) {
    console.error('❌ Create company error:', err.message);
    console.error('   Full error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   GET /companies → toutes les entreprises
────────────────────────────────────────────── */
router.get('/', async (req, res) => {
  try {
    const scope = String(req.query?.scope || '').toLowerCase();
    const compact = ['1', 'true', 'yes'].includes(String(req.query?.compact || '').toLowerCase());
    if (scope === 'owned') {
      // Entreprises appartenant à l'utilisateur connecté (y compris brouillons)
      const raw = req.headers.authorization;
      const token = raw?.split(' ')[1];
      if (!token) {
        return res.status(401).json({ error: 'No token provided' });
      }
      let uid;
      try {
        const decoded = await admin.auth().verifyIdToken(token);
        uid = decoded.uid;
      } catch (err) {
        return res.status(401).json({ error: 'Invalid token' });
      }
      const user = await User.findOne({ firebaseUid: uid });
      if (!user) {
        return res.status(404).json({ error: 'Utilisateur introuvable' });
      }
      const ownedQuery = Company.find({ ownerId: user._id }).sort({ createdAt: -1 });
      if (compact) {
        ownedQuery.select('_id name logo ownerId createdAt setupStatus profileValidatedAt isDraft categoryId categoryIds');
      }
      const ownedData = await ownedQuery.lean();
      return res.json({ success: true, data: ownedData });
    }
    if (scope === 'all') {
      const companyQuery = Company.find(buildPublicCompanyVisibilityFilter()).sort({ createdAt: -1 });
      if (compact) {
        companyQuery.select('_id name logo ownerId createdAt');
      }

      const companies = await companyQuery.lean();
      const companyIds = companies
        .map((company) => company?._id)
        .filter(Boolean);

      if (!companyIds.length) {
        return res.json({ success: true, data: [] });
      }

      const aggregated = await AppointmentAppreciation.aggregate([
        { $match: { companyId: { $in: companyIds } } },
        {
          $group: {
            _id: '$companyId',
            total: { $sum: 1 },
            likes: {
              $sum: {
                $cond: [{ $eq: ['$liked', true] }, 1, 0],
              },
            },
            dislikes: {
              $sum: {
                $cond: [{ $eq: ['$liked', false] }, 1, 0],
              },
            },
            ratingsSum: {
              $sum: {
                $cond: [{ $gt: ['$rating', 0] }, '$rating', 0],
              },
            },
            ratingsCount: {
              $sum: {
                $cond: [{ $gt: ['$rating', 0] }, 1, 0],
              },
            },
          },
        },
      ]);

      const summaryByCompanyId = new Map(
        aggregated.map((item) => {
          const averageRating = item.ratingsCount > 0
            ? Number((item.ratingsSum / item.ratingsCount).toFixed(2))
            : null;

          return [
            String(item._id),
            {
              total: item.total || 0,
              likes: item.likes || 0,
              dislikes: item.dislikes || 0,
              averageRating,
            },
          ];
        })
      );

      const data = companies.map((company) => {
        const appreciationSummary = summaryByCompanyId.get(String(company._id)) || {
          total: 0,
          likes: 0,
          dislikes: 0,
          averageRating: null,
        };

        if (compact) {
          return {
            _id: company._id,
            name: company.name,
            logo: company.logo,
            ownerId: company.ownerId,
            createdAt: company.createdAt,
            appreciationSummary,
          };
        }

        return {
          ...company,
          appreciationSummary,
        };
      });

      return res.json({ success: true, data });
    }

    // Sans scope → retourne toutes les entreprises publiques
    const allQuery = Company.find(buildPublicCompanyVisibilityFilter()).sort({ createdAt: -1 });
    if (compact) {
      allQuery.select('_id name logo ownerId createdAt');
    }

    const data = await allQuery.lean();
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   GET /companies/category/:id → par catégorie
────────────────────────────────────────────── */
router.get('/category/:id', async (req, res) => {
  try {
    const companies = await Company.find({
      ...buildPublicCompanyVisibilityFilter(),
      $or: [
        { categoryId: req.params.id },
        { categoryIds: req.params.id },
      ],
    }).lean();

    if (!companies.length) {
      return res.json([]);
    }

    const companyIds = companies
      .map((company) => company?._id)
      .filter(Boolean);

    const aggregated = await AppointmentAppreciation.aggregate([
      { $match: { companyId: { $in: companyIds } } },
      {
        $group: {
          _id: '$companyId',
          total: { $sum: 1 },
          likes: {
            $sum: {
              $cond: [{ $eq: ['$liked', true] }, 1, 0],
            },
          },
          dislikes: {
            $sum: {
              $cond: [{ $eq: ['$liked', false] }, 1, 0],
            },
          },
          ratingsSum: {
            $sum: {
              $cond: [{ $gt: ['$rating', 0] }, '$rating', 0],
            },
          },
          ratingsCount: {
            $sum: {
              $cond: [{ $gt: ['$rating', 0] }, 1, 0],
            },
          },
        },
      },
    ]);

    const summaryByCompanyId = new Map(
      aggregated.map((item) => {
        const averageRating = item.ratingsCount > 0
          ? Number((item.ratingsSum / item.ratingsCount).toFixed(2))
          : null;

        return [
          String(item._id),
          {
            total: item.total || 0,
            likes: item.likes || 0,
            dislikes: item.dislikes || 0,
            averageRating,
          },
        ];
      })
    );

    const payload = companies.map((company) => ({
      ...company,
      appreciationSummary: summaryByCompanyId.get(String(company._id)) || {
        total: 0,
        likes: 0,
        dislikes: 0,
        averageRating: null,
      },
    }));

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   GET /companies/me → entreprise du propriétaire connecté
────────────────────────────────────────────── */
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) {
      return res.status(404).json({ error: 'Utilisateur introuvable' });
    }

    let company = await Company.findOne({ ownerId: user._id });
    if (!company) {
      const membership = await Employee.findOne({ userId: user._id, status: 'active' })
        .sort({ createdAt: 1 })
        .select('companyId');
      if (membership) company = await Company.findById(membership.companyId);
    }
    if (!company) {
      return res.status(404).json({ error: 'Aucune entreprise accessible pour cet utilisateur.' });
    }

    res.json(company);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   GET /companies/:id → une entreprise par ID
────────────────────────────────────────────── */
router.get('/:id/modules', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }

    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.id,
      permission: 'modules:read',
    });
    if (access.error) {
      return res.status(access.error.status).json({ error: access.error.message });
    }

    const modules = await getCompanyModules(access.company, access);
    return res.json({
      success: true,
      data: modules,
      canManage: access.isOwner || hasPermission(access.role, 'modules:manage'),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.patch('/:id/modules', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }

    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.id,
      permission: 'modules:manage',
    });
    if (access.error) {
      return res.status(access.error.status).json({ error: access.error.message });
    }

    if (!Array.isArray(req.body?.modules)) {
      return res.status(400).json({ error: 'La liste des modules est invalide.' });
    }

    const entitlements = await getCompanyEntitlements(access.company._id);
    const requestedKeys = (Array.isArray(req.body?.modules) ? req.body.modules : [])
      .filter((module) => module?.enabled !== false)
      .map((module) => String(module?.key || '').trim())
      .filter(Boolean);
    const unavailableKeys = requestedKeys.filter((key) => !isModuleAllowed(entitlements, key));
    if (unavailableKeys.length) {
      return res.status(403).json({
        error: 'Cette fonctionnalité n’est pas incluse dans votre abonnement.',
        requiredPlan: entitlements.plan === 'starter' ? 'growth' : 'business',
        unavailableModules: unavailableKeys,
      });
    }

    const { assignments, unknownKeys } = buildCompanyModuleAssignments(req.body.modules);
    if (unknownKeys.length) {
      return res.status(400).json({
        error: 'Un ou plusieurs modules ne sont pas disponibles.',
        unknownModules: unknownKeys,
      });
    }

    access.company.enabledModules = assignments;
    await access.company.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'module.update',
      entityType: 'business_module',
      entityId: access.company._id,
      changedFields: ['enabledModules'],
    });

    const modules = await getCompanyModules(access.company, access);
    return res.json({
      success: true,
      data: modules,
      canManage: access.isOwner || hasPermission(access.role, 'modules:manage'),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/:id/ai-content-draft', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.id,
      permission: 'modules:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!access.isOwner) return res.status(403).json({ error: 'Seul le propriétaire peut consulter les brouillons IA.' });

    const company = await Company.findById(req.params.id).select('+aiContentDraft').lean();
    if (!company?.aiContentDraft) return res.status(404).json({ error: 'Aucun brouillon de contenu IA.' });
    return res.json({ success: true, data: company.aiContentDraft });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger le brouillon IA.' });
  }
});

router.patch('/:id/ai-content-draft', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    if (typeof req.body?.reviewed !== 'boolean') {
      return res.status(400).json({ error: 'Le statut de relecture est invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.id,
      permission: 'modules:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!access.isOwner) return res.status(403).json({ error: 'Seul le propriétaire peut modifier la relecture IA.' });

    const company = await Company.findById(req.params.id).select('+aiContentDraft');
    if (!company?.aiContentDraft) return res.status(404).json({ error: 'Aucun brouillon de contenu IA.' });
    company.aiContentDraft.reviewed = req.body.reviewed;
    company.aiContentDraft.reviewedAt = req.body.reviewed ? new Date() : null;
    await company.save();
    await logAuditEvent(req, {
      companyId: company._id,
      actorId: access.user._id,
      action: 'ai_content.review',
      entityType: 'company_ai_content_draft',
      entityId: company._id,
      changedFields: ['reviewed'],
    });
    return res.json({ success: true, data: { reviewed: company.aiContentDraft.reviewed } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de modifier le statut de relecture.' });
  }
});

async function resolvePublicFollowTarget(req, res, { requirePublic = true } = {}) {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const [company, userId] = await Promise.all([
    Company.findById(req.params.id).select('ownerId setupStatus profileValidatedAt').lean(),
    resolveAuthenticatedOwnerId(req),
  ]);
  if (!company || (requirePublic && !isCompanyPublic(company))) {
    res.status(404).json({ error: 'Entreprise introuvable.' });
    return null;
  }
  if (!userId) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return null;
  }
  return { company, userId };
}

router.post('/:id/visit', authMiddleware, async (req, res) => {
  try {
    const target = await resolvePublicFollowTarget(req, res);
    if (!target) return;
    if (String(target.company.ownerId) === String(target.userId)) {
      return res.status(200).json({ success: true, recorded: false });
    }

    const dayKey = new Date().toISOString().slice(0, 10);
    await businessEventEngine.publish({
      eventId: `visit:${target.userId}:${target.company._id}:${dayKey}`,
      eventType: 'USER_VISITED_BUSINESS',
      businessId: target.company._id,
      userId: target.userId,
      priority: 'low',
      source: 'companies.visit',
      metadata: { surface: 'company_profile' },
    });
    return res.status(202).json({ success: true, recorded: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’enregistrer cette visite.' });
  }
});

router.post('/:id/services/:serviceId/view', authMiddleware, async (req, res) => {
  try {
    const target = await resolvePublicFollowTarget(req, res);
    if (!target) return;
    if (!mongoose.Types.ObjectId.isValid(req.params.serviceId)) return res.status(400).json({ error: 'Identifiant de service invalide.' });
    if (String(target.company.ownerId) === String(target.userId)) return res.json({ success: true, recorded: false });
    const isEmployee = await Employee.exists({ companyId: target.company._id, userId: target.userId, status: 'active' });
    if (isEmployee) return res.json({ success: true, recorded: false });

    const company = await Company.findById(target.company._id).select('services').lean();
    const service = (company?.services || []).find((item) => String(item?._id) === String(req.params.serviceId));
    if (!service) return res.status(404).json({ error: 'Service introuvable.' });

    const dayKey = new Date().toISOString().slice(0, 10);
    await businessEventEngine.publish({
      eventId: `service-view:${service._id}:${target.userId}:${dayKey}`,
      eventType: 'SERVICE_VIEWED',
      businessId: target.company._id,
      userId: target.userId,
      priority: 'low',
      source: 'companies.services.view',
      metadata: { serviceId: String(service._id), categoryId: String(service.categoryId || '') },
    });
    return res.status(202).json({ success: true, recorded: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’enregistrer cette consultation.' });
  }
});

router.get('/:id/services/view-counts', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId: req.params.id, permission: 'analytics:read' });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    const company = await Company.findById(access.company._id).select('services').lean();
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });
    const ids = (company.services || []).map((service) => String(service._id));
    const counts = await getUniqueBusinessContentViews({ companyId: access.company._id, ownerId: access.company.ownerId, eventType: 'SERVICE_VIEWED', entityIds: ids });
    return res.json({ success: true, data: ids.map((id) => ({ id, viewCount: counts.get(id) || 0 })) });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger les consultations des services.' });
  }
});

router.get('/:id/services/:serviceId/view-count', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id) || !mongoose.Types.ObjectId.isValid(req.params.serviceId)) return res.status(400).json({ error: 'Identifiant invalide.' });
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId: req.params.id, permission: 'analytics:read' });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    const company = await Company.findById(access.company._id).select('services').lean();
    if (!(company?.services || []).some((service) => String(service._id) === String(req.params.serviceId))) return res.status(404).json({ error: 'Service introuvable.' });
    const counts = await getUniqueBusinessContentViews({ companyId: access.company._id, ownerId: access.company.ownerId, eventType: 'SERVICE_VIEWED', entityIds: [req.params.serviceId] });
    return res.json({ success: true, viewCount: counts.get(String(req.params.serviceId)) || 0 });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger les consultations du service.' });
  }
});

router.get('/:id/follow-status', authMiddleware, async (req, res) => {
  try {
    const target = await resolvePublicFollowTarget(req, res);
    if (!target) return;
    const [follower, followerCount] = await Promise.all([
      BusinessFollower.findOne({ companyId: target.company._id, userId: target.userId })
        .select('notificationsEnabled')
        .lean(),
      BusinessFollower.countDocuments({ companyId: target.company._id }),
    ]);
    return res.json({
      success: true,
      following: Boolean(follower),
      followerCount,
      notificationsEnabled: Boolean(follower && follower.notificationsEnabled !== false),
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger le suivi de cette entreprise.' });
  }
});

router.patch('/:id/follow-notifications', authMiddleware, async (req, res) => {
  try {
    const target = await resolvePublicFollowTarget(req, res);
    if (!target) return;
    if (typeof req.body?.enabled !== 'boolean') {
      return res.status(400).json({ error: 'Le statut des notifications doit etre un booleen.' });
    }
    const existing = await BusinessFollower.findOne({ companyId: target.company._id, userId: target.userId })
      .select('_id notificationsEnabled')
      .lean();
    if (!existing) return res.status(404).json({ error: 'Suivez cette entreprise pour regler ses notifications.' });
    const follower = await BusinessFollower.findOneAndUpdate(
      { companyId: target.company._id, userId: target.userId },
      { $set: { notificationsEnabled: req.body.enabled } },
      { new: true },
    ).select('notificationsEnabled').lean();
    if (existing.notificationsEnabled !== req.body.enabled) {
      const eventType = req.body.enabled ? 'USER_UNMUTED_BUSINESS' : 'USER_MUTED_BUSINESS';
      try {
        await businessEventEngine.publish({
          eventId: `follow-notifications:${existing._id}:${req.body.enabled ? 'enabled' : 'muted'}:${Date.now()}`,
          eventType,
          businessId: target.company._id,
          userId: target.userId,
          priority: 'low',
          source: 'companies.follow-notifications',
          metadata: { followId: String(existing._id) },
        });
      } catch (eventError) {
        console.error(`${eventType} event persistence failed:`, eventError?.message || eventError);
      }
    }
    return res.json({ success: true, following: true, notificationsEnabled: follower.notificationsEnabled !== false });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de modifier les notifications de cette entreprise.' });
  }
});

router.put('/:id/hide', authMiddleware, async (req, res) => {
  try {
    const target = await resolvePublicFollowTarget(req, res);
    if (!target) return;
    if (String(target.company.ownerId) === String(target.userId)) {
      return res.status(400).json({ error: 'Le propriétaire ne peut pas masquer sa propre entreprise.' });
    }
    const existing = await UserHiddenBusiness.findOne({ userId: target.userId, companyId: target.company._id }).select('_id').lean();
    if (existing) return res.json({ success: true, hidden: true });

    try {
      await UserHiddenBusiness.create({ userId: target.userId, companyId: target.company._id });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      return res.json({ success: true, hidden: true });
    }

    try {
      await businessEventEngine.publish({
        eventId: `business-hidden:${target.userId}:${target.company._id}:${Date.now()}`,
        eventType: 'USER_HID_BUSINESS',
        businessId: target.company._id,
        userId: target.userId,
        priority: 'low',
        source: 'companies.hide',
        metadata: {},
      });
    } catch (eventError) {
      console.error('USER_HID_BUSINESS event persistence failed:', eventError?.message || eventError);
    }
    return res.json({ success: true, hidden: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de masquer cette entreprise.' });
  }
});

router.delete('/:id/hide', authMiddleware, async (req, res) => {
  try {
    const target = await resolvePublicFollowTarget(req, res, { requirePublic: false });
    if (!target) return;
    const hidden = await UserHiddenBusiness.findOneAndDelete({ userId: target.userId, companyId: target.company._id });
    if (hidden) {
      try {
        await businessEventEngine.publish({
          eventId: `business-unhidden:${target.userId}:${target.company._id}:${Date.now()}`,
          eventType: 'USER_UNHID_BUSINESS',
          businessId: target.company._id,
          userId: target.userId,
          priority: 'low',
          source: 'companies.unhide',
          metadata: {},
        });
      } catch (eventError) {
        console.error('USER_UNHID_BUSINESS event persistence failed:', eventError?.message || eventError);
      }
    }
    return res.json({ success: true, hidden: false });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de restaurer cette entreprise.' });
  }
});

router.put('/:id/follow', authMiddleware, async (req, res) => {
  try {
    const target = await resolvePublicFollowTarget(req, res);
    if (!target) return;
    if (String(target.company.ownerId) === String(target.userId)) {
      return res.status(400).json({ error: 'Le propriétaire ne peut pas suivre sa propre entreprise.' });
    }

    let follower = await BusinessFollower.findOne({ companyId: target.company._id, userId: target.userId });
    if (!follower) {
      try {
        follower = await BusinessFollower.create({ companyId: target.company._id, userId: target.userId });
      } catch (error) {
        if (error?.code !== 11000) throw error;
        follower = await BusinessFollower.findOne({ companyId: target.company._id, userId: target.userId });
      }
      if (follower) {
        try {
          await businessEventEngine.publish({
            eventId: `follow:${follower._id}:created`,
            eventType: 'USER_FOLLOWED_BUSINESS',
            businessId: target.company._id,
            userId: target.userId,
            source: 'companies.follow',
            metadata: { followId: String(follower._id) },
          });
        } catch (eventError) {
          console.error('USER_FOLLOWED_BUSINESS event persistence failed:', eventError?.message || eventError);
        }
      }
    }

    const followerCount = await BusinessFollower.countDocuments({ companyId: target.company._id });
    return res.json({ success: true, following: Boolean(follower), followerCount, notificationsEnabled: follower?.notificationsEnabled !== false });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de suivre cette entreprise.' });
  }
});

router.delete('/:id/follow', authMiddleware, async (req, res) => {
  try {
    const target = await resolvePublicFollowTarget(req, res, { requirePublic: false });
    if (!target) return;
    const follower = await BusinessFollower.findOneAndDelete({ companyId: target.company._id, userId: target.userId });
    if (follower) {
      try {
        await businessEventEngine.publish({
          eventId: `follow:${follower._id}:deleted`,
          eventType: 'USER_UNFOLLOWED_BUSINESS',
          businessId: target.company._id,
          userId: target.userId,
          source: 'companies.unfollow',
          metadata: { followId: String(follower._id) },
        });
      } catch (eventError) {
        console.error('USER_UNFOLLOWED_BUSINESS event persistence failed:', eventError?.message || eventError);
      }
    }
    const followerCount = await BusinessFollower.countDocuments({ companyId: target.company._id });
    return res.json({ success: true, following: false, followerCount });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de ne plus suivre cette entreprise.' });
  }
});

const serializeBookingServices = (services = []) => (Array.isArray(services) ? services : [])
  .filter((service) => service && service.name)
  .map((service) => ({
    _id: String(service._id),
    name: String(service.name),
    price: Number(service.price) > 0 ? Number(service.price) : 0,
  }));

router.get('/:id/booking-settings', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.id,
      permission: 'appointments:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    const settings = normalizeBookingSettings(access.company.bookingSettings);
    return res.json({
      success: true,
      bookingSettings: getPublicBookingSettings(settings),
      services: serializeBookingServices(access.company.services),
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les réglages de réservation.' });
  }
});

router.patch('/:id/booking-settings', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.id,
      permission: 'appointments:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    // Accept both a raw settings object and a { bookingSettings } wrapper for backward compatibility.
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const settingsInput = body.bookingSettings && typeof body.bookingSettings === 'object' && !Array.isArray(body.bookingSettings)
      ? body.bookingSettings
      : body;
    const settings = normalizeBookingSettings(settingsInput, access.company.bookingSettings);
    const companyServices = Array.isArray(access.company.services) ? access.company.services : [];
    const servicePriceUpdates = [];
    if (Array.isArray(body.servicePrices)) {
      for (const item of body.servicePrices) {
        const serviceId = String(item?.serviceId || item?._id || '').trim();
        if (!serviceId || !companyServices.some((service) => String(service._id) === serviceId)) {
          return res.status(400).json({ error: 'Service introuvable pour ce prix.' });
        }
        const price = Number(item?.price);
        if (!Number.isFinite(price) || price < 0) {
          return res.status(400).json({ error: 'Prix de service invalide.' });
        }
        servicePriceUpdates.push({ serviceId, price });
      }
    }
    const updated = await Company.findByIdAndUpdate(
      access.company._id,
      { $set: { bookingSettings: settings } },
      { new: true, runValidators: true },
    ).select('bookingSettings services').lean();
    if (!updated) return res.status(404).json({ error: 'Entreprise introuvable.' });
    if (servicePriceUpdates.length) {
      await Company.bulkWrite(servicePriceUpdates.map(({ serviceId, price }) => ({
        updateOne: {
          filter: { _id: access.company._id, 'services._id': serviceId },
          update: { $set: { 'services.$.price': price } },
        },
      })));
    }
    const finalCompany = servicePriceUpdates.length
      ? await Company.findById(access.company._id).select('services').lean()
      : updated;
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user?._id,
      action: 'company.booking_settings.update',
      entityType: 'company',
      entityId: access.company._id,
      changedFields: servicePriceUpdates.length ? ['bookingSettings', 'services.price'] : ['bookingSettings'],
    }).catch(() => null);
    return res.json({
      success: true,
      bookingSettings: getPublicBookingSettings(settings),
      services: serializeBookingServices(finalCompany?.services),
    });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible d’enregistrer les réglages de réservation.' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const requesterContext = await resolveRequesterContextFromToken(req);
    const requesterOwnerId = requesterContext.userId;
    const isSuperAdmin = requesterContext.isSuperAdmin;
    const company = await Company.findById(req.params.id)
      .populate('ownerId', 'name email avatar');
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable' });

    const companyOwnerId = String(company?.ownerId?._id || company?.ownerId || '');
    const isOwner = requesterOwnerId && String(requesterOwnerId) === companyOwnerId;
    const isPubliclyVisible =
      company.setupStatus === 'ready' ||
      Boolean(company.profileValidatedAt);
    const isActiveEmployee = requesterOwnerId && !isOwner
      ? Boolean(await Employee.exists({
          companyId: company._id,
          userId: requesterOwnerId,
          status: 'active',
        }))
      : false;

    if (!isOwner && !isActiveEmployee && !isPubliclyVisible && !isSuperAdmin) {
      return res.status(404).json({ error: 'Entreprise introuvable' });
    }

    const companyId = company._id;

    const [
      totalAppreciations,
      likes,
      dislikes,
      ratingAgg,
      recentComments,
    ] = await Promise.all([
      AppointmentAppreciation.countDocuments({ companyId }),
      AppointmentAppreciation.countDocuments({ companyId, liked: true }),
      AppointmentAppreciation.countDocuments({ companyId, liked: false }),
      AppointmentAppreciation.aggregate([
        { $match: { companyId, rating: { $type: 'number' } } },
        { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]),
      AppointmentAppreciation.find({
        companyId,
        comment: { $exists: true, $ne: '' },
      })
        .populate('reviewerId', 'name avatar')
        .sort({ createdAt: -1 })
        .limit(8)
        .lean(),
    ]);

    const averageRating = ratingAgg?.[0]?.avg
      ? Number(ratingAgg[0].avg.toFixed(2))
      : null;

    const payload = company.toObject();
    payload.isOwner = Boolean(isOwner);
    payload.isSuperAdmin = Boolean(isSuperAdmin);
    payload.appreciationSummary = {
      total: totalAppreciations,
      likes,
      dislikes,
      averageRating,
    };
    payload.appreciations = (recentComments || []).map((item) => ({
      _id: item._id,
      appointmentId: item.appointmentId,
      liked: item.liked,
      rating: typeof item.rating === 'number' ? item.rating : null,
      comment: item.comment || '',
      businessResponse: item.businessResponse || '',
      businessRespondedAt: item.businessRespondedAt || null,
      createdAt: item.createdAt,
      reviewer: {
        _id: item.reviewerId?._id || null,
        name: item.reviewerId?.name || 'Utilisateur',
        avatar: item.reviewerId?.avatar || '',
      },
    }));

    const companyCategoryIds = [
      ...(Array.isArray(payload.categoryIds) ? payload.categoryIds : []),
      payload.categoryId,
      payload.businessTypeId,
    ].map((value) => String(value || '').trim());
    if (isOwner && !payload.starterMenuSuggestions?.length && companyCategoryIds.includes('2')) {
      payload.starterMenuSuggestions = getBusinessStarterTemplate({
        businessTypeId: '2',
        language: req.body?.language || 'fr',
        companyName: payload.name,
        description: payload.description,
      }).menuSuggestions;
    }

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   PATCH /companies/:id → modifier une entreprise
────────────────────────────────────────────── */
router.patch('/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.uid;

    // Validation de l'ID
    if (!id || !id.match(/^[0-9a-fA-F]{24}$/)) {
      return res.status(400).json({ error: 'ID d\'entreprise invalide' });
    }

    // Vérifier la propriété
    // Ne pas dépendre de populate() ici: si la relation User est incomplète,
    // populate peut masquer ownerId et provoquer des faux "access denied".
    const company = await Company.findById(id).select('ownerId categoryId categoryIds businessTypeId setupStatus profileValidatedAt location neighborhood city state country serviceArea openingHours deliveryZones carouselImages galleryImages updatedAt archive bookingSettings');
    if (!company) {
      return res.status(404).json({ error: 'Entreprise non trouvée' });
    }
    if (company.archive?.archivedAt) return res.status(403).json({ error: 'Cette entreprise est archivée. Restaurez-la avant de la modifier.' });

    const ownerObjectId = String(company?.ownerId || '');
    let ownerFirebaseUid = '';

    if (company?.ownerId) {
      const ownerUser = await User.findById(company.ownerId).select('firebaseUid');
      ownerFirebaseUid = String(ownerUser?.firebaseUid || '');
    }

    let isOwner = ownerFirebaseUid && ownerFirebaseUid === String(userId);

    if (!isOwner) {
      const authUser = await User.findOne({ firebaseUid: userId }).select('_id');
      isOwner = !!authUser && String(authUser._id) === ownerObjectId;
    }

    const wasPublic = isCompanyPublic(company);
    const previousLocation = String(company.location || '').trim();
    const previousOpeningHours = String(company.openingHours || '').trim();
    const previousVersion = company.updatedAt instanceof Date ? company.updatedAt.getTime() : 0;
    const previousMediaFingerprint = crypto.createHash('sha256')
      .update(JSON.stringify([company.carouselImages || [], company.galleryImages || []]))
      .digest('hex');
    const hadDeliveryZones = Array.isArray(company.deliveryZones) && company.deliveryZones.length > 0;

    const isSuperAdmin = superAdminMiddleware.isSuperAdmin(req.user);
    const assistanceId = String(typeof req.get === 'function' ? req.get('X-Admin-Assistance-Session') || '' : '').trim();
    const usingAssistance = Boolean(assistanceId) || !isOwner;
    if (!isOwner && !isSuperAdmin) {
      console.warn(`⚠️ Accès refusé: Utilisateur ${userId} tente de modifier l'entreprise ${id} de ${company.ownerId}`);
      return res.status(403).json({ error: 'Accès refusé. Seul le propriétaire peut modifier cette entreprise.' });
    }
    let assistanceSession = null;
    let assistanceActor = null;
    if (usingAssistance) {
      if (!isSuperAdmin) return res.status(403).json({ error: 'Accès réservé au Super Admin.' });
      assistanceActor = await User.findOne({ firebaseUid: userId }).select('_id');
      assistanceSession = assistanceActor && await findActiveAssistanceSession({
        sessionId: assistanceId,
        actorId: assistanceActor._id,
        companyId: id,
      });
      if (!assistanceSession) return res.status(403).json({ error: 'Session d’assistance invalide, expirée ou terminée.' });
    }

    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'deliveryZones')) {
      if (!isProductCatalogCategory(company)) {
        return res.status(400).json({ error: 'Les zones de livraison sont réservées aux entreprises du catalogue produits.' });
      }
    }

    // Construire le payload
    const payload = { ...req.body };

    if (Object.prototype.hasOwnProperty.call(payload, 'bookingSettings')) {
      try {
        payload.bookingSettings = normalizeBookingSettings(payload.bookingSettings, company.bookingSettings);
      } catch (settingsError) {
        return res.status(settingsError.status || 400).json({ error: settingsError.message });
      }
    }

    // Backward compatibility with legacy clients sending `images` for gallery.
    if (payload.galleryImages === undefined && Array.isArray(payload.images)) {
      payload.galleryImages = payload.images;
    }

    // Valider et normaliser les champs modifiables
    const allowedFields = [
      'name',
      'description',
      'phone',
      'email',
      'website',
      'location',
      'neighborhood',
      'city',
      'state',
      'country',
      'latitude',
      'longitude',
      'serviceArea',
      'openingHours',
      'deliveryZones',
      'designPresetId',
      'businessExperience',
      'categoryId',
      'categoryIds',
      'beautyServiceCategories',
      'serviceCategories',
      'bookingSettings',
      'logo',
      'backgroundImage',
      'carouselImages',
      'galleryImages',
      'services',
      'setupStatus',
      'profileValidatedAt',
    ];
    const filteredPayload = {};

    allowedFields.forEach((field) => {
      if (field in payload) {
        filteredPayload[field] = payload[field];
      }
    });

    try {
      const locationFields = normalizeCompanyLocationFields(filteredPayload);
      ['neighborhood', 'city', 'state', 'country'].forEach((field) => {
        if (Object.prototype.hasOwnProperty.call(filteredPayload, field)) filteredPayload[field] = locationFields[field];
      });
      if (Object.prototype.hasOwnProperty.call(filteredPayload, 'serviceArea')) {
        const locationForServiceArea = {
          city: filteredPayload.city ?? company.city,
          state: filteredPayload.state ?? company.state,
          country: filteredPayload.country ?? company.country,
        };
        filteredPayload.serviceArea = normalizeServiceArea(filteredPayload.serviceArea, {
          businessTypeId: company.businessTypeId || company.categoryId,
          categoryIds: filteredPayload.categoryIds || company.categoryIds || [],
          ...locationForServiceArea,
        });
      }
    } catch (validationError) {
      return res.status(validationError.status || 400).json({ error: validationError.message });
    }

    const hasLatitude = Object.prototype.hasOwnProperty.call(filteredPayload, 'latitude');
    const hasLongitude = Object.prototype.hasOwnProperty.call(filteredPayload, 'longitude');
    if (hasLatitude || hasLongitude) {
      const { latitude, longitude } = filteredPayload;
      if (!hasLatitude || !hasLongitude || typeof latitude !== 'number' || typeof longitude !== 'number'
        || !Number.isFinite(latitude) || !Number.isFinite(longitude)
        || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        return res.status(400).json({ error: 'Coordonnées GPS invalides.' });
      }
    } else if (filteredPayload.location !== undefined && String(filteredPayload.location || '').trim() !== previousLocation) {
      filteredPayload.latitude = null;
      filteredPayload.longitude = null;
    }

    if (filteredPayload.designPresetId !== undefined) {
      const normalizedDesignPresetId = normalizeBusinessDesignPresetId(filteredPayload.designPresetId, null);
      if (!normalizedDesignPresetId) {
        return res.status(400).json({ error: `Le style doit être l’un de ces choix : ${BUSINESS_DESIGN_PRESET_IDS.join(', ')}.` });
      }
      filteredPayload.designPresetId = normalizedDesignPresetId;
    }

    if (filteredPayload.businessExperience !== undefined) {
      const companyCategoryId = String(company.businessTypeId || company.categoryId || company.categoryIds?.[0] || '').trim();
      filteredPayload.businessExperience = normalizeBusinessExperience(
        filteredPayload.businessExperience,
        companyCategoryId,
        req.body?.language,
        filteredPayload.businessExperience?.source === 'ai' ? 'ai' : 'template',
      );
    }

    if (filteredPayload.deliveryZones !== undefined) {
      try {
        filteredPayload.deliveryZones = normalizeDeliveryZones(filteredPayload.deliveryZones);
      } catch (validationError) {
        return res.status(400).json({ error: validationError.message });
      }
    }

    if (filteredPayload.openingHours !== undefined) {
      filteredPayload.openingHours = String(filteredPayload.openingHours || '').trim();
      if (filteredPayload.openingHours.length > 180) {
        return res.status(400).json({ error: 'Les horaires sont limités à 180 caractères.' });
      }
    }

    if (filteredPayload.beautyServiceCategories !== undefined) {
      const companyCategoryIds = [
        ...(Array.isArray(company.categoryIds) ? company.categoryIds : []),
        company.categoryId,
        company.businessTypeId,
      ].map((value) => String(value || '').trim());
      if (!companyCategoryIds.includes('3')) {
        return res.status(400).json({ error: 'Les catégories de prestations sont réservées aux entreprises Beauty & Fashion.' });
      }
      if (!Array.isArray(filteredPayload.beautyServiceCategories) || filteredPayload.beautyServiceCategories.length > 12) {
        return res.status(400).json({ error: 'La liste des catégories de prestations est invalide.' });
      }
      const categoryIds = new Set();
      const normalizedBeautyCategories = [];
      for (const category of filteredPayload.beautyServiceCategories) {
        const categoryId = String(category?.id || '').trim();
        const fr = String(category?.fr || '').trim();
        const en = String(category?.en || '').trim();
        if (!/^[a-z0-9_-]{1,36}$/i.test(categoryId) || !fr || !en || fr.length > 36 || en.length > 36 || categoryIds.has(categoryId)) {
          return res.status(400).json({ error: 'Chaque catégorie doit avoir un identifiant unique et un nom en français et en anglais.' });
        }
        categoryIds.add(categoryId);
        normalizedBeautyCategories.push({ id: categoryId, fr, en });
      }
      filteredPayload.beautyServiceCategories = normalizedBeautyCategories;
      if (filteredPayload.serviceCategories === undefined) {
        filteredPayload.serviceCategories = normalizedBeautyCategories;
      }
    }

    if (filteredPayload.serviceCategories !== undefined) {
      let normalizedServiceCategories;
      try {
        normalizedServiceCategories = normalizeServiceCategories(filteredPayload.serviceCategories);
      } catch (validationError) {
        return res.status(400).json({ error: validationError.message });
      }
      const currentCategories = Array.isArray(company.serviceCategories) && company.serviceCategories.length
        ? company.serviceCategories
        : company.beautyServiceCategories || [];
      const requestedIds = new Set(normalizedServiceCategories.map((category) => category.id));
      const removedIds = new Set(currentCategories.map((category) => category.id).filter((id) => !requestedIds.has(id)));
      if ((company.services || []).some((service) => removedIds.has(String(service.categoryId || '')))) {
        return res.status(409).json({ error: 'Réassignez les prestations avant de supprimer une catégorie utilisée.' });
      }
      filteredPayload.serviceCategories = normalizedServiceCategories;
      const companyCategoryIds = [
        ...(Array.isArray(company.categoryIds) ? company.categoryIds : []),
        company.categoryId,
        company.businessTypeId,
      ].map((value) => String(value || '').trim());
      if (companyCategoryIds.includes('3') && filteredPayload.beautyServiceCategories === undefined) {
        filteredPayload.beautyServiceCategories = normalizedServiceCategories;
      }
    }

    // Normalize media arrays to avoid malformed payloads replacing data unexpectedly.
    if (filteredPayload.carouselImages !== undefined) {
      filteredPayload.carouselImages = Array.isArray(filteredPayload.carouselImages)
        ? filteredPayload.carouselImages.map((item) => String(item || '').trim()).filter(Boolean)
        : [];
    }

    if (filteredPayload.galleryImages !== undefined) {
      filteredPayload.galleryImages = Array.isArray(filteredPayload.galleryImages)
        ? filteredPayload.galleryImages.map((item) => String(item || '').trim()).filter(Boolean)
        : [];
    }

    if (process.env.DEBUG_MEDIA === 'true') {
      console.log('[company patch debug]', {
        companyId: id,
        bodyKeys: Object.keys(payload || {}),
        filteredKeys: Object.keys(filteredPayload || {}),
        galleryCount: Array.isArray(filteredPayload.galleryImages) ? filteredPayload.galleryImages.length : null,
        carouselCount: Array.isArray(filteredPayload.carouselImages) ? filteredPayload.carouselImages.length : null,
      });
    }

    if (!Object.keys(filteredPayload).length) {
      return res.status(400).json({
        error: 'Aucun champ modifiable fourni',
        code: 'NO_MUTABLE_FIELDS',
      });
    }

    // Traitement des catégories
    if (filteredPayload.categoryId !== undefined || filteredPayload.categoryIds !== undefined) {
      let parsedCategoryIds = [];
      if (Array.isArray(filteredPayload.categoryIds)) {
        parsedCategoryIds = filteredPayload.categoryIds;
      } else if (typeof filteredPayload.categoryIds === 'string' && filteredPayload.categoryIds.trim()) {
        try {
          const jsonParsed = JSON.parse(filteredPayload.categoryIds);
          parsedCategoryIds = Array.isArray(jsonParsed) ? jsonParsed : filteredPayload.categoryIds.split(',');
        } catch {
          parsedCategoryIds = filteredPayload.categoryIds.split(',');
        }
      }

      const normalizedCategoryIds = [...new Set(
        parsedCategoryIds
          .map((id) => String(id || '').trim())
          .filter(Boolean)
      )];

      const primaryCategoryId = String(filteredPayload.categoryId || normalizedCategoryIds[0] || '').trim();
      if (primaryCategoryId && !normalizedCategoryIds.includes(primaryCategoryId)) {
        normalizedCategoryIds.unshift(primaryCategoryId);
      }

      filteredPayload.categoryId = primaryCategoryId;
      filteredPayload.categoryIds = normalizedCategoryIds;
    }

    // Visibility workflow normalization.
    // Frontend validates with setupStatus="ready" and profileValidatedAt set.
    if (filteredPayload.setupStatus !== undefined || filteredPayload.profileValidatedAt !== undefined) {
      const normalizedSetupStatus = String(filteredPayload.setupStatus || '').trim().toLowerCase();
      const hasValidationDate =
        filteredPayload.profileValidatedAt !== null &&
        String(filteredPayload.profileValidatedAt || '').trim() !== '';

      if (normalizedSetupStatus === 'ready' || hasValidationDate) {
        filteredPayload.setupStatus = 'ready';
        filteredPayload.profileValidatedAt = hasValidationDate
          ? new Date(filteredPayload.profileValidatedAt)
          : new Date();
        filteredPayload.isDraft = false;
      } else {
        filteredPayload.setupStatus = 'draft';
        filteredPayload.profileValidatedAt = null;
        filteredPayload.isDraft = true;
      }
    }

    if (assistanceSession) {
      const attemptRecorded = await logAuditEvent(req, {
        companyId: company._id,
        scope: 'platform',
        actorId: assistanceActor._id,
        action: 'company.update_attempt',
        entityType: 'company',
        entityId: String(company._id),
        changedFields: Object.keys(filteredPayload),
        reason: assistanceSession.reason,
        assistanceSessionId: assistanceSession._id,
      });
      if (!attemptRecorded) return res.status(503).json({ error: 'Modification refusée : journal d’audit indisponible.' });
      const activeSession = await findActiveAssistanceSession({ sessionId: assistanceId, actorId: assistanceActor._id, companyId: id });
      if (!activeSession) return res.status(403).json({ error: 'Session d’assistance expirée ou terminée.' });
    }

    // Mettre à jour
    const updatedCompany = await Company.findByIdAndUpdate(
      id,
      { $set: filteredPayload },
      { new: true, runValidators: true }
    );

    if (!updatedCompany) {
      return res.status(404).json({ error: 'Impossible de mettre à jour l\'entreprise' });
    }

    if (assistanceSession) {
      const auditRecorded = await logAuditEvent(req, {
        companyId: updatedCompany._id,
        scope: 'platform',
        actorId: assistanceActor._id,
        action: 'company.update',
        entityType: 'company',
        entityId: String(updatedCompany._id),
        changedFields: Object.keys(filteredPayload),
        reason: assistanceSession.reason,
        assistanceSessionId: assistanceSession._id,
      });
      if (!auditRecorded) return res.status(500).json({ error: 'La boutique a été modifiée, mais l’audit de l’intervention a échoué.' });
    }

    if (!wasPublic && isCompanyPublic(updatedCompany)) {
      try {
        await businessEventEngine.publish({
          eventId: `business:${updatedCompany._id}:created-public`,
          eventType: 'BUSINESS_CREATED',
          businessId: updatedCompany._id,
          userId: updatedCompany.ownerId,
          metadata: {
            name: String(updatedCompany.name || '').slice(0, 120),
            categoryId: String(updatedCompany.categoryId || ''),
            categoryIds: Array.isArray(updatedCompany.categoryIds) ? updatedCompany.categoryIds.map(String).slice(0, 20) : [],
            businessTypeId: String(updatedCompany.businessTypeId || ''),
          },
          priority: 'high',
          source: 'companies.patch',
        });
      } catch (eventError) {
        console.error('BUSINESS_CREATED event persistence failed:', eventError?.message || eventError);
      }
    }

    const nextLocation = String(updatedCompany.location || '').trim();
    if (wasPublic && isCompanyPublic(updatedCompany) && previousLocation !== nextLocation) {
      const locationDigest = crypto.createHash('sha256').update(`${previousLocation}\0${nextLocation}`).digest('hex').slice(0, 16);
      try {
        await businessEventEngine.publish({
          eventId: `business:${updatedCompany._id}:location:${previousVersion}:${locationDigest}`,
          eventType: 'BUSINESS_LOCATION_CHANGED',
          businessId: updatedCompany._id,
          userId: updatedCompany.ownerId,
          priority: 'high',
          source: 'companies.patch',
          metadata: {
            previousLocation: previousLocation.slice(0, 300),
            location: nextLocation.slice(0, 300),
          },
        });
      } catch (eventError) {
        console.error('BUSINESS_LOCATION_CHANGED event persistence failed:', eventError?.message || eventError);
      }
    }

    const nextOpeningHours = String(updatedCompany.openingHours || '').trim();
    if (wasPublic && isCompanyPublic(updatedCompany) && previousOpeningHours !== nextOpeningHours) {
      const hoursDigest = crypto.createHash('sha256').update(`${previousOpeningHours}\0${nextOpeningHours}`).digest('hex').slice(0, 16);
      try {
        await businessEventEngine.publish({
          eventId: `business:${updatedCompany._id}:hours:${previousVersion}:${hoursDigest}`,
          eventType: 'BUSINESS_HOURS_CHANGED',
          businessId: updatedCompany._id,
          userId: updatedCompany.ownerId,
          priority: 'normal',
          source: 'companies.patch',
          metadata: { openingHours: nextOpeningHours.slice(0, 180) },
        });
      } catch (eventError) {
        console.error('BUSINESS_HOURS_CHANGED event persistence failed:', eventError?.message || eventError);
      }
    }

    if (wasPublic && isCompanyPublic(updatedCompany)) {
      const nextMediaFingerprint = crypto.createHash('sha256')
        .update(JSON.stringify([updatedCompany.carouselImages || [], updatedCompany.galleryImages || []]))
        .digest('hex');
      if (previousMediaFingerprint !== nextMediaFingerprint) {
        try {
          const mediaDigest = nextMediaFingerprint.slice(0, 16);
          await businessEventEngine.publish({
            eventId: `business:${updatedCompany._id}:media:${previousVersion}:${mediaDigest}`,
            eventType: 'BUSINESS_MEDIA_UPDATED',
            businessId: updatedCompany._id,
            userId: updatedCompany.ownerId,
            priority: 'normal',
            source: 'companies.patch',
            metadata: {
              carouselCount: Array.isArray(updatedCompany.carouselImages) ? updatedCompany.carouselImages.length : 0,
              galleryCount: Array.isArray(updatedCompany.galleryImages) ? updatedCompany.galleryImages.length : 0,
            },
          });
        } catch (eventError) {
          console.error('BUSINESS_MEDIA_UPDATED event persistence failed:', eventError?.message || eventError);
        }
      }

      const hasDeliveryZones = Array.isArray(updatedCompany.deliveryZones) && updatedCompany.deliveryZones.length > 0;
      if (!hadDeliveryZones && hasDeliveryZones) {
        try {
          await businessEventEngine.publish({
            eventId: `business:${updatedCompany._id}:delivery-enabled:${previousVersion}`,
            eventType: 'DELIVERY_ENABLED',
            businessId: updatedCompany._id,
            userId: updatedCompany.ownerId,
            priority: 'normal',
            source: 'companies.patch',
            metadata: { deliveryZoneCount: updatedCompany.deliveryZones.length },
          });
        } catch (eventError) {
          console.error('DELIVERY_ENABLED event persistence failed:', eventError?.message || eventError);
        }
      }
    }

    console.log(`✅ Entreprise ${id} mise à jour par l'utilisateur ${userId}`);
    res.json(updatedCompany);
  } catch (err) {
    console.error('❌ Erreur PATCH /companies/:id', {
      error: err.message,
      userId: req.user?.uid,
      companyId: req.params.id,
    });
    res.status(500).json({
      error: 'Impossible de mettre à jour l\'entreprise. Veuillez réessayer.',
      code: 'PATCH_FAILED',
    });
  }
});

/* ──────────────────────────────────────────────
   DELETE /companies/:id → supprimer une entreprise
────────────────────────────────────────────── */
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.uid;

    const authUser = await User.findOne({ firebaseUid: userId }).select('_id');
    if (!authUser) {
      return res.status(404).json({ error: 'Utilisateur introuvable' });
    }

    // Validation de l'ID
    if (!id || !id.match(/^[0-9a-fA-F]{24}$/)) {
      return res.status(400).json({ error: 'ID d\'entreprise invalide' });
    }

    // Rechercher l'entreprise
    const company = await Company.findById(id);
    if (!company) {
      return res.status(404).json({ error: 'Entreprise non trouvée' });
    }
    if (company.archive?.archivedAt) {
      return res.status(403).json({ error: 'Cette entreprise est archivée. Contactez le support avant toute suppression.' });
    }

    // Vérifier la propriété
    const ownerIdStr = String(company.ownerId);
    if (ownerIdStr !== String(authUser._id)) {
      console.warn(`⚠️ Accès refusé: Utilisateur ${userId} tente de supprimer l'entreprise ${id} de ${ownerIdStr}`);
      return res.status(403).json({ error: 'Accès refusé. Seul le propriétaire peut supprimer cette entreprise.' });
    }

    await require('../services/marketplaceApplicationService').removeMarketplaceApplications({ companyIds: [company._id] });
    await removePublicationViews({ companyIds: [company._id] });

    // Supprimer l'entreprise
    await Company.findByIdAndDelete(id);

    console.log(`✅ Entreprise ${id} (${company.name}) supprimée par l'utilisateur ${userId}`);
    res.json({
      success: true,
      message: 'Entreprise supprimée avec succès',
      deletedId: id,
    });
  } catch (err) {
    console.error('❌ Erreur DELETE /companies/:id', {
      error: err.message,
      userId: req.user?.uid,
      companyId: req.params.id,
    });
    res.status(500).json({
      error: 'Impossible de supprimer l\'entreprise. Veuillez réessayer.',
      code: 'DELETE_FAILED',
    });
  }
});

/* ══════════════════════════════════════════════
   SERVICES
══════════════════════════════════════════════ */

/* ──────────────────────────────────────────────
   POST /companies/:id/services → ajouter un service
────────────────────────────────────────────── */
router.post('/:id/services', authMiddleware, async (req, res) => {
  try {
    const owned = await resolveOwnedCompany(req, req.params.id);
    if (owned.error) {
      return res.status(owned.error.status).json({ error: owned.error.message });
    }
    const company = owned.company;

    const { name, price, image, imageSource, images, video, description, categoryId, category } = req.body;
    let vehicleFields;
    try {
      vehicleFields = normalizeVehicleServiceFields(req.body);
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
    const serviceImages = Array.isArray(images) ? images.map((value) => String(value || '').trim()).filter(Boolean).slice(0, 10) : [];
    const primaryImage = String(image || serviceImages[0] || '').trim();
    if (primaryImage && !serviceImages.includes(primaryImage)) serviceImages.unshift(primaryImage);
    company.services.push({
      name,
      ...vehicleFields,
      price,
      image: primaryImage,
      imageSource: imageSource === 'owner' && primaryImage ? 'owner' : imageSource === 'industry-template' ? 'industry-template' : '',
      images: serviceImages,
      video,
      description,
      categoryId: String(categoryId || '').trim(),
      category: String(category || '').trim().slice(0, 36),
    });
    await company.save();

    const newService = company.services[company.services.length - 1];
    if (isCompanyPublic(company)) {
      try {
        await businessEventEngine.publish({
          eventId: `service:${newService._id}:created`,
          eventType: 'SERVICE_CREATED',
          businessId: company._id,
          userId: owned.ownerId,
          priority: 'normal',
          source: 'companies.services.create',
          metadata: {
            serviceId: String(newService._id),
            name: String(newService.name || '').slice(0, 120),
            category: String(newService.category || '').slice(0, 36),
          },
        });
      } catch (eventError) {
        console.error('SERVICE_CREATED event persistence failed:', eventError?.message || eventError);
      }
    }
    res.status(201).json(newService);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   PATCH /companies/:id/services/:serviceId → modifier un service
────────────────────────────────────────────── */
router.patch('/:id/services/:serviceId', authMiddleware, async (req, res) => {
  try {
    const owned = await resolveOwnedCompany(req, req.params.id);
    if (owned.error) {
      return res.status(owned.error.status).json({ error: owned.error.message });
    }
    const company = owned.company;

    const service = company.services.id(req.params.serviceId);
    if (!service) return res.status(404).json({ error: 'Service introuvable' });

    const { name, price, image, imageSource, images, video, description, categoryId, category } = req.body;
    let vehicleFields;
    try {
      vehicleFields = normalizeVehicleServiceFields(req.body);
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
    if (name !== undefined) service.name = name;
    Object.entries(vehicleFields).forEach(([field, value]) => {
      if (field in req.body) service[field] = value;
    });
    if (imageSource !== undefined) service.imageSource = imageSource === 'owner' && (image || service.image) ? 'owner' : imageSource === 'industry-template' ? 'industry-template' : '';
    if (price !== undefined) service.price = price;
    if (images !== undefined) {
      const serviceImages = Array.isArray(images) ? images.map((value) => String(value || '').trim()).filter(Boolean).slice(0, 10) : [];
      const primaryImage = String(image !== undefined ? image || '' : service.image || serviceImages[0] || '').trim();
      if (primaryImage && !serviceImages.includes(primaryImage)) serviceImages.unshift(primaryImage);
      service.images = serviceImages;
      service.image = primaryImage || serviceImages[0] || '';
    } else if (image !== undefined) {
      service.image = image;
      if (image && !service.images?.includes(image)) service.images = [image, ...(service.images || [])].slice(0, 10);
    }
    if (video !== undefined) service.video = video;
    if (description !== undefined) service.description = description;
    if (categoryId !== undefined) service.categoryId = String(categoryId || '').trim();
    if (category !== undefined) service.category = String(category || '').trim().slice(0, 36);

    await company.save();
    res.json(service);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   DELETE /companies/:id/services/:serviceId → supprimer un service
────────────────────────────────────────────── */
router.delete('/:id/services/:serviceId', authMiddleware, async (req, res) => {
  try {
    const owned = await resolveOwnedCompany(req, req.params.id);
    if (owned.error) {
      return res.status(owned.error.status).json({ error: owned.error.message });
    }
    const company = owned.company;

    company.services = company.services.filter(
      s => s._id.toString() !== req.params.serviceId
    );

    await company.save();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;