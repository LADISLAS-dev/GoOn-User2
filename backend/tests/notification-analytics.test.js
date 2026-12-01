const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { createNotificationAnalyticsService } = require('../services/notificationAnalyticsService');
const Notification = require('../models/Notification');
const NotificationInteraction = require('../models/NotificationInteraction');
const rbacService = require('../services/rbacService');
const { createNotificationActionAttributionService } = require('../services/notificationActionAttributionService');

test('notification analytics aggregates delivery and interaction counts by company', async () => {
  const companyId = new mongoose.Types.ObjectId();
  const pipelines = [];
  const service = createNotificationAnalyticsService({
    notifications: { aggregate: async (pipeline) => { pipelines.push(pipeline); return [
      { _id: { type: 'product_created', deliveryState: 'sent' }, count: 8 },
      { _id: { type: 'product_created', deliveryState: 'failed' }, count: 2 },
      { _id: { type: 'business_created', deliveryState: 'digest_sent' }, count: 4 },
    ]; } },
    interactions: { aggregate: async (pipeline) => { pipelines.push(pipeline); return [
      { _id: { eventType: 'opened', actionType: '' }, count: 5 },
      { _id: { eventType: 'destination_requested', actionType: '' }, count: 3 },
      { _id: { eventType: 'action_completed', actionType: 'follow' }, count: 2 },
    ]; } },
  });

  const result = await service.getCompanyAnalytics(companyId, { days: 7, now: new Date('2026-01-08T00:00:00Z') });
  assert.equal(result.period.days, 7);
  assert.equal(result.totals.created, 14);
  assert.equal(result.totals.sent, 12);
  assert.equal(result.totals.failed, 2);
  assert.equal(result.totals.opened, 5);
  assert.equal(result.totals.destinationRequested, 3);
  assert.equal(result.totals.actionCompleted, 2);
  assert.deepEqual(result.actions, { follow: 2 });
  assert.equal(result.byType[0].type, 'product_created');
  assert.equal(String(pipelines[0][0].$match.$or[0].businessId), String(companyId));
  assert.equal(String(pipelines[1][0].$match.businessId), String(companyId));
});

test('notification analytics controller requires analytics:read', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  let permission;
  context.mock.method(rbacService, 'resolveCompanyAccess', async (args) => {
    permission = args.permission;
    return { company: { _id: companyId } };
  });
  context.mock.method(Notification, 'aggregate', async () => []);
  context.mock.method(NotificationInteraction, 'aggregate', async () => []);
  const controllerPath = require.resolve('../controllers/notificationAnalyticsController');
  delete require.cache[controllerPath];
  const { getCompanyNotificationAnalytics } = require(controllerPath);
  const res = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };

  await getCompanyNotificationAnalytics({ user: { uid: 'business-owner' }, params: { companyId: String(companyId) }, query: { days: '7' } }, res);

  assert.equal(permission, 'analytics:read');
  assert.equal(res.body.data.version, 1);
  assert.equal(res.body.data.period.days, 7);
});

test('business actions are attributed only to a recent notification opened by the same user', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const notificationId = new mongoose.Types.ObjectId();
  let openFilter;
  let createdInteraction;
  const interactions = {
    findOne(filter) {
      openFilter = filter;
      return {
        sort() { return this; },
        select() { return this; },
        lean: async () => ({ notificationId }),
      };
    },
    async create(value) { createdInteraction = value; return value; },
  };
  const service = createNotificationActionAttributionService({
    interactions,
    companies: { findById: () => ({ select: () => ({ lean: async () => ({ _id: companyId, ownerId: new mongoose.Types.ObjectId() }) }) }) },
    employees: { exists: async () => null },
    now: () => new Date('2026-01-08T00:00:00Z'),
  });

  const result = await service.consume({
    eventId: 'follow-event-1',
    eventType: 'USER_FOLLOWED_BUSINESS',
    businessId: String(companyId),
    userId: String(userId),
    occurredAt: new Date('2026-01-08T00:00:00Z'),
  });

  assert.deepEqual(result, { attributed: true, actionType: 'follow' });
  assert.equal(String(openFilter.userId), String(userId));
  assert.equal(String(openFilter.businessId), String(companyId));
  assert.equal(createdInteraction.eventType, 'action_completed');
  assert.equal(createdInteraction.actionType, 'follow');
  assert.equal(String(createdInteraction.notificationId), String(notificationId));
  assert.equal(createdInteraction.interactionKey, 'action:follow-event-1');
});

test('business actions without a recent matching notification are not attributed', async () => {
  const companyId = new mongoose.Types.ObjectId();
  const service = createNotificationActionAttributionService({
    interactions: {
      findOne: () => ({ sort() { return this; }, select() { return this; }, lean: async () => null }),
    },
    companies: { findById: () => ({ select: () => ({ lean: async () => ({ _id: companyId, ownerId: new mongoose.Types.ObjectId() }) }) }) },
    employees: { exists: async () => null },
  });
  const result = await service.consume({
    eventId: 'follow-event-2',
    eventType: 'USER_FOLLOWED_BUSINESS',
    businessId: String(companyId),
    userId: 'user-1',
    occurredAt: new Date('2026-01-08T00:00:00Z'),
  });
  assert.deepEqual(result, { skipped: 'no_recent_notification_open' });
});