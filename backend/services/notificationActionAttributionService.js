const NotificationInteraction = require('../models/NotificationInteraction');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const { registerConsumer } = require('./businessEventEngine');

const ATTRIBUTION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const ACTION_BY_EVENT = Object.freeze({
  USER_FOLLOWED_BUSINESS: 'follow',
  PRODUCT_FAVORITED: 'favorite',
  APPOINTMENT_CREATED: 'booking',
  ORDER_CREATED: 'order',
  ORDER_COMPLETED: 'order_completed',
  MESSAGE_RECEIVED: 'message',
});

function createNotificationActionAttributionService({
  interactions = NotificationInteraction,
  companies = Company,
  employees = Employee,
  now = () => new Date(),
} = {}) {
  return {
    async consume(event) {
      const actionType = ACTION_BY_EVENT[String(event?.eventType || '').toUpperCase()];
      const businessId = String(event?.businessId || '').trim();
      const userId = String(event?.userId || event?.metadata?.subjectUserId || '').trim();
      const sourceEventId = String(event?.eventId || '').trim();
      const occurredAt = new Date(event?.occurredAt || event?.createdAt || now());
      if (!actionType || !businessId || !userId || !sourceEventId || Number.isNaN(occurredAt.getTime())) {
        return { skipped: 'missing_action_context' };
      }

      const company = await companies.findById(businessId).select('ownerId').lean();
      if (!company) return { skipped: 'business_missing' };
      if (String(company.ownerId) === userId) return { skipped: 'business_actor' };
      const employee = await employees.exists({ companyId: businessId, userId, status: 'active' });
      if (employee) return { skipped: 'business_actor' };

      const openedSince = new Date(occurredAt.getTime() - ATTRIBUTION_WINDOW_MS);
      const latestOpen = await interactions.findOne({
        userId,
        businessId,
        eventType: { $in: ['opened', 'destination_requested', 'detail_viewed'] },
        occurredAt: { $gte: openedSince, $lte: occurredAt },
      }).sort({ occurredAt: -1 }).select('notificationId').lean();
      if (!latestOpen) return { skipped: 'no_recent_notification_open' };

      const interactionKey = `action:${sourceEventId}`;
      try {
        await interactions.create({
          interactionKey,
          notificationId: latestOpen.notificationId,
          userId,
          businessId,
          eventType: 'action_completed',
          actionType,
          source: 'system',
          occurredAt,
        });
        return { attributed: true, actionType };
      } catch (error) {
        if (error?.code === 11000) return { duplicate: true };
        throw error;
      }
    },
  };
}

const defaultService = createNotificationActionAttributionService();
let registered = false;

function registerNotificationActionAttributionConsumer() {
  if (registered) return;
  registerConsumer({
    key: 'notification-action-attribution',
    eventTypes: Object.keys(ACTION_BY_EVENT),
    startFrom: 'latest',
    handle: (event) => defaultService.consume(event),
  });
  registered = true;
}

module.exports = {
  ACTION_BY_EVENT,
  ATTRIBUTION_WINDOW_MS,
  createNotificationActionAttributionService,
  registerNotificationActionAttributionConsumer,
};