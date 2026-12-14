const User = require('../models/User');
const Notification = require('../models/Notification');
const { randomUUID } = require('crypto');
const { sendExpoPushNotifications, resolveNotificationPreferences, isTypeAllowedByPreferences } = require('../utils/expoPush');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const { buildDigestCopy, getUserNotificationLanguage } = require('../utils/notificationLocalization');

const DIGEST_POLL_MS = 60 * 1000;
const DIGEST_LEASE_MS = 5 * 60 * 1000;
const DIGEST_BATCH_LIMIT = 1000;
const DIGEST_SCAN_BATCH = 250;

let digestIntervalRef = null;
let digestRunning = false;
let digestCursor = null;

function getPreference(user, key, fallback) {
  const prefs = user?.notificationPreferences || {};
  return prefs[key] === undefined || prefs[key] === null ? fallback : prefs[key];
}

async function processUserDigest(user, dependencies = {}) {
  const users = dependencies.users || User;
  const notifications = dependencies.notifications || Notification;
  const sendPush = dependencies.sendPush || sendExpoPushNotifications;
  const digestEnabled = Boolean(getPreference(user, 'digestEnabled', false));
  const masterEnabled = Boolean(getPreference(user, 'masterEnabled', true));

  if (!masterEnabled || !digestEnabled) return;

  const now = new Date();
  const leaseToken = randomUUID();
  const leaseExpiry = new Date(now.getTime() + DIGEST_LEASE_MS);

  const interrupted = await users.findOneAndUpdate(
    {
      _id: user._id,
      'notificationDigestLease.state': { $in: ['sending', 'recovering'] },
      'notificationDigestLease.expiresAt': { $lte: now },
    },
    { $set: { 'notificationDigestLease.token': leaseToken, 'notificationDigestLease.state': 'recovering', 'notificationDigestLease.expiresAt': leaseExpiry } },
    { new: true },
  ).select('+notificationDigestLease');

  if (interrupted) {
    await notifications.updateMany(
      { _id: { $in: interrupted.notificationDigestLease.notificationIds }, receiverId: user._id, deliveryState: 'digest_queued' },
      { $set: { deliveryState: 'digest_uncertain', errorMessage: 'Digest delivery interrupted; automatic resend disabled' } },
    );
    await users.updateOne(
      { _id: user._id, 'notificationDigestLease.token': leaseToken, 'notificationDigestLease.state': 'recovering' },
      { $unset: { notificationDigestLease: '' } },
    );
  }

  const claimed = await users.findOneAndUpdate(
    {
      _id: user._id,
      'notificationPreferences.digestEnabled': true,
      'notificationPreferences.masterEnabled': { $ne: false },
      $or: [
        { notificationDigestLease: { $exists: false } },
        { notificationDigestLease: null },
        { 'notificationDigestLease.state': 'claimed', 'notificationDigestLease.expiresAt': { $lte: now } },
      ],
    },
    { $set: { notificationDigestLease: { token: leaseToken, state: 'claimed', expiresAt: leaseExpiry, notificationIds: [] } } },
    { new: true },
  );
  if (!claimed) return;

  try {
    const intervalHours = Math.max(1, Math.min(24, Number(getPreference(claimed, 'digestIntervalHours', 4))));
    const lastSentAtRaw = getPreference(claimed, 'digestLastSentAt', null);
    const lastSentAt = lastSentAtRaw ? new Date(lastSentAtRaw) : null;

    if (lastSentAt && now.getTime() - lastSentAt.getTime() < intervalHours * 60 * 60 * 1000) return;

    const queuedNotifications = await notifications.find({
      receiverId: user._id,
      deliveryState: 'digest_queued',
      digestSentAt: null,
    })
      .select('_id type')
      .sort({ createdAt: 1 })
      .limit(DIGEST_BATCH_LIMIT)
      .lean();

    if (!queuedNotifications.length) return;

    const preferences = resolveNotificationPreferences(claimed);
    const queued = queuedNotifications.filter((notification) => isTypeAllowedByPreferences(preferences, notification.type));
    const disabledIds = queuedNotifications.filter((notification) => !isTypeAllowedByPreferences(preferences, notification.type)).map((notification) => notification._id);
    if (disabledIds.length) {
      await notifications.updateMany(
        { _id: { $in: disabledIds }, receiverId: user._id, deliveryState: 'digest_queued' },
        { $set: { deliveryState: 'failed', errorMessage: 'Notification disabled by user preferences' } },
      );
    }
    if (!queued.length) return;

    const tokens = extractAllPushTokens(claimed);
    if (!tokens.length) return;

    const byType = queued.reduce((acc, notification) => {
      const type = String(notification?.type || 'general').toLowerCase();
      acc[type] = (acc[type] || 0) + 1;
      return acc;
    }, {});

    const totalCount = queued.length;
    const { title, body } = buildDigestCopy(getUserNotificationLanguage(claimed), totalCount, byType);
    const queuedIds = queued.map((notification) => notification._id);
    const started = await users.updateOne(
      {
        _id: user._id,
        'notificationDigestLease.token': leaseToken,
        'notificationDigestLease.state': 'claimed',
        'notificationDigestLease.expiresAt': { $gt: new Date() },
        'notificationPreferences.digestEnabled': true,
        'notificationPreferences.masterEnabled': { $ne: false },
        'notificationPreferences.allowMessages': preferences.allowMessages ? { $ne: false } : false,
        'notificationPreferences.allowBookings': preferences.allowBookings ? { $ne: false } : false,
        'notificationPreferences.allowGeneral': preferences.allowGeneral ? { $ne: false } : false,
      },
      { $set: { 'notificationDigestLease.state': 'sending', 'notificationDigestLease.notificationIds': queuedIds } },
    );
    if (started.modifiedCount !== 1) return;

    let pushResult;
    try {
      pushResult = await sendPush({ tokens, title, body, data: { type: 'digest', totalCount, byType, generatedAt: now.toISOString() } });
    } catch (error) {
      pushResult = { success: false, results: [{ status: 'rejected', reason: error }] };
    }

    const uncertain = !pushResult.success && (!Array.isArray(pushResult.results) || pushResult.results.some(
      (result) => result.status === 'rejected' || result.value?.uncertain,
    ));
    if (pushResult.success || uncertain) {
      await notifications.updateMany(
        { _id: { $in: queuedIds }, receiverId: user._id, deliveryState: 'digest_queued' },
        { $set: pushResult.success
          ? { deliveryState: 'digest_sent', digestSentAt: now, errorMessage: null }
          : { deliveryState: 'digest_uncertain', errorMessage: 'Digest delivery uncertain; automatic resend disabled' } },
      );
    }

    await users.updateOne(
      { _id: user._id, 'notificationDigestLease.token': leaseToken, 'notificationDigestLease.state': 'sending' },
      {
        ...(pushResult.success ? { $set: { 'notificationPreferences.digestLastSentAt': now } } : {}),
        $unset: { notificationDigestLease: '' },
      },
    );
  } finally {
    await users.updateOne(
      { _id: user._id, 'notificationDigestLease.token': leaseToken, 'notificationDigestLease.state': 'claimed' },
      { $unset: { notificationDigestLease: '' } },
    );
  }
}

async function digestTick() {
  if (digestRunning) return;
  digestRunning = true;

  try {
    const filter = {
      'notificationPreferences.digestEnabled': true,
      'notificationPreferences.masterEnabled': { $ne: false },
    };
    if (digestCursor) filter._id = { $gt: digestCursor };
    let users = await User.find(filter)
      .select('_id language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations')
      .sort({ _id: 1 })
      .limit(DIGEST_SCAN_BATCH)
      .lean();
    if (!users.length && digestCursor) {
      digestCursor = null;
      users = await User.find({
        'notificationPreferences.digestEnabled': true,
        'notificationPreferences.masterEnabled': { $ne: false },
      })
        .select('_id language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations')
        .sort({ _id: 1 })
        .limit(DIGEST_SCAN_BATCH)
        .lean();
    }
    if (users.length) digestCursor = users[users.length - 1]._id;
    if (users.length < DIGEST_SCAN_BATCH) digestCursor = null;

    for (const user of users) {
      try {
        await processUserDigest(user);
      } catch (error) {
        console.error('Digest user processing error:', error.message);
      }
    }
  } catch (error) {
    console.error('Digest tick error:', error.message);
  } finally {
    digestRunning = false;
  }
}

function startNotificationDigestService() {
  if (digestIntervalRef) return;
  digestTick();
  digestIntervalRef = setInterval(digestTick, DIGEST_POLL_MS);
  digestIntervalRef.unref?.();
  console.log('Notification digest service started (1 minute polling).');
}

function stopNotificationDigestService() {
  if (!digestIntervalRef) return;
  clearInterval(digestIntervalRef);
  digestIntervalRef = null;
}

module.exports = {
  startNotificationDigestService,
  stopNotificationDigestService,
  processUserDigest,
  digestTick,
};
