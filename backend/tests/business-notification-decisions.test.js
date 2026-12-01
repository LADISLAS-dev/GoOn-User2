const test = require('node:test');
const assert = require('node:assert/strict');
const { BUSINESS_NOTIFICATION_RULES, decideBusinessNotification } = require('../services/businessNotificationDecisionService');

test('notification rules centralize event type, priority, audience, and category preferences', () => {
  const allowed = decideBusinessNotification({
    eventType: 'PRODUCT_CREATED',
    user: { notificationPreferences: { masterEnabled: true, allowGeneral: true, allowNewProducts: true } },
  });
  const blocked = decideBusinessNotification({
    eventType: 'PROMOTION_CREATED',
    user: { notificationPreferences: { masterEnabled: true, allowGeneral: true, allowPromotions: false } },
  });
  const nearbyBlocked = decideBusinessNotification({
    eventType: 'BUSINESS_NEARBY',
    user: { notificationPreferences: { masterEnabled: true, allowGeneral: true, nearbyBusinessNotifications: false } },
  });

  assert.equal(allowed.allowed, true);
  assert.equal(allowed.priority, 'high');
  assert.equal(allowed.audience, 'followers_and_interested');
  assert.equal(blocked.allowed, false);
  assert.equal(nearbyBlocked.allowed, false);
  assert.equal(BUSINESS_NOTIFICATION_RULES.BUSINESS_CREATED.audience, 'community');
  assert.equal(decideBusinessNotification({ eventType: 'UNREGISTERED_EVENT', user: {} }).reason, 'no_rule');
});