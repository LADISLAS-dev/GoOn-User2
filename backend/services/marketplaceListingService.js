const LISTING_TYPES = new Set(['property', 'vehicle', 'job', 'service', 'item', 'other']);
const LISTING_STATUSES = new Set(['draft', 'active', 'archived']);
const MAX_LISTING_IMAGES = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const LISTING_DURATION_DAYS = { property: 60, vehicle: 30, job: 30, service: 30, item: 30, other: 30 };

function getListingDurationDays(listingType) {
  const key = String(listingType || '').trim().toLowerCase();
  return LISTING_DURATION_DAYS[key] || LISTING_DURATION_DAYS.other;
}

function computeListingExpiry(listingType, fromDate = new Date()) {
  const from = fromDate instanceof Date ? fromDate : new Date(fromDate);
  const base = Number.isNaN(from.getTime()) ? new Date() : from;
  return new Date(base.getTime() + (getListingDurationDays(listingType) * DAY_MS));
}

function isListingExpired(listing, now = Date.now()) {
  const expiresAt = listing?.expiresAt ? new Date(listing.expiresAt).getTime() : 0;
  return Boolean(expiresAt) && expiresAt <= Number(now);
}

// Public queries must hide listings past their expiry date.
function activeListingExpiryFilter(now = new Date()) {
  return { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] };
}

function invalidListing(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function optionalPriceMinor(value) {
  if (value === undefined || value === null || value === '') return null;
  const price = Number(value);
  if (!Number.isSafeInteger(price) || price < 0 || price > 100000000000) {
    throw invalidListing('Le prix de l’annonce est invalide.');
  }
  return price;
}

function normalizeMarketplaceListing(input = {}, { allowStatus = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidListing('Les informations de l’annonce sont invalides.');
  }
  const title = String(input.title || '').trim().slice(0, 120);
  const category = String(input.category || '').trim().slice(0, 80);
  if (!title || !category) throw invalidListing('Le titre et la catégorie sont obligatoires.');

  const listingType = String(input.listingType || 'other').trim().toLowerCase();
  if (!LISTING_TYPES.has(listingType)) throw invalidListing('Le type d’annonce est invalide.');

  const currency = String(input.currency || 'USD').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw invalidListing('La devise de l’annonce est invalide.');

  const images = Array.isArray(input.images) ? input.images : [];
  if (images.length > MAX_LISTING_IMAGES) throw invalidListing('Ajoutez au maximum 10 images.');
  const normalizedImages = images.map((image) => String(image || '').trim())
    .filter((image) => image && image.length <= 2048 && /^(https?:\/\/|\/uploads\/)/i.test(image));

  const latitude = input.coordinates?.latitude === '' || input.coordinates?.latitude == null
    ? null
    : Number(input.coordinates.latitude);
  const longitude = input.coordinates?.longitude === '' || input.coordinates?.longitude == null
    ? null
    : Number(input.coordinates.longitude);
  if ((latitude === null) !== (longitude === null)
    || (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90))
    || (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
    throw invalidListing('Les coordonnées de l’annonce sont invalides.');
  }

  const normalized = {
    title,
    description: String(input.description || '').trim().slice(0, 4000),
    category,
    listingType,
    priceMinor: optionalPriceMinor(input.priceMinor),
    currency,
    location: String(input.location || '').trim().slice(0, 160),
    coordinates: latitude === null ? undefined : { latitude, longitude },
    images: [...new Set(normalizedImages)],
  };

  for (const [field, values] of Object.entries({
    jobType: ['', 'full_time', 'part_time', 'contract', 'internship'],
    workMode: ['', 'onsite', 'hybrid', 'remote'],
    salaryPeriod: ['', 'hour', 'month', 'year'],
  })) {
    const value = listingType === 'job' ? String(input[field] || '').trim() : '';
    if (!values.includes(value)) throw invalidListing('Les détails du poste sont invalides.');
    normalized[field] = value;
  }

  const propertyTransaction = listingType === 'property' ? String(input.propertyTransaction || '').trim() : '';
  const vehicleTransaction = listingType === 'vehicle' ? String(input.vehicleTransaction || '').trim() : '';
  const rentalPeriod = propertyTransaction === 'rent' || vehicleTransaction === 'rent' ? String(input.rentalPeriod || '').trim() : '';
  if (!['', 'sale', 'rent'].includes(propertyTransaction) || !['', 'sale', 'rent'].includes(vehicleTransaction) || !['', 'day', 'month', 'year'].includes(rentalPeriod)) {
    throw invalidListing('Les détails de vente ou de location sont invalides.');
  }
  normalized.propertyTransaction = propertyTransaction;
  normalized.vehicleTransaction = vehicleTransaction;
  normalized.rentalPeriod = rentalPeriod;

  if (allowStatus && input.status !== undefined) {
    const status = String(input.status || '').trim().toLowerCase();
    if (!LISTING_STATUSES.has(status)) throw invalidListing('Le statut de l’annonce est invalide.');
    normalized.status = status;
    const publishedAt = status === 'active' ? new Date() : null;
    normalized.publishedAt = publishedAt;
    normalized.expiresAt = publishedAt ? computeListingExpiry(listingType, publishedAt) : null;
    normalized.expiryReminderSentAt = null;
  }
  return normalized;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPublicListingFilter({ search, category, listingType, transaction } = {}) {
  const filter = { status: 'active' };
  const normalizedCategory = String(category || '').trim().slice(0, 80);
  const normalizedType = String(listingType || '').trim().toLowerCase();
  if (normalizedCategory) filter.category = normalizedCategory;
  if (LISTING_TYPES.has(normalizedType)) filter.listingType = normalizedType;
  if (['sale', 'rent'].includes(String(transaction || '').trim().toLowerCase())) {
    const field = normalizedType === 'property' ? 'propertyTransaction' : normalizedType === 'vehicle' ? 'vehicleTransaction' : '';
    if (field) filter[field] = String(transaction).trim().toLowerCase();
  }
  filter.$and = [activeListingExpiryFilter()];
  const query = String(search || '').trim().slice(0, 100);
  if (query) {
    const escaped = new RegExp(escapeRegex(query), 'i');
    filter.$or = [{ title: escaped }, { description: escaped }, { category: escaped }, { location: escaped }];
  }
  return filter;
}

module.exports = {
  LISTING_DURATION_DAYS,
  LISTING_TYPES,
  MAX_LISTING_IMAGES,
  activeListingExpiryFilter,
  buildPublicListingFilter,
  computeListingExpiry,
  getListingDurationDays,
  isListingExpired,
  normalizeMarketplaceListing,
};