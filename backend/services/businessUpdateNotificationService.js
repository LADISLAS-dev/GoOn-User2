const admin = require('./firebaseAdmin');
const Company = require('../models/company');
const Product = require('../models/Product');
const BusinessFollower = require('../models/BusinessFollower');
const UserBusinessInterestSignal = require('../models/UserBusinessInterestSignal');
const Employee = require('../models/Employee');
const DeletedAccount = require('../models/DeletedAccount');
const User = require('../models/User');
const Notification = require('../models/Notification');
const UserCategoryInterestSignal = require('../models/UserCategoryInterestSignal');
const { notificationEngine } = require('./notificationEngine');
const { registerConsumer } = require('./businessEventEngine');
const { decideBusinessNotification } = require('./businessNotificationDecisionService');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const { getUserNotificationLanguage } = require('../utils/notificationLocalization');
const { getFirebaseRecipientStatuses } = require('./firebaseRecipientStatusService');
const logger = require('../utils/logger');
const { canDisplayPublicRetailCatalog, canDisplayPublicRestaurantMenu } = require('./productService');

const VISITOR_WINDOW_DAYS = 90;
const USER_BATCH_SIZE = 100;
const MAX_DAILY_BUSINESS_NOTIFICATIONS = 2;
const MAX_DAILY_PUBLIC_EVENT_NOTIFICATIONS = 10;
const MAX_DAILY_PROMOTION_NOTIFICATIONS = 10;
const PUBLIC_EVENT_NOTIFICATION_TYPES = ['BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED'];
const PROMOTION_NOTIFICATION_TYPES = ['PROMOTION_CREATED'];
function buildBusinessUpdateCopy(event, language, businessName, audienceSegment = 'visitor') {
  const isFrench = String(language || '').toLowerCase().startsWith('fr');
  const metadata = event?.metadata || {};

  if (event?.eventType === 'BUSINESS_LOCATION_CHANGED') {
    return isFrench
      ? { title: `Adresse modifiee chez ${businessName}`, message: 'Consultez la nouvelle adresse de cette boutique sur GoOn.' }
      : { title: `New address for ${businessName}`, message: 'See this business’s updated address on GoOn.' };
  }

  if (event?.eventType === 'BUSINESS_EVENT_CREATED') {
    const title = String(metadata.title || (isFrench ? 'Un evenement' : 'A business event')).slice(0, 100);
    return isFrench
      ? { title: `Evenement chez ${businessName}`, message: `${title} vient d’etre publie.` }
      : { title: `Event at ${businessName}`, message: `${title} was just published.` };
  }

  if (event?.eventType === 'BUSINESS_EVENT_CANCELLED') {
    const title = String(metadata.title || (isFrench ? 'Un evenement' : 'A business event')).slice(0, 100);
    return isFrench
      ? { title: `Evenement annule chez ${businessName}`, message: `${title} n’aura pas lieu.` }
      : { title: `Event cancelled at ${businessName}`, message: `${title} will no longer take place.` };
  }

  if (event?.eventType === 'BUSINESS_HOURS_CHANGED') {
    return isFrench
      ? { title: `Horaires mis a jour chez ${businessName}`, message: 'Consultez les nouveaux horaires sur la fiche de cette boutique.' }
      : { title: `Updated hours at ${businessName}`, message: 'See the new hours on this business profile.' };
  }

  if (event?.eventType === 'REVIEW_RESPONDED') {
    return isFrench
      ? { title: `Reponse de ${businessName}`, message: 'Cette entreprise a repondu a votre avis.' }
      : { title: `Reply from ${businessName}`, message: 'This business replied to your review.' };
  }

  if (event?.eventType === 'SERVICE_CREATED') {
    const serviceName = String(metadata.name || (isFrench ? 'Un service' : 'A service')).slice(0, 100);
    return isFrench
      ? { title: `Nouveaute chez ${businessName}`, message: `${serviceName} est maintenant disponible.` }
      : { title: `New at ${businessName}`, message: `${serviceName} is now available.` };
  }

  if (event?.eventType === 'PRODUCT_RESTOCKED') {
    const productName = String(metadata.productName || (isFrench ? 'Un produit' : 'A product')).slice(0, 100);
    return isFrench
      ? { title: `De retour chez ${businessName}`, message: `${productName} est de nouveau disponible.` }
      : { title: `Back in stock at ${businessName}`, message: `${productName} is available again.` };
  }

  if (event?.eventType === 'PROMOTION_CREATED') {
    const promotionTitle = String(metadata.title || (isFrench ? 'Une promotion' : 'A promotion')).slice(0, 100);
    const discount = Number(metadata.discountPercent);
    const discountText = Number.isFinite(discount) && discount > 0 ? ` (${discount}% off)` : '';
    if (audienceSegment === 'loyal_customer') {
      return isFrench
        ? { title: `Offre speciale chez ${businessName}`, message: `${promotionTitle}${discountText} pour remercier nos clients fideles.` }
        : { title: `A special offer at ${businessName}`, message: `${promotionTitle}${discountText} for our loyal customers.` };
    }
    if (audienceSegment === 'customer') {
      return isFrench
        ? { title: `Une offre pour vous chez ${businessName}`, message: `${promotionTitle}${discountText} est disponible.` }
        : { title: `An offer for you at ${businessName}`, message: `${promotionTitle}${discountText} is now available.` };
    }
    if (audienceSegment === 'interested') {
      return isFrench
        ? { title: `Une offre chez ${businessName}`, message: `${promotionTitle}${discountText} pour une boutique qui vous interesse.` }
        : { title: `An offer at ${businessName}`, message: `${promotionTitle}${discountText} from a business you like.` };
    }
    return isFrench
      ? { title: `Promotion chez ${businessName}`, message: `${promotionTitle}${discountText} est disponible.` }
      : { title: `Offer at ${businessName}`, message: `${promotionTitle}${discountText} is now available.` };
  }

  if (event?.eventType === 'BUSINESS_MEDIA_UPDATED') {
    return isFrench
      ? { title: `Nouvelles photos chez ${businessName}`, message: 'Decouvrez les nouvelles photos de cette boutique sur GoOn.' }
      : { title: `New photos at ${businessName}`, message: 'See the latest photos from this business on GoOn.' };
  }

  if (event?.eventType === 'DELIVERY_ENABLED') {
    return isFrench
      ? { title: `Livraison disponible chez ${businessName}`, message: 'Cette boutique propose maintenant la livraison.' }
      : { title: `Delivery available at ${businessName}`, message: 'This business now offers delivery.' };
  }

  return null;
}

function isPublicBusiness(company) {
  return Boolean(company && (
    company.setupStatus === 'ready'
    || company.profileValidatedAt
    || company.isVerified === true
    || (company.isDraft !== true && Array.isArray(company.carouselImages) && company.carouselImages.length > 0
      && Array.isArray(company.services) && company.services.length > 1)
  ));
}

function utcDayStart(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

async function forEachLimit(items, limit, handler) {
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      await handler(items[index]);
    }
  });
  await Promise.all(workers);
}

function createBusinessUpdateNotificationService({
  companies = Company,
  products = Product,
  followers = BusinessFollower,
  signals = UserBusinessInterestSignal,
  categorySignals = UserCategoryInterestSignal,
  employees = Employee,
  users = User,
  notificationRecords = Notification,
  deletedAccounts = DeletedAccount,
  firebaseAuth = admin.auth(),
  notifications = notificationEngine,
  userBatchSize = USER_BATCH_SIZE,
  sendConcurrency = 10,
  now = () => new Date(),
} = {}) {
  return {
    async processBusinessUpdateEvent(event) {
      const businessId = String(event?.businessId || '');
      const eventId = String(event?.eventId || '');
      const supportedTypes = ['BUSINESS_LOCATION_CHANGED', 'BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED', 'BUSINESS_HOURS_CHANGED', 'BUSINESS_MEDIA_UPDATED', 'DELIVERY_ENABLED', 'PRODUCT_RESTOCKED', 'REVIEW_RESPONDED', 'SERVICE_CREATED', 'PROMOTION_CREATED'];
      if (!businessId || !eventId || !supportedTypes.includes(event?.eventType)) {
        return { skipped: 'unsupported_event', notified: 0 };
      }

      const company = await companies.findById(businessId)
        .select('_id ownerId name logo categoryId categoryIds businessTypeId setupStatus profileValidatedAt isVerified isDraft carouselImages services')
        .lean();
      if (!isPublicBusiness(company)) return { skipped: 'business_not_public', notified: 0 };

      if (event.eventType === 'PRODUCT_RESTOCKED') {
        const product = await products.findOne({
          _id: String(event.metadata?.productId || ''),
          companyId: company._id,
          status: 'active',
          isAvailable: { $ne: false },
          stockOnHand: { $gt: 0 },
        }).select('name stockOnHand').lean();
        const isRestaurant = canDisplayPublicRestaurantMenu(company);
        const isRetail = canDisplayPublicRetailCatalog(company);
        if (!product || (!isRestaurant && !isRetail) || (isRetail && Number(product.stockOnHand) <= 0)) {
          return { skipped: 'product_not_publicly_available', notified: 0 };
        }
        event.metadata = { ...event.metadata, productName: product.name };
      }

      const visitorSince = new Date(now().getTime() - (VISITOR_WINDOW_DAYS * 24 * 60 * 60 * 1000));
      const companyCategoryIds = [...new Set([
        ...(Array.isArray(company.categoryIds) ? company.categoryIds : []),
        company.categoryId,
        company.businessTypeId,
      ].map((value) => String(value || '').trim()).filter(Boolean))];
      const [followerRows, signalRows, categorySearchRows, mutedRows, employeeRows] = await Promise.all([
        followers.find({ companyId: company._id, notificationsEnabled: { $ne: false } }).select('userId').lean(),
        signals.find({
          businessId: company._id,
          signalType: { $in: ['visit', 'service_view', 'order', 'appointment', 'product_favorite'] },
          delta: { $gt: 0 },
          occurredAt: { $gte: visitorSince },
        }).select('userId signalType delta').limit(5000).lean(),
        companyCategoryIds.length
          ? categorySignals.find({ categoryId: { $in: companyCategoryIds }, delta: { $gt: 0 }, occurredAt: { $gte: visitorSince } }).select('userId categoryId delta occurredAt').limit(5000).lean()
          : Promise.resolve([]),
        followers.find({ companyId: company._id, notificationsEnabled: false }).select('userId').lean(),
        employees.find({ companyId: company._id, status: 'active' }).select('userId').lean(),
      ]);
      const followerUserIds = new Set(followerRows.map((row) => String(row.userId || '')).filter(Boolean));
      const purchaseCounts = new Map();
      const favoriteCounts = new Map();
      const categoryInterestCounts = new Map();
      for (const signal of signalRows) {
        const userId = String(signal.userId || '');
        if (!userId) continue;
        if (['order', 'appointment'].includes(signal.signalType)) {
          purchaseCounts.set(userId, (purchaseCounts.get(userId) || 0) + 1);
        }
        if (signal.signalType === 'product_favorite') {
          favoriteCounts.set(userId, (favoriteCounts.get(userId) || 0) + 1);
        }
      }
      for (const signal of categorySearchRows) {
        const userId = String(signal.userId || '');
        if (userId) categoryInterestCounts.set(userId, (categoryInterestCounts.get(userId) || 0) + Number(signal.delta || 0));
      }
      const excludedUserIds = new Set([
        String(company.ownerId || ''),
        ...employeeRows.map((row) => String(row.userId || '')),
        ...mutedRows.map((row) => String(row.userId || '')),
      ]);
      const recipientIds = [...new Set([
        ...followerUserIds,
        ...signalRows.map((row) => String(row.userId || '')),
        ...categorySearchRows.map((row) => String(row.userId || '')),
        ...(event.eventType === 'REVIEW_RESPONDED' && event.metadata?.reviewerId ? [String(event.metadata.reviewerId)] : []),
      ].filter((userId) => userId && !excludedUserIds.has(userId)))];
      const audienceSegmentByUserId = new Map(recipientIds.map((userId) => {
        const purchaseCount = purchaseCounts.get(userId) || 0;
        const segment = purchaseCount >= 3
          ? 'loyal_customer'
          : purchaseCount > 0
            ? 'customer'
            : favoriteCounts.has(userId) || categoryInterestCounts.has(userId)
              ? 'interested'
              : followerUserIds.has(userId) ? 'follower' : 'visitor';
        return [userId, segment];
      }));
      if (!recipientIds.length) {
        logger.warn(`[BUSINESS_EVENT] ${eventId} ${event.eventType}: no follower, visitor, or category-interest recipients`);
        return { notified: 0 };
      }

      const copy = buildBusinessUpdateCopy(event, 'en', company.name || 'GoOn');
      if (!copy) return { skipped: 'unsupported_event', notified: 0 };

      let notified = 0;
      let candidateCount = 0;
      let eligibleCount = 0;
      let pushSentCount = 0;
      let pushFailedCount = 0;
      let digestQueuedCount = 0;
      let dailyCapSkippedCount = 0;
      for (let offset = 0; offset < recipientIds.length; offset += userBatchSize) {
        const batchIds = recipientIds.slice(offset, offset + userBatchSize);
        const candidates = await users.find({
          _id: { $in: batchIds },
          firebaseUid: { $exists: true, $ne: '' },
          'notificationPreferences.masterEnabled': { $ne: false },
          'notificationPreferences.allowGeneral': { $ne: false },
        }).select('_id firebaseUid name language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations').lean();
        if (!candidates.length) continue;
        candidateCount += candidates.length;

        const firebaseUids = [...new Set(candidates.map((user) => String(user.firebaseUid || '')).filter(Boolean))];
        const [deletedRows, authResult] = await Promise.all([
          deletedAccounts.find({ firebaseUid: { $in: firebaseUids } }).select('firebaseUid').lean(),
          getFirebaseRecipientStatuses(firebaseAuth, firebaseUids),
        ]);
        const deletedUids = new Set(deletedRows.map((row) => String(row.firebaseUid)));
        const missingUids = new Set(authResult.notFoundUids);
        const activeUids = new Set(authResult.users
          .filter((record) => record?.disabled !== true && !missingUids.has(String(record.uid)) && !deletedUids.has(String(record.uid)))
          .map((record) => String(record.uid)));

        const eligibleUsers = candidates.filter((user) => (
          activeUids.has(String(user.firebaseUid))
          && decideBusinessNotification({ eventType: event.eventType, user }).allowed
        ));
        eligibleCount += eligibleUsers.length;
        await forEachLimit(eligibleUsers, sendConcurrency, async (user) => {
          const decision = decideBusinessNotification({ eventType: event.eventType, user });
          const isPublicEventNotification = PUBLIC_EVENT_NOTIFICATION_TYPES.includes(event.eventType);
          const isPromotionNotification = PROMOTION_NOTIFICATION_TYPES.includes(event.eventType);
          const dailyNotificationFilter = {
            receiverId: user._id,
            companyId: company._id,
            createdAt: { $gte: utcDayStart(now()) },
            ...(isPublicEventNotification
              ? {
                  type: 'business_update',
                  'metadata.eventType': { $in: PUBLIC_EVENT_NOTIFICATION_TYPES },
                }
              : isPromotionNotification
                ? {
                    type: 'business_update',
                    'metadata.eventType': { $in: PROMOTION_NOTIFICATION_TYPES },
                  }
                : {
                    type: { $in: ['business_update', 'product_created', 'business_nearby'] },
                    'metadata.eventType': { $nin: [...PUBLIC_EVENT_NOTIFICATION_TYPES, ...PROMOTION_NOTIFICATION_TYPES] },
                  }),
          };
          const dailyCount = await notificationRecords.countDocuments(dailyNotificationFilter);
          const maxDailyNotifications = isPromotionNotification
            ? Number.POSITIVE_INFINITY
            : isPublicEventNotification
              ? MAX_DAILY_PUBLIC_EVENT_NOTIFICATIONS
              : MAX_DAILY_BUSINESS_NOTIFICATIONS;
          if (Number.isFinite(maxDailyNotifications) && dailyCount >= maxDailyNotifications) {
            dailyCapSkippedCount += 1;
            return;
          }

          const localizedCopy = buildBusinessUpdateCopy(
            event,
            getUserNotificationLanguage(user),
            company.name || 'GoOn',
            audienceSegmentByUserId.get(String(user._id)),
          );
          const notificationImageUrl = ['BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED'].includes(event.eventType)
            ? event.metadata?.imageUrl || company.logo || ''
            : company.logo || '';
          const delivery = await notifications.notify({
            receiver: user,
            notification: {
              senderType: 'system',
              senderName: company.name || 'GoOn',
              imageUrl: notificationImageUrl,
              title: localizedCopy.title,
              message: localizedCopy.message,
              type: 'business_update',
              priority: decision.priority,
              status: 'pending',
              read: false,
              companyId: company._id,
              idempotencyKey: `business-update:${eventId}:${user._id}`,
            },
            data: {
              type: 'business_update',
              priority: decision.priority,
              businessId: String(company._id),
              companyId: String(company._id),
              eventType: event.eventType,
              ...(event.eventType === 'BUSINESS_EVENT_CREATED' || event.eventType === 'BUSINESS_EVENT_CANCELLED' ? {
                publicEventId: String(event.metadata?.publicEventId || ''),
                eventTitle: String(event.metadata?.title || '').slice(0, 120),
                eventVenue: String(event.metadata?.venue || '').slice(0, 160),
                eventStartsAt: event.metadata?.startsAt || null,
                eventEndsAt: event.metadata?.endsAt || null,
              } : {}),
              ...(event.eventType === 'PROMOTION_CREATED' && event.metadata?.promotionId
                ? {
                    promotionId: String(event.metadata.promotionId),
                    code: null,
                    promotionTitle: String(event.metadata.title || '').slice(0, 100),
                    discountPercent: Number(event.metadata.discountPercent || 0) || null,
                    currency: String(event.metadata.currency || '').slice(0, 3),
                    minSubtotalMinor: Number(event.metadata.minSubtotalMinor || 0),
                    maxDiscountMinor: Number(event.metadata.maxDiscountMinor || 0) || null,
                    maxRedemptions: Number(event.metadata.maxRedemptions || 0) || null,
                    redemptionCount: Number(event.metadata.redemptionCount || 0),
                    startsAt: event.metadata.startsAt || null,
                    expiresAt: event.metadata.expiresAt || null,
                  }
                : {}),
              reasonCode: categoryInterestCounts.has(String(user._id)) ? 'category_interest' : followerUserIds.has(String(user._id)) ? 'followed_business' : 'recent_activity',
              imageUrl: notificationImageUrl,
            },
            pushOptions: { tokens: extractAllPushTokens(user) },
            legacyDeliveryStatus: true,
          });
          notified += 1;
          if (delivery?.deliveryState === 'sent') pushSentCount += 1;
          else if (delivery?.deliveryState === 'failed') pushFailedCount += 1;
          else if (delivery?.deliveryState === 'digest_queued') digestQueuedCount += 1;
        });
      }

      logger.info(`[BUSINESS_EVENT] ${eventId} ${event.eventType}: candidates=${recipientIds.length}, active=${candidateCount}, eligible=${eligibleCount}, records=${notified}, pushSent=${pushSentCount}, pushFailed=${pushFailedCount}, digestQueued=${digestQueuedCount}, dailyCapSkipped=${dailyCapSkippedCount}`);

      return { notified };
    },
  };
}

const defaultService = createBusinessUpdateNotificationService();
let consumerRegistered = false;

function registerBusinessUpdateNotificationConsumer() {
  if (consumerRegistered) return;
  registerConsumer({
    key: 'business-update-notifications',
    eventTypes: ['BUSINESS_LOCATION_CHANGED', 'BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED', 'BUSINESS_HOURS_CHANGED', 'BUSINESS_MEDIA_UPDATED', 'DELIVERY_ENABLED', 'PRODUCT_RESTOCKED', 'REVIEW_RESPONDED', 'SERVICE_CREATED', 'PROMOTION_CREATED'],
    startFrom: 'latest',
    maxAttempts: 8,
    handle: (event) => defaultService.processBusinessUpdateEvent(event),
  });
  consumerRegistered = true;
}

module.exports = {
  buildBusinessUpdateCopy,
  createBusinessUpdateNotificationService,
  registerBusinessUpdateNotificationConsumer,
};