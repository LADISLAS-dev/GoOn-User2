'use strict';

const BusinessFollower = require('../models/BusinessFollower');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const { notifyRewardsEvent } = require('./rewardsNotificationService');
const { buildRewardNotificationCopy } = require('../utils/notificationLocalization');

const MAX_RECIPIENTS = 300;

/**
 * Sends a new-reward alert only to users with a real link to the business:
 * followers, and users who already paid there. No link means no notification.
 */
async function notifyNewRewardPublished({ offer, companyName = '' } = {}) {
  if (!offer?._id || !offer.companyId || offer.status !== 'active') return 0;
  const companyId = offer.companyId._id || offer.companyId;
  const [followers, orderUsers, appointmentUsers] = await Promise.all([
    BusinessFollower.find({ companyId, notificationsEnabled: true }).select('userId').limit(MAX_RECIPIENTS).lean(),
    SalesOrder.distinct('createdBy', { companyId, paymentStatus: 'paid' }),
    Appointment.distinct('senderId', { companyId, paymentStatus: 'paid' }),
  ]);
  const recipients = new Set([
    ...followers.map((row) => String(row.userId)),
    ...orderUsers.filter(Boolean).map(String),
    ...appointmentUsers.filter(Boolean).map(String),
  ]);
  let sent = 0;
  for (const userId of [...recipients].slice(0, MAX_RECIPIENTS)) {
    const created = await notifyRewardsEvent({
      userId,
      category: 'promotions',
      kind: 'new_rewards',
      copy: (language) => buildRewardNotificationCopy(language, 'new', { companyName, offerTitle: offer.title }),
      deepLink: 'GoOnRewardDetail',
      dedupeKey: `new-reward:${offer._id}:${userId}`,
      metadata: { offerId: String(offer._id), businessName: companyName || '' },
    });
    if (created) sent += 1;
  }
  return sent;
}

module.exports = { notifyNewRewardPublished };
