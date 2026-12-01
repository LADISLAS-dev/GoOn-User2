const admin = require('./firebaseAdmin');
const Product = require('../models/Product');
const Company = require('../models/company');
const BusinessFollower = require('../models/BusinessFollower');
const UserBusinessInterestSignal = require('../models/UserBusinessInterestSignal');
const Employee = require('../models/Employee');
const DeletedAccount = require('../models/DeletedAccount');
const User = require('../models/User');
const Notification = require('../models/Notification');
const UserCategoryInterestSignal = require('../models/UserCategoryInterestSignal');
const { notificationEngine } = require('./notificationEngine');
const { registerConsumer } = require('./businessEventEngine');
const { canDisplayPublicRetailCatalog, canDisplayPublicRestaurantMenu } = require('./productService');
const { decideBusinessNotification } = require('./businessNotificationDecisionService');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const { getUserNotificationLanguage } = require('../utils/notificationLocalization');
const { getFirebaseRecipientStatuses } = require('./firebaseRecipientStatusService');
const logger = require('../utils/logger');

const FOLLOWER_BATCH_SIZE = 100;
const SEND_CONCURRENCY = 10;
const MAX_DAILY_BUSINESS_NOTIFICATIONS = 2;

function utcDayStart(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function buildProductCreatedCopy(language, businessName, productName, audienceSegment = 'visitor') {
  const isFrench = String(language || '').toLowerCase().startsWith('fr');
  const productNames = (Array.isArray(productName) ? productName : [productName])
    .map((name) => String(name || '').trim())
    .filter(Boolean)
    .slice(0, 3);
  const productCount = Array.isArray(productName) ? productName.length : 1;
  if (productCount > 1) {
    const names = productNames.join(', ');
    const remaining = productCount > productNames.length
      ? (isFrench ? ` et ${productCount - productNames.length} autres` : ` and ${productCount - productNames.length} more`)
      : '';
    return isFrench
      ? { title: `Nouveautes chez ${businessName}`, message: `${productCount} nouveaux produits ont ete ajoutes${names ? ` : ${names}${remaining}` : ''}.` }
      : { title: `New products at ${businessName}`, message: `${productCount} new products were added${names ? `: ${names}${remaining}` : ''}.` };
  }
  if (audienceSegment === 'loyal_customer') {
    return isFrench
      ? { title: `Nouveaute pour nos clients fideles`, message: `${productName} vient d'etre ajoute chez ${businessName}.` }
      : { title: `New for our regulars`, message: `${productName} was just added at ${businessName}.` };
  }
  return isFrench
    ? {
        title: `Nouveauté chez ${businessName}`,
        message: `${productName} vient d’être ajouté. Découvre-le maintenant.`,
      }
    : {
        title: `New at ${businessName}`,
        message: `${productName} was just added. Discover it now.`,
      };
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

function createProductFollowerNotificationService({
  products = Product,
  companies = Company,
  followers = BusinessFollower,
  signals = UserBusinessInterestSignal,
  categorySignals = UserCategoryInterestSignal,
  employees = Employee,
  users = User,
  deletedAccounts = DeletedAccount,
  firebaseAuth = admin.auth(),
  notifications = notificationEngine,
  notificationRecords = Notification,
  followerBatchSize = FOLLOWER_BATCH_SIZE,
  sendConcurrency = SEND_CONCURRENCY,
  now = () => new Date(),
} = {}) {
  return {
    async processProductCreatedEvent(event) {
      const businessId = String(event?.businessId || '');
      const productIds = [...new Set([
        ...(Array.isArray(event?.metadata?.productIds) ? event.metadata.productIds : []),
        event?.metadata?.productId,
      ].map((value) => String(value || '').trim()).filter(Boolean))].slice(0, 100);
      if (!businessId || !productIds.length) return { skipped: 'missing_event_identifiers', notified: 0 };

      const productFilter = {
        _id: productIds.length === 1 ? productIds[0] : { $in: productIds },
        companyId: businessId,
        status: 'active',
        isAvailable: { $ne: false },
      };
      const loadedProducts = productIds.length === 1
        ? [await products.findOne(productFilter).lean()].filter(Boolean)
        : await products.find(productFilter).select('_id name imageUrl status isAvailable stockOnHand').limit(100).lean();
      const company = await companies.findById(businessId)
        .select('name logo ownerId categoryId categoryIds businessTypeId setupStatus profileValidatedAt')
        .lean();
      if (!loadedProducts.length || !company) return { skipped: 'product_or_company_missing', notified: 0 };

      const isRestaurant = canDisplayPublicRestaurantMenu(company);
      const isRetail = canDisplayPublicRetailCatalog(company);
      const publicProducts = loadedProducts.filter((product) => (
        (isRestaurant || isRetail) && (!isRetail || Number(product.stockOnHand) > 0)
      ));
      if (!publicProducts.length) {
        return { skipped: 'product_not_publicly_available', notified: 0 };
      }
      const publicProductIds = publicProducts.map((product) => String(product._id));
      const publicProductNames = publicProducts.map((product) => String(product.name || '')).filter(Boolean);

      const visitorSince = new Date(now().getTime() - (90 * 24 * 60 * 60 * 1000));
      const companyCategoryIds = [...new Set([
        ...(Array.isArray(company.categoryIds) ? company.categoryIds : []),
        company.categoryId,
        company.businessTypeId,
      ].map((value) => String(value || '').trim()).filter(Boolean))];
      const [signalRows, categorySearchRows, mutedRows, employeeRows] = await Promise.all([
        signals.find({
          businessId: company._id,
          signalType: { $in: ['visit', 'product_view', 'service_view', 'order', 'appointment', 'product_favorite'] },
          delta: { $gt: 0 },
          occurredAt: { $gte: visitorSince },
        }).select('userId signalType').limit(5000).lean(),
        companyCategoryIds.length
          ? categorySignals.find({ categoryId: { $in: companyCategoryIds }, delta: { $gt: 0 }, occurredAt: { $gte: visitorSince } }).select('userId categoryId delta').limit(5000).lean()
          : Promise.resolve([]),
        followers.find({ companyId: company._id, notificationsEnabled: false }).select('userId').lean(),
        employees.find({ companyId: company._id, status: 'active' }).select('userId').lean(),
      ]);
      const excludedUserIds = new Set([
        String(company.ownerId || ''),
        ...mutedRows.map((row) => String(row.userId || '')),
        ...employeeRows.map((row) => String(row.userId || '')),
      ]);
      const recipientIds = new Set();
      const followerUserIds = new Set();
      const purchaseCounts = new Map();
      const favoriteCounts = new Map();
      const categoryInterestCounts = new Map();
      let cursor = null;
      while (true) {
        const followerFilter = {
          companyId: company._id,
          notificationsEnabled: { $ne: false },
          ...(cursor ? { _id: { $gt: cursor } } : {}),
        };
        const followerRows = await followers.find(followerFilter)
          .select('_id userId')
          .sort({ _id: 1 })
          .limit(followerBatchSize)
          .lean();
        if (!followerRows.length) break;
        for (const follower of followerRows) {
          const userId = String(follower.userId || '');
          if (userId && !excludedUserIds.has(userId)) {
            recipientIds.add(userId);
            followerUserIds.add(userId);
          }
        }
        cursor = followerRows[followerRows.length - 1]._id;
      }

      for (const signal of signalRows) {
        const userId = String(signal.userId || '');
        if (!userId || excludedUserIds.has(userId)) continue;
        recipientIds.add(userId);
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
      for (const signal of categorySearchRows) {
        const userId = String(signal.userId || '');
        if (userId && !excludedUserIds.has(userId)) recipientIds.add(userId);
      }
      if (!recipientIds.size) return { notified: 0 };

      const recipientList = [...recipientIds];
      let notified = 0;
      for (let offset = 0; offset < recipientList.length; offset += followerBatchSize) {
        const userIds = recipientList.slice(offset, offset + followerBatchSize);
        const candidates = await users.find({
          _id: { $in: userIds },
          firebaseUid: { $exists: true, $ne: '' },
          'notificationPreferences.masterEnabled': { $ne: false },
          'notificationPreferences.allowGeneral': { $ne: false },
        })
          .select('_id firebaseUid name language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations')
          .lean();

        const firebaseUids = [...new Set(candidates.map((user) => String(user.firebaseUid || '')).filter(Boolean))];
        const deletedRows = firebaseUids.length
          ? await deletedAccounts.find({ firebaseUid: { $in: firebaseUids } }).select('firebaseUid').lean()
          : [];
        const deletedUids = new Set(deletedRows.map((row) => String(row.firebaseUid)));
        const activeUids = [...new Set(firebaseUids.filter((uid) => !deletedUids.has(uid)))];
        let activeFirebaseUids = new Set();
        if (activeUids.length) {
          const authResult = await getFirebaseRecipientStatuses(firebaseAuth, activeUids);
          const missingUids = new Set(authResult.notFoundUids);
          activeFirebaseUids = new Set(authResult.users
            .filter((record) => record?.disabled !== true && !missingUids.has(String(record.uid)))
            .map((record) => String(record.uid)));
        }

        const eligibleUsers = candidates.filter((user) => {
          if (!activeFirebaseUids.has(String(user.firebaseUid))) return false;
          return decideBusinessNotification({ eventType: 'PRODUCT_CREATED', user }).allowed;
        });
        await forEachLimit(eligibleUsers, sendConcurrency, async (user) => {
          const decision = decideBusinessNotification({ eventType: 'PRODUCT_CREATED', user });
          const dailyCount = await notificationRecords.countDocuments({
            receiverId: user._id,
            companyId: company._id,
            type: { $in: ['business_update', 'product_created', 'business_nearby'] },
            createdAt: { $gte: utcDayStart(now()) },
          });
          if (dailyCount >= MAX_DAILY_BUSINESS_NOTIFICATIONS) return;

          const purchaseCount = purchaseCounts.get(String(user._id)) || 0;
          const segment = purchaseCount >= 3
            ? 'loyal_customer'
            : purchaseCount > 0
              ? 'customer'
              : favoriteCounts.has(String(user._id)) || categoryInterestCounts.has(String(user._id))
                ? 'interested'
                : followerUserIds.has(String(user._id)) ? 'follower' : 'visitor';
          const copy = buildProductCreatedCopy(getUserNotificationLanguage(user), company.name, publicProductNames, segment);
          const notificationEventKey = publicProductIds.length === 1
            ? `product:${publicProductIds[0]}:created`
            : `product-digest:${event.eventId}`;
          await notifications.notify({
            receiver: user,
            notification: {
              senderType: 'system',
              senderName: company.name,
              imageUrl: publicProducts.length === 1 ? publicProducts[0].imageUrl || company.logo || '' : company.logo || '',
              companyId: company._id,
              title: copy.title,
              message: copy.message,
              type: 'product_created',
              priority: decision.priority,
              status: 'pending',
              read: false,
              idempotencyKey: `${notificationEventKey}:${user._id}`,
            },
            data: {
              businessId: String(company._id),
              businessName: company.name,
              reasonCode: categoryInterestCounts.has(String(user._id)) ? 'category_interest' : followerUserIds.has(String(user._id)) ? 'followed_business' : 'recent_activity',
              priority: decision.priority,
              ...(publicProductIds.length === 1 ? { productId: publicProductIds[0] } : { productIds: publicProductIds }),
            },
            pushOptions: { tokens: extractAllPushTokens(user) },
            legacyDeliveryStatus: true,
          });
          notified += 1;
        });
      }
      return publicProductIds.length > 1 ? { notified, productCount: publicProductIds.length } : { notified };
    },
  };
}

const defaultService = createProductFollowerNotificationService();
let registered = false;

function registerProductCreatedFollowerConsumer() {
  if (registered) return;
  registerConsumer({
    key: 'product-follower-notifications',
    eventTypes: ['PRODUCT_CREATED'],
    startFrom: 'latest',
    maxAttempts: 8,
    handle: (event) => defaultService.processProductCreatedEvent(event),
  });
  registered = true;
}

module.exports = {
  buildProductCreatedCopy,
  createProductFollowerNotificationService,
  registerProductCreatedFollowerConsumer,
};
