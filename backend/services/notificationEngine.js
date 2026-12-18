const Notification = require('../models/Notification');
const { sendExpoPushNotificationToUser } = require('../utils/expoPush');
const { normalizeNotificationImageUrl, normalizeNotificationMetadata, resolveNotificationTarget } = require('./notificationTargetService');

function createNotificationEngine({ notifications = Notification, sendPush = sendExpoPushNotificationToUser } = {}) {
  return {
    async notify({ receiver, notification, data = {}, pushOptions = {}, push = {}, legacyDeliveryStatus = false, skipDelivery = false, skipPushReason = '' }) {
      if (!receiver?._id) throw new Error('Notification receiver is required');

      const target = resolveNotificationTarget({ notification, data });
      const imageUrl = normalizeNotificationImageUrl(notification.imageUrl || data.imageUrl);
      const metadata = normalizeNotificationMetadata({ ...(notification.metadata || {}), ...data });
      let created;
      try {
        created = await notifications.create({
          ...notification,
          ...target,
          imageUrl,
          metadata,
          receiverId: receiver._id,
        });
      } catch (error) {
        if (error?.code !== 11000 || !notification.idempotencyKey) throw error;
        const existing = await notifications.findOne({ receiverId: receiver._id, idempotencyKey: notification.idempotencyKey });
        if (!existing) throw error;
        return existing;
      }

      if (skipDelivery) return created;

      let result;
      if (skipPushReason) {
        result = { skipped: true, error: skipPushReason };
      } else {
        try {
          result = await sendPush(receiver, {
            title: push.title ?? created.title,
            body: push.body ?? created.message,
            data: {
              ...data,
              ...target,
              ...(imageUrl ? { imageUrl } : {}),
              type: created.type,
              priority: created.priority || 'normal',
              notificationId: String(created._id),
            },
          }, {
            ...pushOptions,
            categoryIdentifier: pushOptions.categoryIdentifier || push.categoryIdentifier || data.categoryIdentifier || '',
            manageDigestState: false,
          });
        } catch (error) {
          result = { error: error.message || 'Failed to send push notification', uncertain: true };
        }
      }

      const deliveryState = result?.queuedForDigest
        ? 'digest_queued'
        : result?.successCount > 0 ? 'sent' : 'failed';
      const update = {
        deliveryState,
        deliveryUncertain: Boolean(result?.uncertain || (Array.isArray(result?.results) && result.results.some(
          (entry) => entry.status === 'rejected' || entry.value?.uncertain,
        ))),
        errorMessage: deliveryState === 'failed'
          ? (result?.error || 'Failed to send push notification')
          : deliveryState === 'digest_queued' && legacyDeliveryStatus ? 'Queued for digest summary delivery' : null,
      };
      if (deliveryState === 'digest_queued') update.digestQueuedAt = new Date();
      if (legacyDeliveryStatus) update.status = deliveryState === 'digest_queued' ? 'pending' : deliveryState;

      const updated = await notifications.findByIdAndUpdate(created._id, { $set: update }, { new: true });
      return updated || created;
    },
  };
}

module.exports = { createNotificationEngine, notificationEngine: createNotificationEngine() };