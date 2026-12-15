const MarketplaceListing = require('../models/MarketplaceListing');
const User = require('../models/User');
const { notificationEngine } = require('./notificationEngine');
const { getUserNotificationLanguage } = require('../utils/notificationLocalization');

const REMINDER_DAYS_BEFORE = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const POLL_INTERVAL_MS = 60 * 60 * 1000;
const SCAN_LIMIT = 200;

let intervalRef = null;
let isTickRunning = false;

function buildExpiryReminderCopy(language, title) {
  const isFrench = String(language || '').toLowerCase().startsWith('fr');
  return isFrench
    ? {
        title: 'Annonce bientôt expirée',
        message: `Votre annonce « ${title} » expire dans ${REMINDER_DAYS_BEFORE} jours. Renouvelez-la pour rester visible.`,
      }
    : {
        title: 'Listing expiring soon',
        message: `Your listing “${title}” expires in ${REMINDER_DAYS_BEFORE} days. Renew it to stay visible.`,
      };
}

async function processMarketplaceExpiryReminders(now = new Date()) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const horizon = new Date(nowDate.getTime() + (REMINDER_DAYS_BEFORE * DAY_MS));
  const listings = await MarketplaceListing.find({
    status: 'active',
    expiresAt: { $gt: nowDate, $lte: horizon },
    expiryReminderSentAt: null,
  }).select('_id companyId createdBy title listingType expiresAt').limit(SCAN_LIMIT).lean();

  let sent = 0;
  for (const listing of listings) {
    const receiver = await User.findById(listing.createdBy).lean();
    if (receiver?._id) {
      const language = getUserNotificationLanguage(receiver);
      const copy = buildExpiryReminderCopy(language, listing.title);
      await notificationEngine.notify({
        receiver,
        notification: {
          companyId: listing.companyId,
          senderType: 'system',
          title: copy.title,
          message: copy.message,
          type: 'marketplace_expiry',
          read: false,
          status: 'pending',
          idempotencyKey: `marketplace:${listing._id}:expiry:${new Date(listing.expiresAt).toISOString().slice(0, 10)}`,
        },
        data: {
          type: 'marketplace_expiry',
          listingId: String(listing._id),
          companyId: String(listing.companyId),
        },
      });
      sent += 1;
    }
    await MarketplaceListing.updateOne(
      { _id: listing._id },
      { $set: { expiryReminderSentAt: new Date() } }
    );
  }

  return { scanned: listings.length, sent };
}

function startMarketplaceExpiryReminderService() {
  if (intervalRef) return intervalRef;
  intervalRef = setInterval(async () => {
    if (isTickRunning) return;
    isTickRunning = true;
    try {
      await processMarketplaceExpiryReminders();
    } catch (error) {
      console.error('Marketplace expiry reminder failed:', error?.message || error);
    } finally {
      isTickRunning = false;
    }
  }, POLL_INTERVAL_MS);
  intervalRef.unref?.();
  return intervalRef;
}

function stopMarketplaceExpiryReminderService() {
  if (intervalRef) {
    clearInterval(intervalRef);
    intervalRef = null;
  }
}

module.exports = {
  REMINDER_DAYS_BEFORE,
  buildExpiryReminderCopy,
  processMarketplaceExpiryReminders,
  startMarketplaceExpiryReminderService,
  stopMarketplaceExpiryReminderService,
};
