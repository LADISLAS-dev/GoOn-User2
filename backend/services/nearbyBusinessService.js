const User = require('../models/User');
const Company = require('../models/company');
const BusinessFollower = require('../models/BusinessFollower');
const UserBusinessInterestSignal = require('../models/UserBusinessInterestSignal');
const Employee = require('../models/Employee');
const Notification = require('../models/Notification');
const { notificationEngine } = require('./notificationEngine');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const { getUserNotificationLanguage } = require('../utils/notificationLocalization');
const { decideBusinessNotification } = require('./businessNotificationDecisionService');

const EARTH_RADIUS_KM = 6371;
const DEFAULT_NEARBY_RADIUS_KM = 1;
const MAX_NOTIFICATIONS_PER_CHECK = 3;
const INTEREST_WINDOW_DAYS = 90;
const MAX_DAILY_BUSINESS_NOTIFICATIONS = 2;
const MAX_BACKGROUND_GEOFENCES = 20;

function utcDayStart(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function isValidCoordinate(latitude, longitude) {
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
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

function buildCoordinateFilter(latitude, longitude, radiusKm) {
  const latitudeDelta = radiusKm / 111.32;
  const longitudeDelta = radiusKm / (111.32 * Math.max(Math.cos((latitude * Math.PI) / 180), 0.01));
  const filters = [];

  if (longitudeDelta < 180) {
    const minLongitude = longitude - longitudeDelta;
    const maxLongitude = longitude + longitudeDelta;
    const longitudeRanges = minLongitude < -180
      ? [{ longitude: { $gte: minLongitude + 360, $lte: 180 } }, { longitude: { $gte: -180, $lte: maxLongitude } }]
      : maxLongitude > 180
        ? [{ longitude: { $gte: minLongitude, $lte: 180 } }, { longitude: { $gte: -180, $lte: maxLongitude - 360 } }]
        : [{ longitude: { $gte: minLongitude, $lte: maxLongitude } }];
    filters.push({ $or: longitudeRanges });
  }

  return {
    latitude: {
      $gte: Math.max(-90, latitude - latitudeDelta),
      $lte: Math.min(90, latitude + latitudeDelta),
    },
    ...(filters.length ? { $and: filters } : {}),
  };
}

function buildNearbyBusinessCopy(language, businessName) {
  return String(language || '').toLowerCase().startsWith('fr')
    ? { title: 'Un commerce pres de vous', message: `${businessName} est a proximite. Decouvrez sa vitrine sur GoOn.` }
    : { title: 'A business near you', message: `${businessName} is nearby. Explore its storefront on GoOn.` };
}

function createNearbyBusinessService({
  users = User,
  companies = Company,
  followers = BusinessFollower,
  signals = UserBusinessInterestSignal,
  employees = Employee,
  notificationRecords = Notification,
  notifications = notificationEngine,
  now = () => new Date(),
} = {}) {
  return {
    async getNearbyBusinessRegions(firebaseUid) {
      const user = await users.findOne({ firebaseUid })
        .select('_id notificationPreferences')
        .lean();
      if (!user) {
        const error = new Error('Authenticated user not found');
        error.status = 404;
        throw error;
      }

      const preferences = user.notificationPreferences || {};
      if (!decideBusinessNotification({ eventType: 'BUSINESS_NEARBY', user }).allowed
        || !preferences.nearbyBackgroundNotifications) return [];

      const interestSince = new Date(now().getTime() - (INTEREST_WINDOW_DAYS * 24 * 60 * 60 * 1000));
      const [followRows, signalRows, mutedRows, managedRows, ownedRows] = await Promise.all([
        followers.find({ userId: user._id, notificationsEnabled: { $ne: false } }).select('companyId').lean(),
        signals.find({
          userId: user._id,
          signalType: { $in: ['visit', 'product_view', 'service_view', 'product_favorite', 'order', 'appointment'] },
          delta: { $gt: 0 },
          occurredAt: { $gte: interestSince },
        }).select('businessId').limit(5000).lean(),
        followers.find({ userId: user._id, notificationsEnabled: false }).select('companyId').lean(),
        employees.find({ userId: user._id, status: 'active' }).select('companyId').lean(),
        companies.find({ ownerId: user._id }).select('_id').lean(),
      ]);
      const excludedCompanyIds = [
        user._id,
        ...managedRows.map((row) => row.companyId),
        ...ownedRows.map((row) => row._id),
        ...mutedRows.map((row) => row.companyId),
      ].filter(Boolean);
      const interestedCompanyIds = [...new Set([
        ...followRows.map((row) => String(row.companyId || '')),
        ...signalRows.map((row) => String(row.businessId || '')),
      ].filter((companyId) => companyId && !excludedCompanyIds.some((excludedId) => String(excludedId) === companyId)))];
      if (!interestedCompanyIds.length) return [];

      const radiusKm = Number(preferences.nearbyRadiusKm) === 0.5 ? 0.5 : DEFAULT_NEARBY_RADIUS_KM;
      const companiesWithCoordinates = await companies.find({
        _id: { $in: interestedCompanyIds, $nin: excludedCompanyIds },
        ownerId: { $ne: user._id },
        latitude: { $type: 'number' },
        longitude: { $type: 'number' },
        $or: [
          { setupStatus: 'ready' },
          { profileValidatedAt: { $type: 'date' } },
          { isVerified: true },
          { isDraft: { $ne: true }, 'carouselImages.0': { $exists: true }, 'services.1': { $exists: true } },
        ],
      }).select('_id latitude longitude').limit(MAX_BACKGROUND_GEOFENCES).lean();

      return companiesWithCoordinates.map((company) => ({
        identifier: String(company._id),
        latitude: Number(company.latitude),
        longitude: Number(company.longitude),
        radius: radiusKm * 1000,
        notifyOnEnter: true,
        notifyOnExit: false,
      }));
    },

    async checkNearbyBusinesses(firebaseUid, { latitude, longitude, businessId } = {}) {
      if (!isValidCoordinate(latitude, longitude)) {
        const error = new Error('Valid latitude and longitude are required');
        error.status = 400;
        throw error;
      }

      const user = await users.findOne({ firebaseUid })
        .select('_id name firebaseUid language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations')
        .lean();
      if (!user) {
        const error = new Error('Authenticated user not found');
        error.status = 404;
        throw error;
      }

      const preferences = user.notificationPreferences || {};
      if (!decideBusinessNotification({ eventType: 'BUSINESS_NEARBY', user }).allowed) {
        return { checked: 0, notified: 0, skipped: 'disabled' };
      }
      const radiusKm = Number(preferences.nearbyRadiusKm) === 0.5 ? 0.5 : DEFAULT_NEARBY_RADIUS_KM;

      const interestSince = new Date(now().getTime() - (INTEREST_WINDOW_DAYS * 24 * 60 * 60 * 1000));
      const [followRows, signalRows, mutedRows, managedRows, ownedRows] = await Promise.all([
        followers.find({ userId: user._id, notificationsEnabled: { $ne: false } }).select('companyId').lean(),
        signals.find({
          userId: user._id,
          signalType: { $in: ['visit', 'product_view', 'service_view', 'product_favorite', 'order', 'appointment'] },
          delta: { $gt: 0 },
          occurredAt: { $gte: interestSince },
        }).select('businessId').limit(5000).lean(),
        followers.find({ userId: user._id, notificationsEnabled: false }).select('companyId').lean(),
        employees.find({ userId: user._id, status: 'active' }).select('companyId').lean(),
        companies.find({ ownerId: user._id }).select('_id').lean(),
      ]);
      const excludedCompanyIds = [
        user._id,
        ...managedRows.map((row) => row.companyId),
        ...ownedRows.map((row) => row._id),
        ...mutedRows.map((row) => row.companyId),
      ].filter(Boolean);
      const interestedCompanyIds = [...new Set([
        ...followRows.map((row) => String(row.companyId || '')),
        ...signalRows.map((row) => String(row.businessId || '')),
      ].filter((companyId) => companyId && !excludedCompanyIds.some((excludedId) => String(excludedId) === companyId)))];
      if (!interestedCompanyIds.length) return { checked: 0, notified: 0, skipped: 'no_interested_businesses' };
      if (businessId && !interestedCompanyIds.includes(String(businessId))) {
        return { checked: 0, notified: 0, skipped: 'business_not_interested' };
      }

      const coordinateFilter = buildCoordinateFilter(latitude, longitude, radiusKm);
      const candidates = await companies.find({
        ...coordinateFilter,
        _id: { $in: businessId ? [String(businessId)] : interestedCompanyIds, $nin: excludedCompanyIds },
        ownerId: { $ne: user._id },
        $or: [
          { setupStatus: 'ready' },
          { profileValidatedAt: { $type: 'date' } },
          { isVerified: true },
          { isDraft: { $ne: true }, 'carouselImages.0': { $exists: true }, 'services.1': { $exists: true } },
        ],
      }).select('_id name logo latitude longitude').limit(200).lean();

      const nearbyCompanies = candidates
        .map((company) => ({
          company,
          distanceKm: distanceBetweenCoordinatesKm(
            { latitude, longitude },
            { latitude: Number(company.latitude), longitude: Number(company.longitude) },
          ),
        }))
        .filter(({ distanceKm }) => distanceKm <= radiusKm)
        .sort((left, right) => left.distanceKm - right.distanceKm
          || String(left.company._id).localeCompare(String(right.company._id)))
        .slice(0, MAX_NOTIFICATIONS_PER_CHECK);

      const dateKey = now().toISOString().slice(0, 10);
      let notified = 0;
      for (const { company } of nearbyCompanies) {
        const decision = decideBusinessNotification({ eventType: 'BUSINESS_NEARBY', user });
        const dailyCount = await notificationRecords.countDocuments({
          receiverId: user._id,
          companyId: company._id,
          type: { $in: ['business_update', 'product_created', 'business_nearby'] },
          createdAt: { $gte: utcDayStart(now()) },
        });
        if (dailyCount >= MAX_DAILY_BUSINESS_NOTIFICATIONS) continue;

        const copy = buildNearbyBusinessCopy(getUserNotificationLanguage(user), company.name || 'GoOn');
        await notifications.notify({
          receiver: user,
          notification: {
            senderType: 'system',
            senderName: 'GoOn',
            imageUrl: company.logo || '',
            title: copy.title,
            message: copy.message,
            type: 'business_nearby',
            priority: decision.priority,
            status: 'pending',
            read: false,
            companyId: company._id,
            idempotencyKey: `nearby:${user._id}:${company._id}:${dateKey}`,
          },
          data: { businessId: String(company._id), companyId: String(company._id), priority: decision.priority, reasonCode: 'nearby', imageUrl: company.logo || '' },
          pushOptions: { tokens: extractAllPushTokens(user) },
          legacyDeliveryStatus: true,
        });
        notified += 1;
      }

      return { checked: nearbyCompanies.length, notified };
    },
  };
}

module.exports = {
  buildCoordinateFilter,
  createNearbyBusinessService,
  distanceBetweenCoordinatesKm,
  isValidCoordinate,
};