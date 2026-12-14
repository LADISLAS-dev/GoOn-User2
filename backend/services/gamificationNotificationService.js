'use strict';

const { notifyRewardsEvent } = require('./rewardsNotificationService');

async function notifyGamificationEvent({ userId, type, title, message, key } = {}) {
  if (!userId || !type || !title || !message || !key) return null;
  return notifyRewardsEvent({
    userId,
    category: 'bonus',
    kind: `gamification_${type}`,
    title,
    message,
    deepLink: 'GoOnPremium',
    dedupeKey: `gamification:${type}:${userId}:${key}`,
    metadata: { gamificationType: type, gamificationKey: String(key) },
  });
}

module.exports = { notifyGamificationEvent };
