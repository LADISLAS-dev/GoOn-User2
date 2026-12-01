const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const NotificationInteraction = require('../models/NotificationInteraction');

function createNotificationAnalyticsService({ notifications = Notification, interactions = NotificationInteraction } = {}) {
  return {
    async getCompanyAnalytics(companyId, { days = 30, now = new Date() } = {}) {
      if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw new Error('Invalid company id');
      const windowDays = Math.max(1, Math.min(365, Math.round(Number(days) || 30)));
      const end = new Date(now);
      const start = new Date(end.getTime() - (windowDays * 24 * 60 * 60 * 1000));
      const objectCompanyId = new mongoose.Types.ObjectId(String(companyId));
      const [deliveryRows, interactionRows] = await Promise.all([
        notifications.aggregate([
          { $match: {
            $or: [{ businessId: objectCompanyId }, { companyId: objectCompanyId }],
            createdAt: { $gte: start, $lte: end },
          } },
          { $group: { _id: { type: '$type', deliveryState: '$deliveryState' }, count: { $sum: 1 } } },
        ]),
        interactions.aggregate([
          { $match: { businessId: objectCompanyId, occurredAt: { $gte: start, $lte: end } } },
          { $group: { _id: { eventType: '$eventType', actionType: '$actionType' }, count: { $sum: 1 } } },
        ]),
      ]);

      const totals = {
        created: 0,
        sent: 0,
        failed: 0,
        opened: 0,
        destinationRequested: 0,
        detailViewed: 0,
        detailClosed: 0,
        dismissed: 0,
        actionCompleted: 0,
      };
      const byType = new Map();
      const actions = new Map();
      for (const row of deliveryRows) {
        const count = Number(row.count) || 0;
        const type = String(row._id?.type || 'unknown');
        const deliveryState = String(row._id?.deliveryState || 'pending');
        totals.created += count;
        if (['sent', 'digest_sent'].includes(deliveryState)) totals.sent += count;
        if (deliveryState === 'failed') totals.failed += count;
        const typeRow = byType.get(type) || { type, created: 0, sent: 0, failed: 0 };
        typeRow.created += count;
        if (['sent', 'digest_sent'].includes(deliveryState)) typeRow.sent += count;
        if (deliveryState === 'failed') typeRow.failed += count;
        byType.set(type, typeRow);
      }

      for (const row of interactionRows) {
        const count = Number(row.count) || 0;
        const eventType = typeof row._id === 'string' ? row._id : String(row._id?.eventType || '');
        const actionType = typeof row._id === 'string' ? String(row.actionType || '') : String(row._id?.actionType || '');
        if (eventType === 'opened') totals.opened += count;
        if (eventType === 'destination_requested') totals.destinationRequested += count;
        if (eventType === 'detail_viewed') totals.detailViewed += count;
        if (eventType === 'detail_closed') totals.detailClosed += count;
        if (eventType === 'dismissed') totals.dismissed += count;
        if (eventType === 'action_completed') {
          totals.actionCompleted += count;
          if (actionType) actions.set(actionType, (actions.get(actionType) || 0) + count);
        }
      }

      return {
        version: 1,
        period: { days: windowDays, start, end },
        totals,
        actions: Object.fromEntries([...actions.entries()].sort(([left], [right]) => left.localeCompare(right))),
        byType: [...byType.values()].sort((left, right) => right.created - left.created || left.type.localeCompare(right.type)),
      };
    },
  };
}

module.exports = { createNotificationAnalyticsService };