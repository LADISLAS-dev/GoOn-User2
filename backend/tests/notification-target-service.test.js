const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeNotificationImageUrl,
  normalizeNotificationMetadata,
  resolveNotificationTarget,
} = require('../services/notificationTargetService');

test('notification targets resolve product, appointment, message, and grouped business destinations', () => {
  assert.deepEqual(resolveNotificationTarget({
    notification: { type: 'product_created', companyId: 'business-1' },
    data: { productId: 'product-1' },
  }), {
    businessId: 'business-1',
    targetType: 'PRODUCT',
    targetId: 'product-1',
    deepLink: 'goon://product/product-1?businessId=business-1',
  });
  assert.equal(resolveNotificationTarget({ notification: { type: 'appointment' }, data: { appointmentId: 'appointment-1' } }).targetType, 'APPOINTMENT');
  assert.equal(resolveNotificationTarget({ notification: { type: 'message' }, data: { senderId: 'user-1' } }).targetType, 'CONVERSATION');
  assert.deepEqual(resolveNotificationTarget({
    notification: { type: 'business_update', companyId: 'business-1' },
    data: { eventType: 'BUSINESS_EVENT_CREATED', publicEventId: 'event-1' },
  }), {
    businessId: 'business-1',
    targetType: 'BUSINESS_EVENT',
    targetId: 'event-1',
    deepLink: 'goon://event/event-1?businessId=business-1',
  });
  assert.deepEqual(resolveNotificationTarget({ notification: { type: 'business_created' }, data: { businessIds: ['business-1', 'business-2'] } }), {
    targetType: 'DISCOVERY',
    deepLink: 'goon://businesses',
  });
});

test('notification target mapping preserves legacy business destinations and validates images', () => {
  assert.deepEqual(resolveNotificationTarget({ notification: { type: 'business_update', companyId: 'business-1' } }), {
    businessId: 'business-1',
    targetType: 'BUSINESS',
    targetId: 'business-1',
    deepLink: 'goon://business/business-1',
  });
  assert.equal(normalizeNotificationImageUrl('https://cdn.example.test/shop.jpg'), 'https://cdn.example.test/shop.jpg');
  assert.equal(normalizeNotificationImageUrl('javascript:alert(1)'), '');
  assert.deepEqual(normalizeNotificationMetadata({
    businessName: '  Cafe  ',
    reasonCode: 'nearby',
    mediaUrl: '/uploads/campaign.jpg',
    mediaType: 'image',
    campaignId: 'campaign-1',
    customerEmail: 'private@example.test',
    message: 'not metadata',
  }), {
    businessName: 'Cafe',
    reasonCode: 'nearby',
    mediaUrl: '/uploads/campaign.jpg',
    mediaType: 'image',
    campaignId: 'campaign-1',
  });
  assert.equal(normalizeNotificationImageUrl('/uploads/../private.txt'), '');
});