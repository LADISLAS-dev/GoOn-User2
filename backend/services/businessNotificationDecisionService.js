const { resolveNotificationPreferences, isTypeAllowedByPreferences } = require('../utils/expoPush');

const BUSINESS_NOTIFICATION_RULES = Object.freeze({
  BUSINESS_CREATED: Object.freeze({ notificationType: 'business_created', priority: 'high', audience: 'community' }),
  BUSINESS_LOCATION_CHANGED: Object.freeze({ notificationType: 'business_location_changed', priority: 'normal', audience: 'followers_and_interested' }),
  BUSINESS_HOURS_CHANGED: Object.freeze({ notificationType: 'business_hours_changed', priority: 'normal', audience: 'followers_and_interested' }),
  BUSINESS_EVENT_CREATED: Object.freeze({ notificationType: 'business_event_created', priority: 'normal', audience: 'followers_and_interested' }),
  BUSINESS_EVENT_CANCELLED: Object.freeze({ notificationType: 'business_event_created', priority: 'high', audience: 'followers_and_interested' }),
  BUSINESS_MEDIA_UPDATED: Object.freeze({ notificationType: 'business_media_updated', priority: 'normal', audience: 'followers_and_interested' }),
  DELIVERY_ENABLED: Object.freeze({ notificationType: 'delivery_enabled', priority: 'normal', audience: 'followers_and_interested' }),
  PRODUCT_CREATED: Object.freeze({ notificationType: 'product_created', priority: 'high', audience: 'followers_and_interested' }),
  PRODUCT_RESTOCKED: Object.freeze({ notificationType: 'product_restocked', priority: 'normal', audience: 'followers_and_interested' }),
  SERVICE_CREATED: Object.freeze({ notificationType: 'service_created', priority: 'normal', audience: 'followers_and_interested' }),
  PROMOTION_CREATED: Object.freeze({ notificationType: 'promotion_created', priority: 'high', audience: 'followers_and_interested' }),
  REVIEW_RESPONDED: Object.freeze({ notificationType: 'review_responded', priority: 'normal', audience: 'review_author' }),
  BUSINESS_NEARBY: Object.freeze({ notificationType: 'business_nearby', priority: 'normal', audience: 'nearby_interested' }),
});

function decideBusinessNotification({ eventType, user } = {}) {
  const rule = BUSINESS_NOTIFICATION_RULES[String(eventType || '').trim().toUpperCase()];
  if (!rule) return { allowed: false, reason: 'no_rule' };

  const preferences = resolveNotificationPreferences(user || {});
  let allowed = isTypeAllowedByPreferences(preferences, rule.notificationType);
  if (rule.notificationType === 'business_nearby') {
    allowed = allowed && Boolean(preferences.nearbyBusinessNotifications);
  }
  return { ...rule, allowed, reason: allowed ? null : 'preference_disabled' };
}

module.exports = { BUSINESS_NOTIFICATION_RULES, decideBusinessNotification };