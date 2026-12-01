const { randomUUID } = require('crypto');
const admin = require('./firebaseAdmin');
const BusinessEvent = require('../models/BusinessEvent');
const BusinessCreatedCampaign = require('../models/BusinessCreatedCampaign');
const Company = require('../models/company');
const DeletedAccount = require('../models/DeletedAccount');
const User = require('../models/User');
const { notificationEngine } = require('./notificationEngine');
const { registerConsumer } = require('./businessEventEngine');
const { decideBusinessNotification } = require('./businessNotificationDecisionService');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const { getUserNotificationLanguage } = require('../utils/notificationLocalization');
const { getFirebaseRecipientStatuses } = require('./firebaseRecipientStatusService');
const logger = require('../utils/logger');

const ANNOUNCEMENT_WINDOW_MS = 10 * 60 * 1000;
const CAMPAIGN_BATCH_SIZE = 100;
const SEND_CONCURRENCY = 10;
const CAMPAIGN_LEASE_MS = 2 * 60 * 1000;
const MAX_CAMPAIGN_ATTEMPTS = 8;
const MAX_RETRY_DELAY_MS = 15 * 60 * 1000;

function buildBusinessCreatedCopy(language, businessCount, businessName = '') {
  const isFrench = String(language || '').toLowerCase().startsWith('fr');
  if (businessCount === 1) {
    return isFrench
      ? { title: '🎉 Nouvelle entreprise sur GoOn', message: `${businessName || 'Une nouvelle entreprise'} vient de rejoindre GoOn. Découvrez-la maintenant.` }
      : { title: '🎉 New business on GoOn', message: `${businessName || 'A new business'} just joined GoOn. Discover it now.` };
  }
  return isFrench
    ? { title: '🎉 Nouvelles entreprises sur GoOn', message: `${businessCount} nouvelles entreprises viennent de rejoindre GoOn. Découvrez-les maintenant.` }
    : { title: '🎉 New businesses on GoOn', message: `${businessCount} new businesses have joined GoOn. Discover them now.` };
}

function selectActiveBusinessAnnouncementUsers(users, { deletedUids = [], firebaseUsers = [], notFoundUids = [] } = {}) {
  const deleted = new Set(deletedUids.map(String));
  const notFound = new Set(notFoundUids.map(String));
  const activeFirebaseUids = new Set(firebaseUsers.filter((record) => record && record.disabled !== true).map((record) => String(record.uid)));

  return users.filter((user) => {
    const uid = String(user?.firebaseUid || '');
    if (!uid || deleted.has(uid) || notFound.has(uid) || !activeFirebaseUids.has(uid)) return false;
    return decideBusinessNotification({ eventType: 'BUSINESS_CREATED', user }).allowed;
  });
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

function createBusinessCreatedAnnouncementService({
  campaigns = BusinessCreatedCampaign,
  events = BusinessEvent,
  companies = Company,
  users = User,
  deletedAccounts = DeletedAccount,
  firebaseAuth = admin.auth(),
  notificationSender = notificationEngine,
  now = () => new Date(),
  windowMs = ANNOUNCEMENT_WINDOW_MS,
} = {}) {
  async function enqueue(event) {
    const eventCreatedAt = new Date(event.createdAt || now());
    const startMs = Math.floor(eventCreatedAt.getTime() / windowMs) * windowMs;
    const windowStart = new Date(startMs);
    const windowEnd = new Date(startMs + windowMs);
    const windowKey = `business-created:${startMs}`;

    const existing = await campaigns.findOne({ windowKey }).lean();
    let targetKey = windowKey;
    let targetStart = windowStart;
    let targetEnd = windowEnd;
    let singleEventId = null;

    if (existing && ['processing', 'completed', 'dead'].includes(existing.status)
      && existing.cutoffAt && eventCreatedAt > existing.cutoffAt) {
      targetKey = `${windowKey}:late:${event.eventId}`;
      targetStart = now();
      targetEnd = new Date(targetStart.getTime() + windowMs);
      singleEventId = event.eventId;
    } else if (existing && ['completed', 'dead'].includes(existing.status)) {
      return existing;
    }

    return campaigns.findOneAndUpdate(
      { windowKey: targetKey },
      {
        $setOnInsert: {
          windowKey: targetKey,
          windowStart: targetStart,
          windowEnd: targetEnd,
          singleEventId,
          status: 'pending',
          availableAt: targetEnd,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  }

  async function loadPublicBusinesses(campaign) {
    const eventFilter = campaign.singleEventId
      ? { eventId: campaign.singleEventId, eventType: 'BUSINESS_CREATED' }
      : {
          eventType: 'BUSINESS_CREATED',
          createdAt: { $gte: campaign.windowStart, $lt: campaign.windowEnd },
        };
    const eventRows = await events.find(eventFilter).select('businessId').limit(2000).lean();
    const businessIds = [...new Set(eventRows.map((event) => String(event.businessId || '')).filter(Boolean))];
    if (!businessIds.length) return [];

    return companies.find({
      _id: { $in: businessIds },
      $or: [{ setupStatus: 'ready' }, { profileValidatedAt: { $ne: null } }],
    }).select('_id name logo backgroundImage carouselImages').lean();
  }

  async function getActiveRecipients(candidateUsers) {
    const firebaseUids = [...new Set(candidateUsers.map((user) => String(user.firebaseUid || '')).filter(Boolean))];
    if (!firebaseUids.length) return [];

    const deletedRows = await deletedAccounts.find({ firebaseUid: { $in: firebaseUids } }).select('firebaseUid').lean();
    const deletedUids = deletedRows.map((account) => account.firebaseUid);
    const eligibleUids = firebaseUids.filter((uid) => !deletedUids.includes(uid));
    if (!eligibleUids.length) return [];

    const authResult = await getFirebaseRecipientStatuses(firebaseAuth, eligibleUids);
    return selectActiveBusinessAnnouncementUsers(candidateUsers, {
      deletedUids,
      firebaseUsers: authResult.users,
      notFoundUids: authResult.notFoundUids,
    });
  }

  async function sendToRecipient(user, businesses, campaign) {
    const businessCount = businesses.length;
    const singleBusiness = businessCount === 1 ? businesses[0] : null;
    const copy = buildBusinessCreatedCopy(getUserNotificationLanguage(user), businessCount, singleBusiness?.name || '');
    const businessIds = businesses.slice(0, 10).map((business) => String(business._id));
    const decision = decideBusinessNotification({ eventType: 'BUSINESS_CREATED', user });

    return notificationSender.notify({
      receiver: user,
      notification: {
        senderType: 'system',
        senderName: 'GoOn',
        ...(singleBusiness ? { imageUrl: singleBusiness.logo || singleBusiness.backgroundImage || singleBusiness.carouselImages?.[0] || '' } : {}),
        title: copy.title,
        message: copy.message,
        type: 'business_created',
        priority: decision.priority,
        status: 'pending',
        read: false,
        idempotencyKey: `business-created:${campaign.windowKey}:${user._id}`,
      },
      data: {
        businessCount,
        businessIds,
        priority: decision.priority,
        ...(singleBusiness ? { businessId: String(singleBusiness._id) } : {}),
        ...(singleBusiness ? { reasonCode: 'new_on_goon' } : {}),
      },
      pushOptions: { tokens: extractAllPushTokens(user) },
      legacyDeliveryStatus: true,
    });
  }

  async function processNextCampaign() {
    const currentTime = now();
    const leaseToken = randomUUID();
    const campaign = await campaigns.findOneAndUpdate(
      {
        $or: [
          { status: 'pending', availableAt: { $lte: currentTime }, windowEnd: { $lte: currentTime } },
          { status: 'processing', leaseUntil: { $lte: currentTime } },
        ],
      },
      {
        $set: { status: 'processing', leaseToken, leaseUntil: new Date(currentTime.getTime() + CAMPAIGN_LEASE_MS) },
        $inc: { attempts: 1 },
      },
      { new: true, sort: { availableAt: 1, createdAt: 1 } },
    );
    if (!campaign) return false;

    if (!campaign.cutoffAt) {
      const cutoffAt = now();
      const cutoffResult = await campaigns.updateOne(
        { _id: campaign._id, status: 'processing', leaseToken, cutoffAt: null },
        { $set: { cutoffAt } },
      );
      if (cutoffResult.modifiedCount === 1) campaign.cutoffAt = cutoffAt;
      else {
        const refreshed = await campaigns.findById(campaign._id).lean();
        campaign.cutoffAt = refreshed?.cutoffAt || cutoffAt;
      }
    }

    try {
      const businesses = await loadPublicBusinesses(campaign);
      if (!businesses.length) {
        await campaigns.updateOne(
          { _id: campaign._id, status: 'processing', leaseToken },
          { $set: { status: 'completed', completedAt: now(), lastError: null }, $unset: { leaseToken: '', leaseUntil: '' } },
        );
        return true;
      }

      let cursor = campaign.recipientCursor || null;
      while (true) {
        const filter = {
          firebaseUid: { $exists: true, $ne: '' },
          'notificationPreferences.masterEnabled': { $ne: false },
          'notificationPreferences.allowGeneral': { $ne: false },
          ...(cursor ? { _id: { $gt: cursor } } : {}),
        };
        const candidates = await users.find(filter)
          .select('_id firebaseUid name language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations')
          .sort({ _id: 1 })
          .limit(CAMPAIGN_BATCH_SIZE)
          .lean();
        if (!candidates.length) break;

        const activeRecipients = await getActiveRecipients(candidates);
        await forEachLimit(activeRecipients, SEND_CONCURRENCY, (user) => sendToRecipient(user, businesses, campaign));
        cursor = candidates[candidates.length - 1]._id;

        const saved = await campaigns.updateOne(
          { _id: campaign._id, status: 'processing', leaseToken },
          {
            $set: { recipientCursor: cursor, leaseUntil: new Date(now().getTime() + CAMPAIGN_LEASE_MS) },
            $inc: { eligibleCount: activeRecipients.length, notificationCount: activeRecipients.length, skippedCount: candidates.length - activeRecipients.length },
          },
        );
        if (saved.modifiedCount !== 1) return false;
      }

      await campaigns.updateOne(
        { _id: campaign._id, status: 'processing', leaseToken },
        { $set: { status: 'completed', completedAt: now(), lastError: null }, $unset: { leaseToken: '', leaseUntil: '' } },
      );
      return true;
    } catch (error) {
      const dead = campaign.attempts >= MAX_CAMPAIGN_ATTEMPTS;
      const delayMs = Math.min(MAX_RETRY_DELAY_MS, 1000 * (2 ** Math.max(0, campaign.attempts - 1)));
      await campaigns.updateOne(
        { _id: campaign._id, status: 'processing', leaseToken },
        {
          $set: {
            status: dead ? 'dead' : 'pending',
            availableAt: new Date(now().getTime() + delayMs),
            lastError: String(error?.message || 'Business announcement delivery failed').slice(0, 500),
          },
          $unset: { leaseToken: '', leaseUntil: '' },
        },
      );
      logger.error(`Business-created campaign ${campaign.windowKey} ${dead ? 'dead-lettered' : 'scheduled for retry'}: ${error.message}`);
      return false;
    }
  }

  async function processDueCampaigns({ limit = 5 } = {}) {
    let processed = 0;
    for (let index = 0; index < limit; index += 1) {
      if (!await processNextCampaign()) break;
      processed += 1;
    }
    return processed;
  }

  return { enqueue, processNextCampaign, processDueCampaigns };
}

const defaultService = createBusinessCreatedAnnouncementService();
let consumerRegistered = false;
let serviceTimer = null;
let serviceRunning = false;

function registerBusinessCreatedConsumer() {
  if (consumerRegistered) return;
  registerConsumer({
    key: 'business-created-announcements',
    eventTypes: ['BUSINESS_CREATED'],
    startFrom: 'latest',
    handle: (event) => defaultService.enqueue(event),
  });
  consumerRegistered = true;
}

function startBusinessCreatedAnnouncementService({ intervalMs = Number(process.env.GOON_BUSINESS_ANNOUNCEMENT_INTERVAL_MS) || 5000 } = {}) {
  if (serviceTimer) return serviceTimer;
  serviceTimer = setInterval(async () => {
    if (serviceRunning) return;
    serviceRunning = true;
    try {
      await defaultService.processDueCampaigns();
    } catch (error) {
      logger.error(`Business-created announcement worker failed: ${error.message}`);
    } finally {
      serviceRunning = false;
    }
  }, Math.max(1000, intervalMs));
  serviceTimer.unref?.();
  return serviceTimer;
}

module.exports = {
  buildBusinessCreatedCopy,
  createBusinessCreatedAnnouncementService,
  registerBusinessCreatedConsumer,
  selectActiveBusinessAnnouncementUsers,
  startBusinessCreatedAnnouncementService,
};