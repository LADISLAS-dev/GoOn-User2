const mongoose = require('mongoose');
const Company = require('../models/company');
const BusinessFollower = require('../models/BusinessFollower');
const Employee = require('../models/Employee');
const UserHiddenBusiness = require('../models/UserHiddenBusiness');
const { buildServiceAreaFilter } = require('../utils/serviceAreaFilter');

const SERVICE_VISIBILITY_TYPES = Object.freeze([
  'local',
  'city',
  'multi_city',
  'state',
  'national',
  'global',
]);

const DEFAULT_LOCAL_RADIUS_KM = 10;
const DEFAULT_RESTAURANT_RADIUS_KM = 20;
const MAX_SERVICE_RADIUS_KM = 500;
const MAX_SERVICE_CITIES = 30;
const MAX_DISCOVERY_RADIUS_KM = 200;
const MAX_DISCOVERY_LIMIT = 50;
const MAX_TRENDING_CANDIDATES = 2000;
const COMPANY_DISCOVERY_FIELDS = '_id name logo location neighborhood city state country latitude longitude businessTypeId categoryId categoryIds serviceArea createdAt';

function normalizedText(value) {
  return String(value || '').trim().toLocaleLowerCase();
}

function isValidCoordinates(latitude, longitude) {
  return latitude !== null && longitude !== null && latitude !== undefined && longitude !== undefined
    && String(latitude).trim() !== '' && String(longitude).trim() !== ''
    && Number.isFinite(Number(latitude))
    && Number.isFinite(Number(longitude))
    && Number(latitude) >= -90
    && Number(latitude) <= 90
    && Number(longitude) >= -180
    && Number(longitude) <= 180;
}

function parseCoordinatePair(latitudeValue, longitudeValue) {
  const hasLatitude = latitudeValue !== undefined && latitudeValue !== null && String(latitudeValue).trim() !== '';
  const hasLongitude = longitudeValue !== undefined && longitudeValue !== null && String(longitudeValue).trim() !== '';
  if (!hasLatitude && !hasLongitude) return null;
  if (hasLatitude !== hasLongitude) {
    throw Object.assign(new Error('La latitude et la longitude doivent être fournies ensemble.'), { status: 400 });
  }
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  if (!isValidCoordinates(latitude, longitude)) {
    throw Object.assign(new Error('Coordonnées GPS invalides.'), { status: 400 });
  }
  return { latitude, longitude };
}

function normalizeCompanyLocationFields(input = {}) {
  const fields = ['neighborhood', 'city', 'state', 'country'];
  return Object.fromEntries(fields.map((field) => {
    const raw = input[field];
    if (raw !== undefined && raw !== null && typeof raw !== 'string') {
      throw Object.assign(new Error(`Le champ ${field} doit être du texte.`), { status: 400 });
    }
    const value = String(raw || '').trim();
    if (value.length > 120) {
      throw Object.assign(new Error(`Le champ ${field} est limité à 120 caractères.`), { status: 400 });
    }
    return [field, value];
  }));
}

function defaultServiceRadiusKm(businessTypeId, categoryIds = []) {
  const ids = new Set([businessTypeId, ...categoryIds].map((value) => String(value || '').trim()));
  return ids.has('2') ? DEFAULT_RESTAURANT_RADIUS_KM : DEFAULT_LOCAL_RADIUS_KM;
}

function normalizeServiceArea(input, { businessTypeId = '', categoryIds = [], city = '', state = '', country = '' } = {}) {
  let value = input;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch (_) {
      throw Object.assign(new Error('La zone de service est invalide.'), { status: 400 });
    }
  }
  if (value == null || value === '') value = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw Object.assign(new Error('La zone de service est invalide.'), { status: 400 });
  }

  const visibilityType = String(value.visibilityType || 'local').trim().toLowerCase();
  if (!SERVICE_VISIBILITY_TYPES.includes(visibilityType)) {
    throw Object.assign(new Error('Le type de visibilité est invalide.'), { status: 400 });
  }

  const defaultRadius = defaultServiceRadiusKm(businessTypeId, categoryIds);
  const radiusKm = value.radiusKm == null || String(value.radiusKm).trim() === ''
    ? defaultRadius
    : Number(value.radiusKm);
  if (!Number.isFinite(radiusKm) || radiusKm < 1 || radiusKm > MAX_SERVICE_RADIUS_KM) {
    throw Object.assign(new Error(`Le rayon de service doit être compris entre 1 et ${MAX_SERVICE_RADIUS_KM} km.`), { status: 400 });
  }

  const rawCities = Array.isArray(value.cities) ? value.cities : String(value.cities || '').split(',');
  const cities = [...new Set(rawCities
    .map((city) => String(city || '').trim().slice(0, 80))
    .filter(Boolean))].slice(0, MAX_SERVICE_CITIES);
  if (visibilityType === 'multi_city' && !cities.length) {
    throw Object.assign(new Error('Ajoutez au moins une ville desservie.'), { status: 400 });
  }
  if (visibilityType === 'city' && !String(city || '').trim()) {
    throw Object.assign(new Error('Renseignez la ville de l’entreprise avant de choisir cette visibilité.'), { status: 400 });
  }
  if (visibilityType === 'state' && !String(state || '').trim()) {
    throw Object.assign(new Error('Renseignez l’état ou la province de l’entreprise avant de choisir cette visibilité.'), { status: 400 });
  }
  if (visibilityType === 'national' && !String(country || '').trim()) {
    throw Object.assign(new Error('Renseignez le pays de l’entreprise avant de choisir cette visibilité.'), { status: 400 });
  }

  return { visibilityType, radiusKm, cities };
}

function isCompanyVisibleInArea(company, { latitude, longitude, city, state, country, distanceKm } = {}) {
  const serviceArea = company?.serviceArea || {};
  const visibilityType = SERVICE_VISIBILITY_TYPES.includes(String(serviceArea.visibilityType || '').toLowerCase())
    ? String(serviceArea.visibilityType).toLowerCase()
    : 'local';

  if (visibilityType === 'global') return true;
  if (visibilityType === 'local') {
    const radiusKm = Number(serviceArea.radiusKm) || defaultServiceRadiusKm(company?.businessTypeId, company?.categoryIds);
    return Number.isFinite(Number(distanceKm)) && Number(distanceKm) <= radiusKm;
  }
  if (visibilityType === 'city') {
    return Boolean(city && normalizedText(city) === normalizedText(company?.city));
  }
  if (visibilityType === 'multi_city') {
    const cities = Array.isArray(serviceArea.cities) ? serviceArea.cities : [];
    return Boolean(city && cities.some((serviceCity) => normalizedText(serviceCity) === normalizedText(city)));
  }
  if (visibilityType === 'state') {
    return Boolean(state && normalizedText(state) === normalizedText(company?.state)
      && (!country || !company?.country || normalizedText(country) === normalizedText(company.country)));
  }
  if (visibilityType === 'national') {
    return Boolean(country && normalizedText(country) === normalizedText(company?.country));
  }
  return false;
}

function encodeDiscoveryCursor(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodeDiscoveryCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (parsed.id && !mongoose.Types.ObjectId.isValid(parsed.id)) return null;
    if (parsed.createdAt && Number.isNaN(new Date(parsed.createdAt).getTime())) return null;
    if (parsed.distanceMeters != null && (!Number.isFinite(Number(parsed.distanceMeters)) || Number(parsed.distanceMeters) < 0)) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPublicCompanyFilter({ query, categoryId, city, state, country, excludedCompanyIds = [] } = {}) {
  const clauses = [
    {
      $or: [
        { setupStatus: 'ready' },
        { profileValidatedAt: { $type: 'date' } },
        { isVerified: true },
        { isDraft: { $ne: true }, 'carouselImages.0': { $exists: true }, 'services.1': { $exists: true } },
      ],
    },
    { 'archive.archivedAt': null },
  ];
  const safeQuery = String(query || '').trim().slice(0, 100);
  if (safeQuery.length >= 2) clauses.push({ $text: { $search: safeQuery } });
  if (categoryId) {
    clauses.push({
      $or: [
        { categoryId: String(categoryId) },
        { categoryIds: String(categoryId) },
        { businessTypeId: String(categoryId) },
      ],
    });
  }
  if (city) clauses.push({ city: new RegExp(`^${escapeRegex(city)}$`, 'i') });
  if (state) clauses.push({ state: new RegExp(`^${escapeRegex(state)}$`, 'i') });
  if (country) clauses.push({ country: new RegExp(`^${escapeRegex(country)}$`, 'i') });
  return {
    $and: clauses,
    ...(excludedCompanyIds.length ? { _id: { $nin: excludedCompanyIds } } : {}),
  };
}

function buildAreaVisibilityExpression({ city, state, country } = {}) {
  const visibleModes = [
    { $eq: ['$_discoveryVisibility', 'global'] },
    {
      $and: [
        { $eq: ['$_discoveryVisibility', 'local'] },
        { $lte: ['$distanceKm', '$_discoveryRadiusKm'] },
      ],
    },
  ];
  const normalizedCity = normalizedText(city);
  const normalizedState = normalizedText(state);
  const normalizedCountry = normalizedText(country);
  if (!normalizedCity && !normalizedState && !normalizedCountry) {
    visibleModes.push({ $in: ['$_discoveryVisibility', ['city', 'multi_city', 'state', 'national']] });
  }
  if (normalizedCity) {
    const companyCity = { $toLower: { $ifNull: ['$city', ''] } };
    visibleModes.push({ $and: [{ $eq: ['$_discoveryVisibility', 'city'] }, { $eq: [companyCity, normalizedCity] }] });
    visibleModes.push({
      $and: [
        { $eq: ['$_discoveryVisibility', 'multi_city'] },
        { $in: [normalizedCity, { $map: { input: { $ifNull: ['$serviceArea.cities', []] }, as: 'serviceCity', in: { $toLower: '$$serviceCity' } } }] },
      ],
    });
  }
  if (normalizedState) {
    const companyState = { $toLower: { $ifNull: ['$state', ''] } };
    visibleModes.push({
      $and: [
        { $eq: ['$_discoveryVisibility', 'state'] },
        { $eq: [companyState, normalizedState] },
        ...(normalizedCountry ? [{ $eq: [{ $toLower: { $ifNull: ['$country', ''] } }, normalizedCountry] }] : []),
      ],
    });
  }
  if (normalizedCountry) {
    visibleModes.push({
      $and: [
        { $eq: ['$_discoveryVisibility', 'national'] },
        { $eq: [{ $toLower: { $ifNull: ['$country', ''] } }, normalizedCountry] },
      ],
    });
  }
  return { $or: visibleModes };
}

function buildNewestCursorClause(cursor) {
  if (!cursor?.createdAt || !mongoose.Types.ObjectId.isValid(cursor.id)) return null;
  const createdAt = new Date(cursor.createdAt);
  if (Number.isNaN(createdAt.getTime())) return null;
  const id = new mongoose.Types.ObjectId(cursor.id);
  return {
    $or: [
      { createdAt: { $lt: createdAt } },
      { createdAt, _id: { $lt: id } },
    ],
  };
}

function toDiscoveryItem(company, extra = {}) {
  return {
    ...company,
    coordinates: isValidCoordinates(company?.latitude, company?.longitude)
      ? { latitude: Number(company.latitude), longitude: Number(company.longitude) }
      : null,
    ...extra,
  };
}

function createBusinessDiscoveryService({
  companies = Company,
  followers = BusinessFollower,
  employees = Employee,
  hiddenBusinesses = UserHiddenBusiness,
  now = () => Date.now(),
  trendingCacheMs = 120000,
} = {}) {
  let trendingCache = null;

  async function getExcludedCompanyIds(userId) {
    if (!userId) return [];
    const [owned, memberships, hidden] = await Promise.all([
      companies.find({ ownerId: userId }).select('_id').lean(),
      employees.find({ userId, status: 'active' }).select('companyId').lean(),
      hiddenBusinesses.find({ userId }).select('companyId').lean(),
    ]);
    return [...new Set([
      ...owned.map((company) => String(company._id)),
      ...memberships.map((membership) => String(membership.companyId)),
      ...hidden.map((row) => String(row.companyId)),
    ])].map((id) => new mongoose.Types.ObjectId(id));
  }

  async function getTrendingFollowerRows() {
    if (trendingCache && trendingCache.expiresAt > now()) return trendingCache.rows;
    if (typeof followers.aggregate !== 'function') return [];
    const aggregate = followers.aggregate([
      { $group: { _id: '$companyId', followerCount: { $sum: 1 } } },
      { $sort: { followerCount: -1, _id: 1 } },
      { $limit: MAX_TRENDING_CANDIDATES },
    ]);
    const rows = typeof aggregate.allowDiskUse === 'function'
      ? await aggregate.allowDiskUse(true)
      : await aggregate;
    trendingCache = { rows, expiresAt: now() + Math.max(10000, Number(trendingCacheMs) || 120000) };
    return rows;
  }

  async function discover({
    section = 'new',
    query = '',
    categoryId = '',
    latitude,
    longitude,
    radiusKm = 25,
    city = '',
    state = '',
    country = '',
    cursor = '',
    limit = 20,
    userId = null,
    respectServiceArea = false,
  } = {}) {
    const normalizedSection = String(section || 'new').trim().toLowerCase();
    if (!['nearby', 'map', 'new', 'trending', 'search', 'followed', 'remote'].includes(normalizedSection)) {
      throw Object.assign(new Error('Section de découverte invalide.'), { status: 400 });
    }
    const hasLatitude = latitude !== undefined && latitude !== null && String(latitude).trim() !== '';
    const hasLongitude = longitude !== undefined && longitude !== null && String(longitude).trim() !== '';
    if (hasLatitude !== hasLongitude) {
      throw Object.assign(new Error('Latitude et longitude doivent être fournies ensemble.'), { status: 400 });
    }
    const coordinates = hasLatitude && isValidCoordinates(Number(latitude), Number(longitude))
      ? { latitude: Number(latitude), longitude: Number(longitude) }
      : null;
    if (hasLatitude && !coordinates) throw Object.assign(new Error('Coordonnées invalides.'), { status: 400 });
    if (['nearby', 'map'].includes(normalizedSection) && !coordinates) {
      return { data: [], nextCursor: null, hasMore: false, locationRequired: true };
    }

    const rawRadius = radiusKm === undefined || radiusKm === null || String(radiusKm).trim() === ''
      ? null
      : Number(radiusKm);
    if (rawRadius !== null && (!Number.isFinite(rawRadius) || rawRadius < 1 || rawRadius > MAX_DISCOVERY_RADIUS_KM)) {
      throw Object.assign(new Error(`Le rayon de recherche doit être compris entre 1 et ${MAX_DISCOVERY_RADIUS_KM} km.`), { status: 400 });
    }
    const normalizedQuery = String(query || '').trim().slice(0, 100);
    const normalizedCategoryId = String(categoryId || '').trim();
    if (normalizedCategoryId && !/^[a-z0-9_-]{1,36}$/i.test(normalizedCategoryId)) {
      throw Object.assign(new Error('Identifiant de catégorie invalide.'), { status: 400 });
    }
    for (const [field, value] of Object.entries({ city, state, country })) {
      if (String(value || '').length > 120) throw Object.assign(new Error(`Le filtre ${field} est trop long.`), { status: 400 });
    }

    const safeLimit = Math.max(1, Math.min(MAX_DISCOVERY_LIMIT, Math.round(Number(limit) || 20)));
    if (normalizedSection === 'followed' && !userId) throw Object.assign(new Error('Connexion requise.'), { status: 401 });
    const parsedCursor = cursor ? decodeDiscoveryCursor(cursor) : null;
    if (cursor && !parsedCursor) throw Object.assign(new Error('Curseur de découverte invalide.'), { status: 400 });
    const exclusions = normalizedSection === 'followed'
      ? (await hiddenBusinesses.find({ userId }).select('companyId').lean()).map((row) => new mongoose.Types.ObjectId(row.companyId))
      : await getExcludedCompanyIds(userId);
    const usesGeospatialVisibility = ['nearby', 'map'].includes(normalizedSection);
    const serviceAreaFilter = respectServiceArea && ['new', 'trending'].includes(normalizedSection)
      ? buildServiceAreaFilter({ ...coordinates, city, state, country })
      : null;
    const baseFilter = buildPublicCompanyFilter({
      query: ['search', 'map'].includes(normalizedSection) ? normalizedQuery : '',
      categoryId: normalizedCategoryId,
      city: usesGeospatialVisibility || serviceAreaFilter || ['followed', 'remote'].includes(normalizedSection) ? '' : city,
      state: usesGeospatialVisibility || serviceAreaFilter || ['followed', 'remote'].includes(normalizedSection) ? '' : state,
      country: usesGeospatialVisibility || serviceAreaFilter || ['followed', 'remote'].includes(normalizedSection) ? '' : country,
      excludedCompanyIds: exclusions,
    });
    if (serviceAreaFilter) baseFilter.$and.push(serviceAreaFilter);
    const selectFields = COMPANY_DISCOVERY_FIELDS;

    if (normalizedSection === 'followed') {
      const cursorClause = buildNewestCursorClause(parsedCursor);
      if (cursor && !cursorClause) throw Object.assign(new Error('Curseur de suivi invalide.'), { status: 400 });
      const rows = await followers.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(userId), ...(cursorClause || {}) } },
        { $sort: { createdAt: -1, _id: -1 } },
        { $lookup: {
          from: companies.collection?.name || 'companies',
          let: { followedCompanyId: '$companyId' },
          pipeline: [
            { $match: { $and: [baseFilter, { $expr: { $eq: ['$_id', '$$followedCompanyId'] } }] } },
            { $project: Object.fromEntries(selectFields.split(' ').map((field) => [field, 1])) },
          ],
          as: 'company',
        } },
        { $unwind: '$company' },
        { $limit: safeLimit + 1 },
      ]);
      const hasMore = rows.length > safeLimit;
      const page = rows.slice(0, safeLimit);
      const last = page.at(-1);
      return {
        data: page.map((row) => toDiscoveryItem(row.company)),
        hasMore,
        nextCursor: hasMore && last ? encodeDiscoveryCursor({ createdAt: last.createdAt, id: String(last._id) }) : null,
      };
    }

    if (normalizedSection === 'remote') {
      baseFilter.$and.push({ $or: [
        { 'serviceArea.visibilityType': 'global' },
        ...(country ? [{ 'serviceArea.visibilityType': 'national', country: new RegExp(`^${escapeRegex(String(country).trim())}$`, 'i') }] : []),
      ] });
    }

    if (normalizedSection === 'nearby' || normalizedSection === 'map') {
      const searchRadiusKm = rawRadius || 25;
      const pipeline = [
        {
          $geoNear: {
            near: { type: 'Point', coordinates: [coordinates.longitude, coordinates.latitude] },
            key: 'locationPoint',
            distanceField: 'distanceMeters',
            maxDistance: searchRadiusKm * 1000,
            spherical: true,
            query: baseFilter,
          },
        },
        {
          $addFields: {
            distanceKm: { $divide: ['$distanceMeters', 1000] },
            _discoveryVisibility: { $ifNull: ['$serviceArea.visibilityType', 'local'] },
            _discoveryRadiusKm: {
              $ifNull: [
                '$serviceArea.radiusKm',
                {
                  $cond: [
                    {
                      $or: [
                        { $eq: ['$businessTypeId', '2'] },
                        { $eq: ['$categoryId', '2'] },
                        { $in: ['2', { $ifNull: ['$categoryIds', []] }] },
                      ],
                    },
                    DEFAULT_RESTAURANT_RADIUS_KM,
                    DEFAULT_LOCAL_RADIUS_KM,
                  ],
                },
              ],
            },
          },
        },
      ];
      if (normalizedSection === 'nearby') pipeline.push({ $match: { $expr: buildAreaVisibilityExpression({ city, state, country }) } });
      if (parsedCursor?.distanceMeters != null && mongoose.Types.ObjectId.isValid(parsedCursor.id)) {
        pipeline.push({
          $match: {
            $or: [
              { distanceMeters: { $gt: Number(parsedCursor.distanceMeters) } },
              { distanceMeters: Number(parsedCursor.distanceMeters), _id: { $gt: new mongoose.Types.ObjectId(parsedCursor.id) } },
            ],
          },
        });
      }
      pipeline.push(
        { $sort: { distanceMeters: 1, _id: 1 } },
        { $limit: safeLimit + 1 },
        { $project: { ...Object.fromEntries(selectFields.split(' ').map((field) => [field, 1])), distanceMeters: 1, distanceKm: 1 } },
      );
      const rows = await companies.aggregate(pipeline);
      const hasMore = rows.length > safeLimit;
      const data = rows.slice(0, safeLimit).map((company) => toDiscoveryItem(company, {
        distanceKm: Number(Number(company.distanceKm).toFixed(2)),
      }));
      const last = data[data.length - 1];
      return {
        data,
        hasMore,
        nextCursor: hasMore && last ? encodeDiscoveryCursor({ distanceMeters: rows[safeLimit - 1].distanceMeters, id: String(last._id) }) : null,
      };
    }

    if (normalizedSection === 'trending') {
      const followerRows = await getTrendingFollowerRows();
      const candidateIds = followerRows.map((row) => row._id);
      let candidates = candidateIds.length
        ? await companies.find({ $and: [baseFilter, { _id: { $in: candidateIds } }] }).select(selectFields).lean()
        : [];
      const candidatesById = new Map(candidates.map((company) => [String(company._id), company]));
      let ranked = followerRows
        .map((row) => {
          const company = candidatesById.get(String(row._id));
          return company ? { ...company, followerCount: Number(row.followerCount) || 0 } : null;
        })
        .filter(Boolean);
      // A thin trending list looks broken: fill it with the newest public companies.
      if (ranked.length < safeLimit) {
        const seenIds = new Set(ranked.map((company) => String(company._id)));
        candidates = await companies.find(baseFilter)
          .select(selectFields)
          .sort({ createdAt: -1, _id: -1 })
          .limit(Math.min(MAX_TRENDING_CANDIDATES, safeLimit + seenIds.size + 10))
          .lean();
        for (const company of candidates) {
          if (ranked.length >= safeLimit) break;
          const companyId = String(company._id);
          if (seenIds.has(companyId)) continue;
          seenIds.add(companyId);
          ranked.push({ ...company, followerCount: 0 });
        }
      }
      const offset = Number.isSafeInteger(parsedCursor?.offset) && parsedCursor.offset >= 0 ? parsedCursor.offset : 0;
      const page = ranked.slice(offset, offset + safeLimit + 1);
      const hasMore = page.length > safeLimit;
      const data = page.slice(0, safeLimit).map((company) => toDiscoveryItem(company));
      return {
        data,
        hasMore,
        nextCursor: hasMore ? encodeDiscoveryCursor({ offset: offset + safeLimit }) : null,
      };
    }

    const newestCursor = buildNewestCursorClause(parsedCursor);
    const queryFilter = newestCursor ? { $and: [baseFilter, newestCursor] } : baseFilter;
    const rows = await companies.find(queryFilter)
      .select(selectFields)
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit + 1)
      .lean();
    const hasMore = rows.length > safeLimit;
    const data = rows.slice(0, safeLimit).map((company) => toDiscoveryItem(company));
    const last = data[data.length - 1];
    return {
      data,
      hasMore,
      nextCursor: hasMore && last ? encodeDiscoveryCursor({ createdAt: last.createdAt, id: String(last._id) }) : null,
    };
  }

  return { discover };
}

module.exports = {
  DEFAULT_LOCAL_RADIUS_KM,
  DEFAULT_RESTAURANT_RADIUS_KM,
  MAX_SERVICE_RADIUS_KM,
  SERVICE_VISIBILITY_TYPES,
  decodeDiscoveryCursor,
  defaultServiceRadiusKm,
  encodeDiscoveryCursor,
  buildAreaVisibilityExpression,
  buildNewestCursorClause,
  buildPublicCompanyFilter,
  createBusinessDiscoveryService,
  isCompanyVisibleInArea,
  isValidCoordinates,
  normalizeCompanyLocationFields,
  normalizeServiceArea,
  parseCoordinatePair,
};