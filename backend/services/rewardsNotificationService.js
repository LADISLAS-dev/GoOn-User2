'use strict';

const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { notificationEngine } = require('./notificationEngine');
const { buildRewardNotificationCopy, getUserNotificationLanguage } = require('../utils/notificationLocalization');

const CATEGORIES = ['points', 'bonus', 'rewards', 'verification', 'promotions', 'system'];
const PREFERENCE_KEYS = [
  'rewardsPush', 'rewardsInApp', 'rewardsPromotions', 'rewardsExpiryReminders', 'rewardsBonus', 'rewardsNewRewards',
];

function readPreferences(user) {
  const preferences = user?.notificationPreferences || {};
  return {
    masterEnabled: preferences.masterEnabled !== false,
    push: preferences.rewardsPush !== false,
    inApp: preferences.rewardsInApp !== false,
    promotions: preferences.rewardsPromotions !== false,
    expiryReminders: preferences.rewardsExpiryReminders !== false,
    bonus: preferences.rewardsBonus !== false,
    newRewards: preferences.rewardsNewRewards !== false,
  };
}

function isAllowed(preferences, { category, kind }) {
  if (!preferences.masterEnabled || !preferences.inApp) return false;
  if (category === 'promotions' && !preferences.promotions) return false;
  if (category === 'bonus' && !preferences.bonus) return false;
  if (kind === 'expiring' && !preferences.expiryReminders) return false;
  if (kind === 'new_rewards' && !preferences.newRewards) return false;
  return true;
}

/**
 * Creates one in-app Rewards notification through the existing GoOn engine.
 * The idempotency key stops duplicates; failures never block a payment or a reward action.
 */
async function notifyRewardsEvent({ userId, category = 'system', kind = '', title, message, copy, deepLink = 'GoOnRewards', dedupeKey, metadata = {} }) {
  try {
    if (!userId || !CATEGORIES.includes(category) || !dedupeKey || (!copy && (!title || !message))) return null;
    // Without a live database there is nothing to persist; this keeps payment paths fast.
    if (mongoose.connection.readyState !== 1) return null;
    const user = await User.findById(userId).select('_id language notificationPreferences').lean();
    if (!user) return null;
    const preferences = readPreferences(user);
    if (!isAllowed(preferences, { category, kind })) return null;
    const localized = typeof copy === 'function' ? copy(getUserNotificationLanguage(user)) : null;
    const resolvedTitle = localized?.title || title;
    const resolvedMessage = localized?.message || message;
    if (!resolvedTitle || !resolvedMessage) return null;
    const notification = {
      title: String(resolvedTitle).slice(0, 120),
      message: String(resolvedMessage).slice(0, 500),
      type: 'rewards',
      senderType: 'system',
      senderName: 'GoOn Rewards',
      deepLink,
      metadata: { ...metadata, category, kind },
      idempotencyKey: `rewards:${dedupeKey}`,
      status: 'pending',
      deliveryState: 'pending',
      priority: 'normal',
    };
    return await notificationEngine.notify({
      receiver: user,
      notification,
      data: { ...metadata, category, kind },
      skipDelivery: !preferences.push,
    });
  } catch (error) {
    console.warn('[REWARDS] notification skipped:', error?.message || error);
    return null;
  }
}

function normalizePreferenceValue(value) {
  return value === true || value === 'true' || value === 1 || value === '1';
}

async function getRewardsPreferences(userId) {
  if (!userId) return null;
  const user = await User.findById(userId).select('_id notificationPreferences').lean();
  if (!user) return null;
  return readPreferences(user);
}

async function updateRewardsPreferences(userId, patch = {}) {
  const updates = {};
  for (const key of PREFERENCE_KEYS) {
    if (Object.hasOwn(patch, key)) updates[`notificationPreferences.${key}`] = normalizePreferenceValue(patch[key]);
  }
  if (!Object.keys(updates).length) {
    const error = new Error('Aucune préférence valide à enregistrer.');
    error.status = 400;
    throw error;
  }
  const user = await User.findByIdAndUpdate(userId, { $set: updates }, { new: true, select: '_id notificationPreferences' }).lean();
  if (!user) {
    const error = new Error('Utilisateur introuvable.');
    error.status = 404;
    throw error;
  }
  return readPreferences(user);
}

const ESCAPE = /[.*+?^${}()|[\]\\]/g;

function escapeRegExp(value) {
  return String(value || '').replace(ESCAPE, '\\$&');
}

async function listRewardsNotifications({ userId, category = '', unread = false, search = '', page = 1, limit = 20 } = {}) {
  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(limit) || 20));
  const filter = { receiverId: userId, type: 'rewards' };
  if (CATEGORIES.includes(category)) filter['metadata.category'] = category;
  if (unread) filter.read = false;
  const term = String(search || '').trim();
  if (term) {
    const pattern = new RegExp(escapeRegExp(term), 'i');
    filter.$or = [{ title: pattern }, { message: pattern }];
  }
  const [rows, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip((pageNumber - 1) * pageSize).limit(pageSize).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ receiverId: userId, type: 'rewards', read: false }),
  ]);
  return {
    notifications: rows.map((row) => ({
      _id: row._id,
      title: row.title,
      message: row.message,
      category: row.metadata?.category || 'system',
      kind: row.metadata?.kind || '',
      deepLink: row.deepLink || 'GoOnRewards',
      metadata: row.metadata || {},
      read: Boolean(row.read),
      createdAt: row.createdAt,
    })),
    unreadCount,
    pagination: { page: pageNumber, limit: pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) },
  };
}

async function markRewardsNotificationRead({ userId, notificationId, read = true }) {
  const updated = await Notification.findOneAndUpdate(
    { _id: notificationId, receiverId: userId, type: 'rewards' },
    { $set: { read: Boolean(read), readAt: read ? new Date() : null } },
    { new: true },
  ).lean();
  if (!updated) {
    const error = new Error('Notification introuvable.');
    error.status = 404;
    throw error;
  }
  return { _id: updated._id, read: Boolean(updated.read) };
}

async function markAllRewardsNotificationsRead(userId) {
  const result = await Notification.updateMany(
    { receiverId: userId, type: 'rewards', read: false },
    { $set: { read: true, readAt: new Date() } },
  );
  return { updated: result.modifiedCount || 0 };
}

async function deleteRewardsNotification({ userId, notificationId }) {
  const result = await Notification.deleteOne({ _id: notificationId, receiverId: userId, type: 'rewards' });
  if (!result.deletedCount) {
    const error = new Error('Notification introuvable.');
    error.status = 404;
    throw error;
  }
  return { deleted: 1 };
}

async function deleteRewardsNotifications({ userId, ids = [] }) {
  const validIds = (Array.isArray(ids) ? ids : []).filter((id) => /^[a-f0-9]{24}$/i.test(String(id)));
  if (!validIds.length) {
    const error = new Error('Aucune notification à supprimer.');
    error.status = 400;
    throw error;
  }
  const result = await Notification.deleteMany({ _id: { $in: validIds }, receiverId: userId, type: 'rewards' });
  return { deleted: result.deletedCount || 0 };
}

/**
 * One summary per user per day, at least 45 minutes after the first gain.
 * This replaces one notification per order, so the user is not spammed.
 */
async function notifyDailyRewardsDigest(now = new Date()) {
  if (mongoose.connection.readyState !== 1) return 0;
  const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
  const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const cutoff = new Date(now.getTime() - 45 * 60000);
  const [gains, reservations] = await Promise.all([
    GoOnRewardsTransaction.aggregate([
      { $match: { type: 'earn', createdAt: { $gte: start, $lte: cutoff } } },
      { $group: { _id: '$userId', points: { $sum: '$points' }, count: { $sum: 1 } } },
      { $limit: 200 },
    ]),
    GoOnRewardRedemption.aggregate([
      { $match: { status: 'reserved', createdAt: { $gte: start, $lte: cutoff } } },
      { $group: { _id: '$userId', count: { $sum: 1 } } },
      { $limit: 200 },
    ]),
  ]);
  const reservationsByUser = new Map(reservations.map((row) => [String(row._id), row.count]));
  const day = start.toISOString().slice(0, 10);
  let sent = 0;
  for (const row of gains) {
    const rewardCount = reservationsByUser.get(String(row._id)) || 0;
    const created = await notifyRewardsEvent({
      userId: row._id, category: 'points', kind: 'daily_digest',
      copy: (language) => buildRewardNotificationCopy(language, 'daily_digest', { points: row.points, rewards: rewardCount }),
      dedupeKey: `daily-points:${row._id}:${day}`,
      metadata: { points: row.points, count: row.count, rewards: rewardCount },
    });
    if (created) sent += 1;
  }
  return sent;
}

/** Reminds users once when a reservation is about to expire. Called by the maintenance job. */
async function notifyExpiringRewardReservations(now = new Date()) {
  const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
  const windowEnd = new Date(now.getTime() + 10 * 60000);
  const rows = await GoOnRewardRedemption.find({ status: 'reserved', expiresAt: { $gt: now, $lte: windowEnd } })
    .select('_id userId offerId expiresAt').limit(100).lean();
  let sent = 0;
  for (const row of rows) {
    const created = await notifyRewardsEvent({
      userId: row.userId,
      category: 'rewards',
      kind: 'expiring',
      copy: (language) => buildRewardNotificationCopy(language, 'expiring'),
      deepLink: 'GoOnRewards',
      dedupeKey: `reward-expiring:${row._id}`,
      metadata: { redemptionId: String(row._id), offerId: String(row.offerId) },
    });
    if (created) sent += 1;
  }
  return sent;
}

module.exports = {
  CATEGORIES,
  PREFERENCE_KEYS,
  readPreferences,
  notifyRewardsEvent,
  getRewardsPreferences,
  updateRewardsPreferences,
  listRewardsNotifications,
  markRewardsNotificationRead,
  markAllRewardsNotificationsRead,
  deleteRewardsNotification,
  deleteRewardsNotifications,
  notifyExpiringRewardReservations,
  notifyDailyRewardsDigest,
};
