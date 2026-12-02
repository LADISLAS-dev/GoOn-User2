const User = require('../models/User');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const BusinessFollower = require('../models/BusinessFollower');
const UserBusinessInterestSignal = require('../models/UserBusinessInterestSignal');
const BusinessActivityFeedEntry = require('../models/BusinessActivityFeedEntry');
const UserHiddenBusiness = require('../models/UserHiddenBusiness');
const { buildServiceAreaFilter } = require('../utils/serviceAreaFilter');
const PromotionCoupon = require('../models/PromotionCoupon');
const { buildCategoryAffinity } = require('./recommendationService');
const { getCompanyModuleKeys } = require('./businessModuleService');

const INTEREST_WINDOW_DAYS = 90;
const MAX_SOURCE_SIGNALS = 5000;
const MAX_CANDIDATE_COMPANIES = 300;
const MAX_FEED_ENTRIES = 100;
const MAX_NEARBY_CANDIDATE_RADIUS_KM = 100;

function isValidCoordinates(latitude, longitude) {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90
    && longitude >= -180 && longitude <= 180;
}

function distanceBetweenCoordinatesKm(from, to) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const fromLatitude = radians(from.latitude);
  const toLatitude = radians(to.latitude);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, value)));
}

function categoryIds(company) {
  return [...new Set([
    ...(Array.isArray(company?.categoryIds) ? company.categoryIds : []),
    company?.categoryId,
    company?.businessTypeId,
  ].map((value) => String(value || '').trim()).filter(Boolean))];
}

function createBusinessDiscoveryFeedService({
  users = User,
  companies = Company,
  employees = Employee,
  followers = BusinessFollower,
  hiddenBusinesses = UserHiddenBusiness,
  signals = UserBusinessInterestSignal,
  entries = BusinessActivityFeedEntry,
  promotions = PromotionCoupon,
  now = () => new Date(),
} = {}) {
  return {
    async getPersonalizedFeed(firebaseUid, { limit = 20, latitude, longitude, city = '', state = '', country = '', respectServiceArea = false } = {}) {
      const user = await users.findOne({ firebaseUid }).select('_id').lean();
      if (!user) {
        const error = new Error('Authenticated user not found');
        error.status = 404;
        throw error;
      }

      const currentTime = now();
      const interestSince = new Date(currentTime.getTime() - (INTEREST_WINDOW_DAYS * 24 * 60 * 60 * 1000));
      const [signalRows, followRows, hiddenRows, employeeRows, ownedRows] = await Promise.all([
        signals.find({
          userId: user._id,
          delta: { $gt: 0 },
          occurredAt: { $gte: interestSince },
        }).select('businessId signalType delta occurredAt').limit(MAX_SOURCE_SIGNALS).lean(),
        followers.find({ userId: user._id }).select('companyId').lean(),
        hiddenBusinesses.find({ userId: user._id }).select('companyId').lean(),
        employees.find({ userId: user._id, status: 'active' }).select('companyId').lean(),
        companies.find({ ownerId: user._id }).select('_id').lean(),
      ]);

      const followedIds = new Set(followRows.map((row) => String(row.companyId || '')).filter(Boolean));
      const coordinates = isValidCoordinates(latitude, longitude) ? { latitude, longitude } : null;
      const serviceAreaFilter = respectServiceArea ? buildServiceAreaFilter({ ...coordinates, city, state, country }) : null;
      const signalBusinessIds = [...new Set(signalRows.map((row) => String(row.businessId || '')).filter(Boolean))];
      const sourceIds = [...new Set([...followedIds, ...signalBusinessIds])];
      const sourceCompanies = sourceIds.length
        ? await companies.find({ _id: { $in: sourceIds } }).select('_id categoryId categoryIds businessTypeId').lean()
        : [];
      const businessesById = new Map(sourceCompanies.map((company) => [String(company._id), company]));
      const affinity = buildCategoryAffinity(signalRows, businessesById, currentTime);
      const categories = [...affinity.keys()];
      const excludedCompanyIds = [
        user._id,
        ...employeeRows.map((row) => row.companyId),
        ...ownedRows.map((row) => row._id),
        ...hiddenRows.map((row) => row.companyId),
      ].filter(Boolean);
      const relevantConditions = [
        ...(sourceIds.length ? [{ _id: { $in: sourceIds } }] : []),
        ...(categories.length ? [
          { categoryId: { $in: categories } },
          { categoryIds: { $in: categories } },
          { businessTypeId: { $in: categories } },
        ] : []),
        ...(coordinates ? [{
          latitude: { $gte: Math.max(-90, coordinates.latitude - (MAX_NEARBY_CANDIDATE_RADIUS_KM / 111.32)), $lte: Math.min(90, coordinates.latitude + (MAX_NEARBY_CANDIDATE_RADIUS_KM / 111.32)) },
          longitude: { $gte: coordinates.longitude - (MAX_NEARBY_CANDIDATE_RADIUS_KM / 80), $lte: coordinates.longitude + (MAX_NEARBY_CANDIDATE_RADIUS_KM / 80) },
        }] : []),
      ];
      const candidates = await companies.find({
        _id: { $nin: excludedCompanyIds },
        $or: [
          { setupStatus: 'ready' },
          { profileValidatedAt: { $type: 'date' } },
          { isVerified: true },
          { isDraft: { $ne: true }, 'carouselImages.0': { $exists: true }, 'services.1': { $exists: true } },
        ],
        ...(serviceAreaFilter ? { $and: [serviceAreaFilter, { 'archive.archivedAt': null }] } : relevantConditions.length ? { $and: [{ $or: relevantConditions }] } : {}),
      }).select('_id name logo categoryId categoryIds businessTypeId enabledModules createdAt latitude longitude')
        .sort({ createdAt: -1, _id: -1 })
        .limit(MAX_CANDIDATE_COMPANIES)
        .lean();

      const candidateIds = candidates.map((company) => company._id);
      if (!candidateIds.length) return [];
      const followerRowsForCandidates = typeof followers.aggregate === 'function'
        ? await followers.aggregate([
          { $match: { companyId: { $in: candidateIds } } },
          { $group: { _id: '$companyId', count: { $sum: 1 } } },
        ])
        : [];
      const followerCounts = new Map(followerRowsForCandidates.map((row) => [String(row._id), Number(row.count) || 0]));
      const entryLimit = Math.max(1, Math.min(MAX_FEED_ENTRIES, Number(limit) || 20));
      const feedRows = await entries.find({
        companyId: { $in: candidateIds },
        active: true,
        visibleFrom: { $lte: currentTime },
        $and: [{ $or: [{ expiresAt: null }, { expiresAt: { $gt: currentTime } }] }],
      }).sort({ eventAt: -1, _id: -1 }).limit(MAX_FEED_ENTRIES * 3).lean();

      const promotionCompanyIds = candidates
        .filter((company) => getCompanyModuleKeys(company).includes('promotions'))
        .map((company) => company._id);
      const promotionRows = promotionCompanyIds.length
        ? await promotions.find({
          companyId: { $in: promotionCompanyIds },
          status: 'active',
          $and: [
            { $or: [{ startsAt: null }, { startsAt: { $exists: false } }, { startsAt: { $lte: currentTime } }] },
            { $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: currentTime } }] },
          ],
        }).sort({ createdAt: -1, _id: -1 }).limit(MAX_FEED_ENTRIES * 3).lean()
        : [];
      const representedPromotionIds = new Set(feedRows
        .filter((entry) => entry.eventType === 'PROMOTION_CREATED')
        .map((entry) => String(entry.entityId)));
      const missingPromotionRows = promotionRows
        .filter((promotion) => {
          const promotionId = String(promotion._id);
          const hasCapacity = promotion.maxRedemptions == null
            || Number(promotion.redemptionCount || 0) + Number(promotion.reservedCount || 0) < Number(promotion.maxRedemptions);
          return hasCapacity && !representedPromotionIds.has(promotionId);
        })
        .map((promotion) => ({
          _id: promotion._id,
          companyId: promotion.companyId,
          sourceEventId: `promotion:${promotion._id}:created`,
          eventType: 'PROMOTION_CREATED',
          entityId: String(promotion._id),
          eventAt: promotion.createdAt || promotion.startsAt || currentTime,
          visibleFrom: promotion.startsAt || promotion.createdAt || currentTime,
          expiresAt: promotion.expiresAt || null,
          active: true,
          snapshot: {
            title: String(promotion.title || '').slice(0, 100),
            discountPercent: Number(promotion.discountPercent) || 0,
            currency: String(promotion.currency || '').slice(0, 3),
          },
        }));

      const companyById = new Map(candidates.map((company) => [String(company._id), company]));
      return [...feedRows, ...missingPromotionRows]
        .map((entry) => {
          const company = companyById.get(String(entry.companyId));
          if (!company) return null;
          const categoryAffinity = categoryIds(company).reduce((score, id) => Math.max(score, affinity.get(id) || 0), 0);
          const followed = followedIds.has(String(company._id));
          const followerCount = followerCounts.get(String(company._id)) || 0;
          const distanceKm = coordinates && isValidCoordinates(company.latitude, company.longitude)
            ? distanceBetweenCoordinatesKm(coordinates, { latitude: company.latitude, longitude: company.longitude })
            : null;
          const ageHours = Math.max(0, (currentTime.getTime() - new Date(entry.eventAt).getTime()) / (60 * 60 * 1000));
          const popularityBoost = Math.log1p(followerCount) * 2;
          const proximityBoost = distanceKm === null ? 0 : 20 / (distanceKm + 1);
          const score = (followed ? 1000 : 0) + categoryAffinity + popularityBoost + proximityBoost + (100 / (ageHours + 24));
          return {
            ...entry,
            company: { _id: company._id, name: company.name || '', logo: company.logo || '' },
            relevance: {
              score: Number(score.toFixed(2)),
              ...(distanceKm !== null ? { distanceKm: Number(distanceKm.toFixed(2)) } : {}),
              reasonType: followed ? 'followed_business' : categoryAffinity > 0 ? 'shared_category' : distanceKm !== null && distanceKm <= 25 ? 'nearby_business' : followerCount >= 10 ? 'popular_business' : 'recent_activity',
            },
          };
        })
        .filter(Boolean)
        .sort((left, right) => right.relevance.score - left.relevance.score
          || new Date(right.eventAt) - new Date(left.eventAt)
          || String(left._id).localeCompare(String(right._id)))
        .slice(0, entryLimit);
    },
  };
}

module.exports = { createBusinessDiscoveryFeedService };