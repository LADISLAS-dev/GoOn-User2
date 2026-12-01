const Notification = require('../models/Notification');
const NotificationInteraction = require('../models/NotificationInteraction');
const User = require('../models/User');
const mongoose = require('mongoose');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const { notificationEngine } = require('../services/notificationEngine');
const { businessEventEngine } = require('../services/businessEventEngine');

async function getAuthenticatedMongoUser(req) {
  const firebaseUid = req.user?.uid;
  if (!firebaseUid) return null;
  return User.findOne({ firebaseUid });
}

function parseNotificationCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    const createdAt = new Date(parsed.createdAt);
    if (!mongoose.Types.ObjectId.isValid(parsed.id) || Number.isNaN(createdAt.getTime())) return null;
    return { id: new mongoose.Types.ObjectId(parsed.id), createdAt };
  } catch (_) {
    return null;
  }
}

function encodeNotificationCursor(notification) {
  return Buffer.from(JSON.stringify({
    id: String(notification._id),
    createdAt: new Date(notification.createdAt).toISOString(),
  })).toString('base64url');
}

// ===================== SEND =====================
const sendNotification = async (req, res) => {
  try {
    const {
      receiverId,
      message,
      title,
      type,
      date,
      companyId,
      appointmentId,
      status,
    } = req.body;

    if (!receiverId || !message) {
      return res.status(400).json({ error: 'Missing fields' });
    }

    const sender = await getAuthenticatedMongoUser(req);
    const receiver = await User.findById(receiverId);

    if (!sender || !receiver) {
      return res.status(404).json({ error: 'User not found' });
    }

    const updatedNotification = await notificationEngine.notify({
      receiver,
      notification: {
        companyId: companyId || null,
        appointmentId: appointmentId || null,
        senderId: sender._id,
        message: message.trim(),
        title: title || sender.name,
        type: type || 'appointment',
        date: date || null,
        read: false,
        status: status || 'pending',
      },
      data: {
        appointmentId: appointmentId ? String(appointmentId) : null,
        companyId: companyId ? String(companyId) : null,
        status: status || 'pending',
        senderId: String(sender._id),
        receiverId,
      },
      pushOptions: { tokens: extractAllPushTokens(receiver) },
      legacyDeliveryStatus: true,
    });

    return res.status(201).json(updatedNotification);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};

// ===================== GET =====================
const getNotifications = async (req, res) => {
  try {
    const { userId } = req.params;
    const currentUser = await getAuthenticatedMongoUser(req);

    if (!currentUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (String(currentUser._id) !== String(userId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const limit = req.query.limit === undefined ? 30 : Number(req.query.limit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
      return res.status(400).json({ error: 'La limite doit être comprise entre 1 et 50.' });
    }
    const cursor = req.query.cursor ? parseNotificationCursor(req.query.cursor) : null;
    if (req.query.cursor && !cursor) return res.status(400).json({ error: 'Curseur de pagination invalide.' });

    const baseFilter = { receiverId: userId };
    const filter = { ...baseFilter };
    if (cursor) {
      filter.$or = [
        { createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
      ];
    }
    const [rows, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .populate('senderId', 'name')
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean(),
      Notification.countDocuments(baseFilter),
      Notification.countDocuments({ ...baseFilter, read: { $ne: true } }),
    ]);
    const hasMore = rows.length > limit;
    const notifications = rows.slice(0, limit).map((row) => {
      const eventType = String(row?.metadata?.eventType || row?.eventType || '').toUpperCase();
      const hasPromotionId = Boolean(row?.metadata?.promotionId);
      const title = String(row?.title || '').trim();
      const looksLikePromotion = /^(offer at |offre chez |promotion at |promotion chez )/i.test(title);
      if (eventType === 'PROMOTION_CREATED' || hasPromotionId || looksLikePromotion) {
        return {
          ...row,
          targetType: 'PROMOTION',
          targetId: String(row?.metadata?.promotionId || row?.targetId || '').trim(),
          compactPromotion: true,
        };
      }
      return row;
    });
    const nextCursor = hasMore && notifications.length ? encodeNotificationCursor(notifications[notifications.length - 1]) : null;

    return res.json({
      notifications,
      unreadCount,
      total,
      hasMore,
      nextCursor,
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};

// ===================== READ =====================
const markAsRead = async (req, res) => {
  const currentUser = await getAuthenticatedMongoUser(req);
  if (!currentUser) {
    return res.status(404).json({ error: 'User not found' });
  }

  const notif = await Notification.findOneAndUpdate(
    { _id: req.params.id, receiverId: currentUser._id },
    { $set: { read: true, readAt: new Date() } },
    { new: true }
  );

  if (!notif) {
    return res.status(404).json({ error: 'Notification not found' });
  }

  return res.json(notif);
};

const markAllAsRead = async (req, res) => {
  try {
    const currentUser = await getAuthenticatedMongoUser(req);
    if (!currentUser) return res.status(404).json({ error: 'User not found' });
    const result = await Notification.updateMany(
      { receiverId: currentUser._id, read: { $ne: true } },
      { $set: { read: true, readAt: new Date() } },
    );
    return res.json({ success: true, modifiedCount: result.modifiedCount || 0 });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};

const recordNotificationInteraction = async (req, res) => {
  try {
    const currentUser = await getAuthenticatedMongoUser(req);
    if (!currentUser) return res.status(404).json({ error: 'User not found' });
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: 'Invalid notification id.' });
    const eventType = String(req.body?.eventType || '').trim().toLowerCase();
    const allowedEvents = new Set(['opened', 'destination_requested', 'detail_viewed', 'detail_closed']);
    if (!allowedEvents.has(eventType)) return res.status(400).json({ error: 'Invalid notification interaction.' });
    const source = ['push', 'center', 'deep_link'].includes(req.body?.source) ? req.body.source : 'center';
    const durationMs = eventType === 'detail_closed'
      ? Math.max(0, Math.min(900000, Math.round(Number(req.body?.durationMs) || 0)))
      : 0;
    const notification = await Notification.findOne({ _id: req.params.id, receiverId: currentUser._id })
      .select('businessId companyId targetType targetId readAt openedAt')
      .lean();
    if (!notification) return res.status(404).json({ error: 'Notification not found' });

    const interactionKey = `${req.params.id}:${currentUser._id}:${eventType}`;
    await NotificationInteraction.findOneAndUpdate(
      { interactionKey },
      {
        $setOnInsert: {
          interactionKey,
          notificationId: req.params.id,
          userId: currentUser._id,
          businessId: notification.businessId || notification.companyId || null,
          targetType: notification.targetType || '',
          targetId: notification.targetId || '',
          eventType,
          source,
          occurredAt: new Date(),
        },
        ...(eventType === 'detail_closed' ? { $max: { durationMs } } : {}),
      },
      { upsert: true, new: true },
    );

    if (eventType === 'opened') {
      const now = new Date();
      await Notification.updateOne(
        { _id: req.params.id, receiverId: currentUser._id },
        { $set: { read: true, readAt: notification.readAt || now, openedAt: notification.openedAt || now } },
      );
    }
    return res.json({ success: true, eventType });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};

const deleteNotification = async (req, res) => {
  try {
    const currentUser = await getAuthenticatedMongoUser(req);
    if (!currentUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const notif = await Notification.findOneAndDelete({
      _id: req.params.id,
      receiverId: currentUser._id,
    });

    if (!notif) {
      return res.status(404).json({ error: 'Notification not found' });
    }

    try {
      await NotificationInteraction.findOneAndUpdate(
        { interactionKey: `dismiss:${notif._id}:${currentUser._id}` },
        { $setOnInsert: {
          interactionKey: `dismiss:${notif._id}:${currentUser._id}`,
          notificationId: notif._id,
          userId: currentUser._id,
          businessId: notif.businessId || notif.companyId || null,
          targetType: notif.targetType || '',
          targetId: notif.targetId || '',
          eventType: 'dismissed',
          source: 'center',
          occurredAt: new Date(),
        } },
        { upsert: true, new: true },
      );
    } catch (interactionError) {
      console.error('Notification dismissal interaction persistence failed:', interactionError?.message || interactionError);
    }

    if (notif.companyId) {
      try {
        await businessEventEngine.publish({
          eventId: `notification:${notif._id}:dismissed:${currentUser._id}`,
          eventType: 'BUSINESS_NOTIFICATION_DISMISSED',
          businessId: notif.companyId,
          userId: currentUser._id,
          priority: 'low',
          source: 'notifications.dismiss',
          metadata: { notificationId: String(notif._id), notificationType: String(notif.type || '').slice(0, 64) },
        });
      } catch (eventError) {
        console.error('BUSINESS_NOTIFICATION_DISMISSED event persistence failed:', eventError?.message || eventError);
      }
    }

    return res.json({ success: true, deletedId: String(notif._id) });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};


const getNotificationById = async (req, res) => {
  try {
    const currentUser = await getAuthenticatedMongoUser(req);
    if (!currentUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const notification =
      await Notification.findById(req.params.id)
        .populate('senderId', 'name')
        .populate('receiverId', 'name');

    if (!notification) {
      return res.status(404).json({
        error: 'Appointment not found',
      });
    }

    const isParticipant =
      String(notification.senderId?._id || notification.senderId) === String(currentUser._id) ||
      String(notification.receiverId?._id || notification.receiverId) === String(currentUser._id);

    if (!isParticipant) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    res.json(notification);

  } catch (e) {
    res.status(500).json({
      error: e.message,
    });
  }
};


module.exports = {
  sendNotification,
  getNotifications,
  markAsRead,
  markAllAsRead,
  recordNotificationInteraction,
  getNotificationById,
  deleteNotification,
};