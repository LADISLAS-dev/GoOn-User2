const { randomUUID } = require('crypto');
const admin = require('./firebaseAdmin');
const BusinessEvent = require('../models/BusinessEvent');
const BusinessProductCampaign = require('../models/BusinessProductCampaign');
const { registerConsumer } = require('./businessEventEngine');
const { createProductFollowerNotificationService } = require('./productFollowerNotificationService');
const logger = require('../utils/logger');

const WINDOW_MS = 10 * 60 * 1000;
const MAX_CAMPAIGN_ATTEMPTS = 8;
const MAX_RETRY_DELAY_MS = 15 * 60 * 1000;

function createProductCreatedAnnouncementService({
  campaigns = BusinessProductCampaign,
  events = BusinessEvent,
  notificationService = createProductFollowerNotificationService(),
  now = () => new Date(),
  windowMs = WINDOW_MS,
  maxAttempts = MAX_CAMPAIGN_ATTEMPTS,
} = {}) {
  async function enqueue(event) {
    const companyId = String(event?.businessId || '');
    const productId = String(event?.metadata?.productId || '');
    if (!companyId || !productId) return { skipped: 'missing_event_identifiers' };

    const eventCreatedAt = new Date(event.createdAt || now());
    const startMs = Math.floor(eventCreatedAt.getTime() / windowMs) * windowMs;
    const windowKey = `product-created:${companyId}:${startMs}`;
    const windowStart = new Date(startMs);
    const windowEnd = new Date(startMs + windowMs);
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
          companyId,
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
        $set: { status: 'processing', leaseToken, leaseUntil: new Date(currentTime.getTime() + 2 * 60 * 1000) },
        $inc: { attempts: 1 },
      },
      { new: true, sort: { availableAt: 1, createdAt: 1 } },
    );
    if (!campaign) return false;

    if (!campaign.cutoffAt) {
      const cutoffAt = now();
      const result = await campaigns.updateOne(
        { _id: campaign._id, status: 'processing', leaseToken, cutoffAt: null },
        { $set: { cutoffAt } },
      );
      if (result.modifiedCount === 1) campaign.cutoffAt = cutoffAt;
      else campaign.cutoffAt = (await campaigns.findById(campaign._id).lean())?.cutoffAt || cutoffAt;
    }

    try {
      const eventRows = await events.find(campaign.singleEventId
        ? { eventId: campaign.singleEventId, eventType: 'PRODUCT_CREATED', businessId: campaign.companyId }
        : { eventType: 'PRODUCT_CREATED', businessId: campaign.companyId, createdAt: { $gte: campaign.windowStart, $lt: campaign.windowEnd } })
        .select('eventId metadata')
        .limit(2000)
        .lean();
      const productIds = [...new Set(eventRows.map((row) => String(row.metadata?.productId || '')).filter(Boolean))];
      if (productIds.length) {
        const result = await notificationService.processProductCreatedEvent({
          eventId: campaign.windowKey,
          eventType: 'PRODUCT_CREATED',
          businessId: String(campaign.companyId),
          metadata: { productIds },
        });
        await campaigns.updateOne(
          { _id: campaign._id, status: 'processing', leaseToken },
          { $set: { status: 'completed', completedAt: now(), notifiedCount: result.notified || 0, lastError: null }, $unset: { leaseToken: '', leaseUntil: '' } },
        );
        return true;
      }

      await campaigns.updateOne(
        { _id: campaign._id, status: 'processing', leaseToken },
        { $set: { status: 'completed', completedAt: now(), skippedCount: 1 }, $unset: { leaseToken: '', leaseUntil: '' } },
      );
      return true;
    } catch (error) {
      const dead = campaign.attempts >= maxAttempts;
      const delayMs = Math.min(MAX_RETRY_DELAY_MS, 1000 * (2 ** Math.max(0, campaign.attempts - 1)));
      await campaigns.updateOne(
        { _id: campaign._id, status: 'processing', leaseToken },
        {
          $set: {
            status: dead ? 'dead' : 'pending',
            availableAt: new Date(now().getTime() + delayMs),
            lastError: String(error?.message || 'Product announcement delivery failed').slice(0, 500),
          },
          $unset: { leaseToken: '', leaseUntil: '' },
        },
      );
      logger.error(`Product-created campaign ${campaign.windowKey} ${dead ? 'dead-lettered' : 'scheduled for retry'}: ${error.message}`);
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

const defaultService = createProductCreatedAnnouncementService();
let consumerRegistered = false;
let serviceTimer = null;
let serviceRunning = false;

function registerProductCreatedAnnouncementConsumer() {
  if (consumerRegistered) return;
  registerConsumer({
    key: 'product-created-announcements',
    eventTypes: ['PRODUCT_CREATED'],
    startFrom: 'latest',
    handle: (event) => defaultService.enqueue(event),
  });
  consumerRegistered = true;
}

function startProductCreatedAnnouncementService({ intervalMs = Number(process.env.GOON_PRODUCT_ANNOUNCEMENT_INTERVAL_MS) || 5000 } = {}) {
  if (serviceTimer) return serviceTimer;
  serviceTimer = setInterval(async () => {
    if (serviceRunning) return;
    serviceRunning = true;
    try {
      await defaultService.processDueCampaigns();
    } catch (error) {
      logger.error(`Product-created announcement worker failed: ${error.message}`);
    } finally {
      serviceRunning = false;
    }
  }, Math.max(1000, intervalMs));
  serviceTimer.unref?.();
  return serviceTimer;
}

module.exports = {
  createProductCreatedAnnouncementService,
  registerProductCreatedAnnouncementConsumer,
  startProductCreatedAnnouncementService,
};