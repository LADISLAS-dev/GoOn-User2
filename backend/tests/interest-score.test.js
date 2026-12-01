const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildInterestSignal,
  calculateInterestScore,
  createInterestScoreService,
} = require('../services/interestScoreService');

test('interest signals map known user interactions to the configured weights', () => {
  const base = { eventId: 'event-1', businessId: 'business-1', userId: 'user-1', occurredAt: new Date('2026-01-02T00:00:00Z') };
  assert.equal(buildInterestSignal({ ...base, eventType: 'USER_FOLLOWED_BUSINESS' }).delta, 10);
  assert.equal(buildInterestSignal({ ...base, eventType: 'USER_MUTED_BUSINESS' }).delta, -20);
  assert.equal(buildInterestSignal({ ...base, eventType: 'PRODUCT_FAVORITED' }).delta, 8);
  assert.equal(buildInterestSignal({ ...base, eventType: 'PRODUCT_VIEWED' }).delta, 2);
  assert.equal(buildInterestSignal({ ...base, eventType: 'BUSINESS_EVENT_VIEWED' }).delta, 3);
  assert.equal(buildInterestSignal({ ...base, eventType: 'BUSINESS_EVENT_ATTENDED' }).delta, 10);
  assert.equal(buildInterestSignal({ ...base, eventType: 'BUSINESS_EVENT_ATTENDANCE_CANCELLED' }).delta, -10);
  assert.equal(buildInterestSignal({ ...base, eventType: 'ORDER_CREATED' }).delta, 20);
  assert.equal(buildInterestSignal({ ...base, eventType: 'APPOINTMENT_CREATED' }).delta, 15);
  assert.equal(buildInterestSignal({ ...base, eventType: 'ORDER_CANCELLED', metadata: { subjectUserId: 'customer-1' } }).userId, 'customer-1');
  assert.equal(buildInterestSignal({ ...base, eventType: 'BUSINESS_CREATED' }), null);
});

test('interest score caps repeated daily actions and linearly decays over 90 days', () => {
  const now = new Date('2026-01-02T00:00:00.000Z');
  const repeatedMessages = Array.from({ length: 10 }, (_, index) => ({
    signalType: 'message', delta: 5, occurredAt: now, sourceEventId: `message-${index}`,
  }));
  assert.equal(calculateInterestScore(repeatedMessages, now), 20);
  assert.equal(calculateInterestScore([{ signalType: 'follow', delta: 10, occurredAt: new Date('2025-10-04T00:00:00Z') }], now), 0);
  assert.equal(calculateInterestScore([{ signalType: 'follow', delta: 10, occurredAt: new Date('2025-11-18T00:00:00Z') }], now), 5);
});

test('interest service skips owners and active employees and deduplicates event signals', async () => {
  let recorded = 0;
  const service = createInterestScoreService({
    companies: { findById: () => ({ select: () => ({ lean: async () => ({ ownerId: 'owner-1' }) }) }) },
    employees: { exists: async ({ userId }) => userId === 'employee-1' },
    users: { findById: () => ({ select: () => ({ lean: async () => ({ _id: 'customer-1' }) }) }) },
    signals: { async create() { recorded += 1; if (recorded > 1) throw Object.assign(new Error('duplicate'), { code: 11000 }); } },
  });
  const event = { eventId: 'follow-1', eventType: 'USER_FOLLOWED_BUSINESS', businessId: 'business-1', userId: 'customer-1' };
  assert.deepEqual(await service.consume({ ...event, userId: 'owner-1' }), { skipped: 'business_actor' });
  assert.deepEqual(await service.consume({ ...event, userId: 'employee-1' }), { skipped: 'business_actor' });
  assert.deepEqual(await service.consume(event), { recorded: true });
  assert.deepEqual(await service.consume(event), { duplicate: true });
});