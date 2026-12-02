const User = require('../models/User');
const Company = require('../models/company');
const BusinessFollower = require('../models/BusinessFollower');
const Employee = require('../models/Employee');
const UserBusinessInterestSignal = require('../models/UserBusinessInterestSignal');
const UserCategoryInterestSignal = require('../models/UserCategoryInterestSignal');
const UserHiddenBusiness = require('../models/UserHiddenBusiness');
const { buildServiceAreaFilter } = require('../utils/serviceAreaFilter');
const { calculateInterestScore, SCORE_WINDOW_DAYS } = require('./interestScoreService');
const { createBusinessRecommendationExplanationService } = require('./businessRecommendationExplanationService');

const MAX_RECOMMENDATION_LIMIT = 20;
const MAX_NEARBY_CANDIDATE_RADIUS_KM = 100;
const CATEGORY_IDS = (company) => [...new Set([
  ...(Array.isArray(company?.categoryIds) ? company.categoryIds : []),
  company?.categoryId,
  company?.businessTypeId,
].map((value) => String(value || '').trim()).filter(Boolean))];

function buildCategoryAffinity(positiveSignals, businessesById, now = new Date()) {
  const signalsByBusiness = new Map();
  for (const signal of positiveSignals || []) {
    const key = String(signal.businessId);
    if (!signalsByBusiness.has(key)) signalsByBusiness.set(key, []);
    signalsByBusiness.get(key).push(signal);
  }

  const affinity = new Map();
  for (const [businessId, signals] of signalsByBusiness) {
    const business = businessesById.get(businessId);
    if (!business) continue;
    const score = calculateInterestScore(signals, now);
    if (!score) continue;
    for (const categoryId of CATEGORY_IDS(business)) {
      affinity.set(categoryId, (affinity.get(categoryId) || 0) + score);
    }
  }
  return affinity;
}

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

function rankRecommendedBusinesses(candidates, affinity, excludedIds = [], limit = MAX_RECOMMENDATION_LIMIT, { followerCounts = new Map(), coordinates = null } = {}) {
  const excluded = new Set(excludedIds.map(String));
  const ranked = (candidates || [])
    .filter((company) => !excluded.has(String(company._id)))
    .map((company) => {
      const matches = CATEGORY_IDS(company)
        .map((categoryId) => ({ categoryId, score: affinity.get(categoryId) || 0 }))
        .filter((match) => match.score > 0)
        .sort((left, right) => right.score - left.score || left.categoryId.localeCompare(right.categoryId));
      const bestMatch = matches[0];
      const followerCount = Number(followerCounts.get(String(company._id)) || 0);
      const distanceKm = coordinates && Number.isFinite(Number(company.latitude)) && Number.isFinite(Number(company.longitude))
        ? distanceBetweenCoordinatesKm(coordinates, { latitude: Number(company.latitude), longitude: Number(company.longitude) })
        : null;
      const popularityBonus = Math.log1p(followerCount) * 2;
      const proximityBonus = distanceKm === null ? 0 : 20 / (distanceKm + 1);
      const reasonType = bestMatch
        ? 'shared_category'
        : distanceKm !== null && distanceKm <= 25
          ? 'nearby_business'
          : followerCount >= 10 ? 'popular_business' : 'recent_business';
      return {
        company,
        score: (bestMatch?.score || 0) + popularityBonus + proximityBonus,
        interestScore: bestMatch?.score || 0,
        followerCount,
        distanceKm: distanceKm === null ? null : Number(distanceKm.toFixed(2)),
        reasonType,
        reasonCategoryId: bestMatch?.categoryId || '',
      };
    })
    .sort((left, right) => right.score - left.score
      || new Date(right.company.createdAt || 0) - new Date(left.company.createdAt || 0)
      || String(left.company._id).localeCompare(String(right.company._id)));

  return ranked.slice(0, Math.max(1, Math.min(MAX_RECOMMENDATION_LIMIT, Number(limit) || 10)));
}

function createRecommendationService({ users = User, companies = Company, employees = Employee, followers = BusinessFollower, signals = UserBusinessInterestSignal, categorySignals = UserCategoryInterestSignal, hiddenBusinesses = UserHiddenBusiness, explanations = createBusinessRecommendationExplanationService(), now = () => new Date() } = {}) {
  return {
    async getBusinessRecommendations(firebaseUid, { limit = 10, latitude, longitude, city = '', state = '', country = '', respectServiceArea = false } = {}) {
      const user = await users.findOne({ firebaseUid }).select('_id language').lean();
      if (!user) {
        const error = new Error('Authenticated user not found');
        error.status = 404;
        throw error;
      }

      const windowStart = new Date(now().getTime() - (SCORE_WINDOW_DAYS * 24 * 60 * 60 * 1000));
      const [userSignals, categorySearchRows, followRows, hiddenRows, ownedRows, membershipRows] = await Promise.all([
        signals.find({ userId: user._id, occurredAt: { $gte: windowStart } }).select('businessId signalType delta occurredAt').lean(),
        categorySignals.find({ userId: user._id, occurredAt: { $gte: windowStart }, delta: { $gt: 0 } }).select('categoryId delta occurredAt').lean(),
        followers.find({ userId: user._id }).select('companyId').lean(),
        hiddenBusinesses.find({ userId: user._id }).select('companyId').lean(),
        companies.find({ ownerId: user._id }).select('_id').lean(),
        employees.find({ userId: user._id, status: 'active' }).select('companyId').lean(),
      ]);
      const signalBusinessIds = [...new Set(userSignals.map((signal) => String(signal.businessId)))];
      const excludedIds = [...new Set([
        ...signalBusinessIds,
        ...followRows.map((row) => String(row.companyId)),
        ...hiddenRows.map((row) => String(row.companyId)),
        ...ownedRows.map((row) => String(row._id)),
        ...membershipRows.map((row) => String(row.companyId)),
      ])];
      const sourceIds = [...new Set(signalBusinessIds)];
      const sourceBusinesses = sourceIds.length
        ? await companies.find({ _id: { $in: sourceIds } }).select('_id name categoryId categoryIds businessTypeId').lean()
        : [];
      const businessesById = new Map(sourceBusinesses.map((company) => [String(company._id), company]));
      const affinity = buildCategoryAffinity(userSignals, businessesById, now());
      const searchSignalsByCategory = new Map();
      for (const signal of categorySearchRows) {
        const categoryId = String(signal.categoryId || '').trim();
        if (!categoryId) continue;
        if (!searchSignalsByCategory.has(categoryId)) searchSignalsByCategory.set(categoryId, []);
        searchSignalsByCategory.get(categoryId).push({ ...signal, signalType: 'category_search' });
      }
      for (const [categoryId, categorySignalsForId] of searchSignalsByCategory) {
        affinity.set(categoryId, (affinity.get(categoryId) || 0) + calculateInterestScore(categorySignalsForId, now()));
      }
      const categories = [...affinity.keys()];
      const coordinates = isValidCoordinates(latitude, longitude) ? { latitude, longitude } : null;
      const serviceAreaFilter = respectServiceArea ? buildServiceAreaFilter({ ...coordinates, city, state, country }) : null;

      const publicConditions = [
        { setupStatus: 'ready' },
        { profileValidatedAt: { $type: 'date' } },
        { isVerified: true },
        { isDraft: { $ne: true }, 'carouselImages.0': { $exists: true }, 'services.1': { $exists: true } },
      ];
      const relevantConditions = [
        ...(categories.length ? [
          { categoryId: { $in: categories } },
          { categoryIds: { $in: categories } },
          { businessTypeId: { $in: categories } },
        ] : []),
        ...(coordinates ? [{
          latitude: { $gte: coordinates.latitude - (MAX_NEARBY_CANDIDATE_RADIUS_KM / 111.32), $lte: coordinates.latitude + (MAX_NEARBY_CANDIDATE_RADIUS_KM / 111.32) },
          longitude: { $gte: coordinates.longitude - (MAX_NEARBY_CANDIDATE_RADIUS_KM / 80), $lte: coordinates.longitude + (MAX_NEARBY_CANDIDATE_RADIUS_KM / 80) },
        }] : []),
      ];
      const publicFilter = {
        _id: { $nin: [...excludedIds, user._id] },
        $and: [
          { $or: publicConditions },
          ...(serviceAreaFilter ? [serviceAreaFilter, { 'archive.archivedAt': null }] : relevantConditions.length ? [{ $or: relevantConditions }] : []),
        ],
      };
      const candidates = await companies.find(publicFilter)
        .select('_id name logo categoryId categoryIds businessTypeId createdAt latitude longitude')
        .sort({ createdAt: -1, _id: -1 })
        .limit(200)
        .lean();

      const followerRows = candidates.length && typeof followers.aggregate === 'function'
        ? await followers.aggregate([
          { $match: { companyId: { $in: candidates.map((company) => company._id) } } },
          { $group: { _id: '$companyId', count: { $sum: 1 } } },
        ])
        : [];
      const followerCounts = new Map(followerRows.map((row) => [String(row._id), Number(row.count) || 0]));

      const ranked = rankRecommendedBusinesses(candidates, affinity, excludedIds, limit, { followerCounts, coordinates }).map(({ company, score, reasonType, reasonCategoryId, distanceKm, followerCount }) => {
        const similarBusinessNames = reasonCategoryId
          ? sourceBusinesses
            .filter((source) => CATEGORY_IDS(source).includes(reasonCategoryId) && source.name)
            .map((source) => String(source.name).slice(0, 80))
            .slice(0, 2)
          : [];
        return {
          ...company,
          _explanationInput: {
            id: String(company._id),
            name: String(company.name || '').slice(0, 100),
            categoryId: reasonCategoryId,
            similarBusinessNames,
            reasonType,
          },
          recommendation: {
            score: Number(score.toFixed(2)),
            reasonType,
            ...(distanceKm !== null ? { distanceKm } : {}),
            ...(followerCount ? { followerCount } : {}),
            ...(reasonCategoryId ? { categoryId: reasonCategoryId } : {}),
          },
        };
      });
      const reasonRows = await explanations.explain(ranked.map((item) => item._explanationInput), {
        userId: String(user._id),
        language: user.language || 'fr',
      });
      const reasonById = new Map(reasonRows.map((row) => [String(row.id), row.reason]));
      const aiRankById = new Map(reasonRows
        .filter((row) => Number.isSafeInteger(row.rank))
        .map((row) => [String(row.id), row.rank]));
      const orderedRanked = aiRankById.size === ranked.length
        ? [...ranked].sort((left, right) => (aiRankById.get(left._explanationInput.id) - aiRankById.get(right._explanationInput.id)))
        : ranked;

      return orderedRanked.map(({ _explanationInput, ...company }) => ({
        ...company,
        recommendation: {
          ...company.recommendation,
          reason: reasonById.get(_explanationInput.id) || '',
        },
      }));
    },
  };
}

module.exports = {
  buildCategoryAffinity,
  createRecommendationService,
  rankRecommendedBusinesses,
};
