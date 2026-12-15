const express = require('express');
const mongoose = require('mongoose');
const fs = require('fs').promises;
const Company = require('../models/company');
const MarketplaceListing = require('../models/MarketplaceListing');
const MarketplaceListingView = require('../models/MarketplaceListingView');
const MarketplaceApplication = require('../models/MarketplaceApplication');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const Employee = require('../models/Employee');
const authMiddleware = require('../middleware/authMiddleware');
const { documentUpload } = require('../middleware/upload');
const imageUpload = require('../middleware/upload');
const { resolveCompanyAccess } = require('../services/rbacService');
const { validatePrivateDocumentFile } = require('../services/businessDocumentService');
const { createPrivateDocumentDownloadUrl, removePrivateDocument, storePrivateDocument, storeUploadedFile } = require('../services/mediaService');
const { normalizeMarketplaceApplication, notifyMarketplaceApplication } = require('../services/marketplaceApplicationService');
const { logAuditEvent } = require('../services/auditLogService');
const { normalizePagination } = require('../services/customerService');
const {
  activeListingExpiryFilter,
  buildPublicListingFilter,
  computeListingExpiry,
  isListingExpired,
  normalizeMarketplaceListing,
} = require('../services/marketplaceListingService');

const router = express.Router();

function isPublicCompany(company) {
  return Boolean(company?.profileValidatedAt || company?.setupStatus === 'ready');
}

async function getPublicListingAccess() {
  const companies = await Company.find({
    $or: [{ setupStatus: 'ready' }, { profileValidatedAt: { $ne: null } }],
  }).select('_id').lean();
  return { companyId: { $in: companies.map((company) => company._id) } };
}

function sendValidationError(res, error) {
  return res.status(error.status || 400).json({ error: error.message });
}

router.get('/public', async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = buildPublicListingFilter(req.query);
    filter.$and = [await getPublicListingAccess(), ...(filter.$and || [])];
    const [listings, total] = await Promise.all([
      MarketplaceListing.find(filter)
        .select('-likedBy')
        .populate('companyId', 'name logo location phone email website')
        .sort({ publishedAt: -1, createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      MarketplaceListing.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: listings,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les annonces Marketplace.' });
  }
});

router.get('/public/listing/:listingId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) {
      return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    }
    const listing = await MarketplaceListing.findOne({ _id: req.params.listingId, status: 'active', $and: [activeListingExpiryFilter()] })
      .select('-likedBy')
      .populate({
        path: 'companyId',
        select: 'name logo location phone email website categoryId categoryIds businessTypeId platformConfig setupStatus profileValidatedAt',
      })
      .lean();
    if (!listing || !isPublicCompany(listing.companyId)) {
      return res.status(404).json({ error: 'Annonce introuvable.' });
    }
    listing.companyId = {
      _id: listing.companyId._id,
      name: listing.companyId.name,
      logo: listing.companyId.logo,
      location: listing.companyId.location,
      phone: listing.companyId.phone,
      email: listing.companyId.email,
      website: listing.companyId.website,
    };
    return res.json({ success: true, data: listing });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger cette annonce.' });
  }
});

router.get('/public/favorites', authMiddleware, async (req, res) => {
  try {
    const listingAccess = await getPublicListingAccess();
    const listings = await MarketplaceListing.find({ status: 'active', likedBy: req.user.uid, $and: [listingAccess, activeListingExpiryFilter()] })
      .select('_id')
      .lean();
    return res.json({ success: true, data: listings.map((listing) => String(listing._id)) });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger vos favoris.' });
  }
});

router.post('/public/:listingId/favorite', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) {
      return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    }
    const base = { _id: req.params.listingId, status: 'active', $and: [activeListingExpiryFilter()] };
    const candidate = await MarketplaceListing.findOne(base).select('companyId listingType').lean();
    if (!candidate) return res.status(404).json({ error: 'Annonce introuvable.' });
    const company = await Company.findById(candidate.companyId)
      .select('name logo location phone email website categoryId categoryIds businessTypeId platformConfig setupStatus profileValidatedAt')
      .lean();
    if (!isPublicCompany(company)) {
      return res.status(404).json({ error: 'Annonce introuvable.' });
    }
    let listing = await MarketplaceListing.findOneAndUpdate(
      { ...base, likedBy: { $ne: req.user.uid } },
      { $addToSet: { likedBy: req.user.uid }, $inc: { likesCount: 1 } },
      { new: true, timestamps: false },
    ).select('likesCount').lean();
    let liked = true;
    if (!listing) {
      listing = await MarketplaceListing.findOneAndUpdate(
        { ...base, likedBy: req.user.uid },
        { $pull: { likedBy: req.user.uid }, $inc: { likesCount: -1 } },
        { new: true, timestamps: false },
      ).select('likesCount').lean();
      liked = false;
    }
    if (!listing) return res.status(404).json({ error: 'Annonce introuvable.' });
    return res.json({ success: true, liked, likesCount: Math.max(0, listing.likesCount || 0) });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de mettre à jour le favori.' });
  }
});

router.use(authMiddleware);

router.post('/:listingId/view', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    const [user, listing] = await Promise.all([
      User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean(),
      MarketplaceListing.findOne({ _id: req.params.listingId, status: 'active', $and: [activeListingExpiryFilter()] }).select('_id companyId createdBy').lean(),
    ]);
    if (!user || !listing) return res.status(404).json({ error: 'Annonce introuvable.' });
    const company = await Company.findById(listing.companyId).select('ownerId setupStatus profileValidatedAt').lean();
    if (!isPublicCompany(company)) return res.status(404).json({ error: 'Annonce introuvable.' });
    if (String(company.ownerId) === String(user._id) || String(listing.createdBy) === String(user._id)) return res.json({ success: true, counted: false });
    if (await Employee.exists({ companyId: listing.companyId, userId: user._id, status: 'active' })) return res.json({ success: true, counted: false });
    try {
      const result = await MarketplaceListingView.updateOne(
        { listingId: listing._id, userId: user._id },
        { $setOnInsert: { listingId: listing._id, companyId: listing.companyId, userId: user._id, viewedAt: new Date() } },
        { upsert: true },
      );
      return res.json({ success: true, counted: Boolean(result.upsertedCount) });
    } catch (error) {
      if (error?.code === 11000) return res.json({ success: true, counted: false });
      throw error;
    }
  } catch (_) {
    return res.status(500).json({ error: 'Impossible d’enregistrer la consultation.' });
  }
});

router.post('/company/:companyId/image', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId: req.params.companyId, permission: 'marketplace:manage' });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    return next();
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de vérifier les droits de publication.' });
  }
}, (req, res, next) => {
  imageUpload.single('image')(req, res, (error) => {
    if (error) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: error.message });
    return next();
  });
}, imageUpload.validate, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Aucune image reçue.' });
    const url = await storeUploadedFile(req.file, { folder: 'goon/marketplace', localPrefix: '/uploads/' });
    if (!url || (process.env.NODE_ENV === 'production' && url.startsWith('/uploads/'))) {
      await fs.unlink(req.file.path).catch(() => {});
      return res.status(503).json({ error: 'Le stockage des images est indisponible.' });
    }
    return res.status(201).json({ success: true, url });
  } catch (_) {
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
    return res.status(500).json({ error: 'Impossible d’ajouter l’image.' });
  }
});

router.post('/:listingId/applications', (req, res, next) => {
  documentUpload.single('resume')(req, res, (error) => {
    if (error) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: error.message });
    return next();
  });
}, async (req, res) => {
  let uploadedAsset;
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    const listing = await MarketplaceListing.findOne({ _id: req.params.listingId, listingType: 'job', status: 'active', $and: [activeListingExpiryFilter()] }).lean();
    const company = listing && await Company.findById(listing.companyId).lean();
    if (!listing || !isPublicCompany(company)) return res.status(404).json({ error: 'Offre introuvable.' });
    const input = normalizeMarketplaceApplication(req.body);
    if (!req.file) return res.status(400).json({ error: 'Ajoutez votre CV au format PDF ou TXT.' });
    const fileInfo = validatePrivateDocumentFile({ originalName: req.file.originalname, mimeType: req.file.mimetype, buffer: await fs.readFile(req.file.path) });
    if (await MarketplaceApplication.exists({ listingId: listing._id, applicantUid: req.user.uid })) return res.status(409).json({ error: 'Vous avez déjà postulé à cette offre.' });
    uploadedAsset = await storePrivateDocument(req.file);
    const application = await MarketplaceApplication.create({ ...input, listingId: listing._id, companyId: listing.companyId, applicantUid: req.user.uid, resumeName: String(req.file.originalname).trim().slice(0, 180), resumePublicId: uploadedAsset.publicId, resumeFormat: fileInfo.format });
    try {
      await notifyMarketplaceApplication({ application, listing, company });
    } catch (notificationError) {
      console.error('Marketplace application notification failed:', notificationError?.message || notificationError);
    }
    return res.status(201).json({ success: true });
  } catch (error) {
    if (uploadedAsset?.publicId) await removePrivateDocument(uploadedAsset.publicId).catch(() => {});
    if (error.code === 11000) return res.status(409).json({ error: 'Vous avez déjà postulé à cette offre.' });
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible d’envoyer la candidature.' });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
  }
});

async function authorizeApplications(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    const listing = await MarketplaceListing.findOne({ _id: req.params.listingId, listingType: 'job' }).lean();
    if (!listing) return res.status(404).json({ error: 'Offre introuvable.' });
    const access = await resolveCompanyAccess({ firebaseUid: req.user.uid, companyId: listing.companyId, permission: 'marketplace:manage' });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    req.applicationListing = listing;
    return next();
  } catch (_) {
    return res.status(500).json({ error: 'Impossible d’accéder aux candidatures.' });
  }
}

router.get('/:listingId/applications', authorizeApplications, async (req, res) => {
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = { listingId: req.applicationListing._id };
    const [applications, total] = await Promise.all([
      MarketplaceApplication.find(filter).select('-applicantUid').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      MarketplaceApplication.countDocuments(filter),
    ]);
    return res.json({ success: true, data: applications, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger les candidatures.' });
  }
});

router.patch('/:listingId/applications/:applicationId', authorizeApplications, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.applicationId) || !['received', 'reviewing', 'accepted', 'declined'].includes(req.body.status)) return res.status(400).json({ error: 'Statut invalide.' });
    const application = await MarketplaceApplication.findOneAndUpdate({ _id: req.params.applicationId, listingId: req.applicationListing._id }, { status: req.body.status }, { new: true }).select('-applicantUid').lean();
    if (!application) return res.status(404).json({ error: 'Candidature introuvable.' });
    return res.json({ success: true, data: application });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de modifier la candidature.' });
  }
});

router.get('/:listingId/applications/:applicationId/resume', authorizeApplications, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.applicationId)) return res.status(400).json({ error: 'Identifiant de candidature invalide.' });
    const application = await MarketplaceApplication.findOne({ _id: req.params.applicationId, listingId: req.applicationListing._id }).select('+resumePublicId').lean();
    if (!application) return res.status(404).json({ error: 'Candidature introuvable.' });
    return res.json({ success: true, ...createPrivateDocumentDownloadUrl(application.resumePublicId, application.resumeFormat) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de télécharger le CV.' });
  }
});

router.get('/:listingId/viewings', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    const listing = await MarketplaceListing.findOne({ _id: req.params.listingId, listingType: 'property' }).select('companyId').lean();
    if (!listing) return res.status(404).json({ error: 'Annonce introuvable.' });
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId: listing.companyId, permission: 'appointments:read' });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = { companyId: listing.companyId, marketplaceListingId: listing._id };
    const [viewings, total] = await Promise.all([
      Appointment.find(filter).select('senderId message date status createdAt').populate('senderId', 'name').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Appointment.countDocuments(filter),
    ]);
    return res.json({ success: true, data: viewings, pagination: { page, limit, total, pages: Math.ceil(total / limit) }, capabilities: { canManage: access.isOwner || Boolean(access.role?.permissions?.includes('appointments:manage')) } });
  } catch (_) {
    return res.status(500).json({ error: 'Impossible de charger les demandes de visite.' });
  }
});

router.get('/company/:companyId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'marketplace:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = { companyId: access.company._id };
    if (['draft', 'active', 'archived'].includes(String(req.query.status || '').trim())) filter.status = req.query.status;
    const [listings, total] = await Promise.all([
      MarketplaceListing.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      MarketplaceListing.countDocuments(filter),
    ]);
    const listingIds = listings.map((listing) => listing._id);
    const counts = listingIds.length ? await MarketplaceListingView.aggregate([
      { $match: { companyId: access.company._id, listingId: { $in: listingIds } } },
      { $group: { _id: '$listingId', count: { $sum: 1 } } },
    ]) : [];
    const views = new Map(counts.map((row) => [String(row._id), Number(row.count) || 0]));
    return res.json({
      success: true,
      data: listings.map((listing) => ({ ...listing, viewCount: views.get(String(listing._id)) || 0, expired: isListingExpired(listing) })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      capabilities: { canManage: access.isOwner || access.role?.permissions?.includes('marketplace:manage'), canPublishOtherTypes: true },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les annonces de l’entreprise.' });
  }
});

router.post('/company/:companyId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'marketplace:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    let input;
    try {
      input = normalizeMarketplaceListing(req.body, { allowStatus: true });
    } catch (error) {
      return sendValidationError(res, error);
    }
    if (input.status === 'active' && !isPublicCompany(access.company)) {
      return res.status(400).json({ error: 'Validez le profil de l’entreprise avant de publier une annonce.' });
    }
    const listing = await MarketplaceListing.create({
      ...input,
      companyId: access.company._id,
      createdBy: access.user._id,
      updatedBy: access.user._id,
    });
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'marketplace_listing.create',
      entityType: 'marketplace_listing',
      entityId: listing._id,
      changedFields: Object.keys(input),
    });
    return res.status(201).json({ success: true, data: listing });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de créer l’annonce.' });
  }
});

router.patch('/:listingId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) {
      return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    }
    const listing = await MarketplaceListing.findById(req.params.listingId);
    if (!listing) return res.status(404).json({ error: 'Annonce introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: listing.companyId,
      permission: 'marketplace:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    let input;
    try {
      input = normalizeMarketplaceListing({ ...listing.toObject(), ...req.body }, { allowStatus: true });
    } catch (error) {
      return sendValidationError(res, error);
    }
    if (input.status === 'active' && !isPublicCompany(access.company)) {
      return res.status(400).json({ error: 'Validez le profil de l’entreprise avant de publier une annonce.' });
    }
    Object.assign(listing, input, { updatedBy: access.user._id });
    await listing.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'marketplace_listing.update',
      entityType: 'marketplace_listing',
      entityId: listing._id,
      changedFields: Object.keys(input),
    });
    return res.json({ success: true, data: listing });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de modifier l’annonce.' });
  }
});

router.post('/:listingId/renew', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) {
      return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    }
    const listing = await MarketplaceListing.findById(req.params.listingId);
    if (!listing) return res.status(404).json({ error: 'Annonce introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: listing.companyId,
      permission: 'marketplace:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (listing.status !== 'active') {
      return res.status(409).json({ error: 'Seules les annonces publiées peuvent être renouvelées.' });
    }
    if (!isPublicCompany(access.company)) {
      return res.status(400).json({ error: 'Validez le profil de l’entreprise avant de publier une annonce.' });
    }
    const publishedAt = new Date();
    listing.publishedAt = publishedAt;
    listing.expiresAt = computeListingExpiry(listing.listingType, publishedAt);
    listing.expiryReminderSentAt = null;
    listing.updatedBy = access.user._id;
    await listing.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'marketplace_listing.renew',
      entityType: 'marketplace_listing',
      entityId: listing._id,
      changedFields: ['expiresAt'],
    });
    return res.json({ success: true, data: listing });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de renouveler l’annonce.' });
  }
});

router.delete('/:listingId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) {
      return res.status(400).json({ error: 'Identifiant d’annonce invalide.' });
    }
    const listing = await MarketplaceListing.findById(req.params.listingId);
    if (!listing) return res.status(404).json({ error: 'Annonce introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: listing.companyId,
      permission: 'marketplace:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    listing.status = 'archived';
    listing.publishedAt = null;
    listing.updatedBy = access.user._id;
    await listing.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'marketplace_listing.archive',
      entityType: 'marketplace_listing',
      entityId: listing._id,
      changedFields: ['status'],
    });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’archiver l’annonce.' });
  }
});

module.exports = router;