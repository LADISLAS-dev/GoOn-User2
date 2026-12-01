const UserCategoryInterestSignal = require('../models/UserCategoryInterestSignal');
const { registerConsumer } = require('./businessEventEngine');

function buildCategoryInterestSignal(event) {
  const categoryId = String(event?.metadata?.categoryId || '').trim();
  const userId = String(event?.userId || '').trim();
  const sourceEventId = String(event?.eventId || '').trim();
  if (!categoryId || !userId || !sourceEventId || categoryId.length > 36) return null;
  return {
    userId,
    categoryId,
    sourceEventId,
    delta: 5,
    occurredAt: new Date(event?.occurredAt || event?.createdAt || Date.now()),
  };
}

function createCategoryInterestService({ signals = UserCategoryInterestSignal } = {}) {
  return {
    async consume(event) {
      const signal = buildCategoryInterestSignal(event);
      if (!signal || Number.isNaN(signal.occurredAt.getTime())) return { skipped: 'invalid_category_signal' };
      try {
        await signals.create(signal);
        return { recorded: true };
      } catch (error) {
        if (error?.code === 11000) return { duplicate: true };
        throw error;
      }
    },
  };
}

const defaultService = createCategoryInterestService();
let consumerRegistered = false;

function registerCategoryInterestConsumer() {
  if (consumerRegistered) return;
  registerConsumer({
    key: 'user-category-interest',
    eventTypes: ['CATEGORY_SEARCHED'],
    startFrom: 'latest',
    handle: (event) => defaultService.consume(event),
  });
  consumerRegistered = true;
}

module.exports = {
  buildCategoryInterestSignal,
  createCategoryInterestService,
  registerCategoryInterestConsumer,
};