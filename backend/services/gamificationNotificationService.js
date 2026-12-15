'use strict';

const { notifyRewardsEvent } = require('./rewardsNotificationService');

async function notifyGamificationEvent({ userId, type, title, message, copy, key } = {}) {
  if (!userId || !type || !key || (!copy && (!title || !message))) return null;
  return notifyRewardsEvent({
    userId,
    category: 'bonus',
    kind: `gamification_${type}`,
    title,
    message,
    copy,
    deepLink: 'GoOnPremium',
    dedupeKey: `gamification:${type}:${userId}:${key}`,
    metadata: { gamificationType: type, gamificationKey: String(key) },
  });
}

module.exports = { notifyGamificationEvent };
