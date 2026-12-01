const UserBusinessInterestSignal = require('../models/UserBusinessInterestSignal');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const { registerConsumer } = require('./businessEventEngine');

const SCORE_WINDOW_DAYS = 90;
const DAILY_CAPS = {
  follow: 10,
  unfollow: 10,
  business_mute: 10,
  business_unmute: 10,
  business_hide: 20,
  business_unhide: 20,
  notification_ignored: 25,
  product_view: 15,
  service_view: 15,
  business_event_view: 15,
  business_event_attendance: 20,
  business_event_attendance_cancel: 20,
  product_favorite: 32,
  product_unfavorite: 32,
  order: 60,
  order_cancel: 60,
  appointment: 45,
  appointment_cancel: 45,
  message: 20,
  review: 10,
  visit: 15,
  category_search: 25,
};

function buildInterestSignal(event) {
  const shared = {
    sourceEventId: String(event?.eventId || ''),
    businessId: String(event?.businessId || ''),
    occurredAt: new Date(event?.occurredAt || event?.createdAt || Date.now()),
  };
  const userId = String(event?.userId || '');
  const subjectUserId = String(event?.metadata?.subjectUserId || userId);
  const map = {
    USER_FOLLOWED_BUSINESS: ['follow', 10, userId],
    USER_UNFOLLOWED_BUSINESS: ['unfollow', -10, userId],
    USER_MUTED_BUSINESS: ['business_mute', -20, userId],
    USER_UNMUTED_BUSINESS: ['business_unmute', 5, userId],
    USER_HID_BUSINESS: ['business_hide', -20, userId],
    USER_UNHID_BUSINESS: ['business_unhide', 20, userId],
    BUSINESS_NOTIFICATION_DISMISSED: ['notification_ignored', -5, userId],
    PRODUCT_VIEWED: ['product_view', 2, userId],
    SERVICE_VIEWED: ['service_view', 2, userId],
    BUSINESS_EVENT_VIEWED: ['business_event_view', 3, userId],
    BUSINESS_EVENT_ATTENDED: ['business_event_attendance', 10, userId],
    BUSINESS_EVENT_ATTENDANCE_CANCELLED: ['business_event_attendance_cancel', -10, subjectUserId],
    PRODUCT_FAVORITED: ['product_favorite', 8, userId],
    PRODUCT_UNFAVORITED: ['product_unfavorite', -8, userId],
    ORDER_CREATED: ['order', 20, userId],
    ORDER_CANCELLED: ['order_cancel', -20, subjectUserId],
    APPOINTMENT_CREATED: ['appointment', 15, userId],
    APPOINTMENT_CANCELLED: ['appointment_cancel', -15, subjectUserId],
    MESSAGE_RECEIVED: ['message', 5, userId],
    REVIEW_CREATED: ['review', 5, userId],
    USER_VISITED_BUSINESS: ['visit', 5, userId],
  };
  const signal = map[event?.eventType];
  if (!signal || !shared.sourceEventId || !shared.businessId || !signal[2]) return null;
  return { ...shared, signalType: signal[0], delta: signal[1], userId: signal[2] };
}

function calculateInterestScore(signals, now = new Date(), windowDays = SCORE_WINDOW_DAYS) {
  const nowMs = new Date(now).getTime();
  const windowMs = windowDays * 24 * 60 * 60 * 1000;
  const perDayAndType = new Map();

  for (const signal of signals || []) {
    const occurredAt = new Date(signal.occurredAt).getTime();
    const ageMs = nowMs - occurredAt;
    if (!Number.isFinite(occurredAt) || ageMs < 0 || ageMs > windowMs) continue;
    const day = new Date(occurredAt).toISOString().slice(0, 10);
    const key = `${day}:${signal.signalType}`;
    perDayAndType.set(key, (perDayAndType.get(key) || 0) + Number(signal.delta || 0));
  }

  let score = 0;
  for (const [key, rawDelta] of perDayAndType) {
    const [, signalType] = key.split(':');
    const cap = DAILY_CAPS[signalType] || 0;
    const cappedDelta = Math.max(-cap, Math.min(cap, rawDelta));
    const day = key.slice(0, 10);
    const dayStart = new Date(`${day}T00:00:00.000Z`).getTime();
    const ageDays = Math.max(0, (nowMs - dayStart) / (24 * 60 * 60 * 1000));
    const decay = Math.max(0, 1 - ageDays / windowDays);
    score += cappedDelta * decay;
  }
  return Number(score.toFixed(2));
}

function createInterestScoreService({ signals = UserBusinessInterestSignal, companies = Company, employees = Employee } = {}) {
  return {
    async consume(event) {
      const signal = buildInterestSignal(event);
      if (!signal) return { skipped: 'no_interest_signal' };

      const company = await companies.findById(signal.businessId).select('ownerId').lean();
      if (!company) return { skipped: 'business_missing' };
      if (String(company.ownerId) === signal.userId) return { skipped: 'business_actor' };
      const employee = await employees.exists({ companyId: signal.businessId, userId: signal.userId, status: 'active' });
      if (employee) return { skipped: 'business_actor' };

      try {
        await signals.create(signal);
        return { recorded: true };
      } catch (error) {
        if (error?.code === 11000) return { duplicate: true };
        throw error;
      }
    },

    async getScore(userId, businessId, now = new Date()) {
      const since = new Date(new Date(now).getTime() - (SCORE_WINDOW_DAYS * 24 * 60 * 60 * 1000));
      const rows = await signals.find({ userId, businessId, occurredAt: { $gte: since } }).select('signalType delta occurredAt').lean();
      return calculateInterestScore(rows, now);
    },
  };
}

const defaultService = createInterestScoreService();
let consumerRegistered = false;

function registerInterestScoreConsumer() {
  if (consumerRegistered) return;
  registerConsumer({
    key: 'user-business-interest-score',
    eventTypes: [
      'USER_FOLLOWED_BUSINESS', 'USER_UNFOLLOWED_BUSINESS', 'USER_MUTED_BUSINESS', 'USER_UNMUTED_BUSINESS',
      'USER_HID_BUSINESS', 'USER_UNHID_BUSINESS',
      'BUSINESS_NOTIFICATION_DISMISSED',
      'BUSINESS_EVENT_VIEWED', 'BUSINESS_EVENT_ATTENDED', 'BUSINESS_EVENT_ATTENDANCE_CANCELLED',
      'PRODUCT_VIEWED', 'SERVICE_VIEWED', 'PRODUCT_FAVORITED', 'PRODUCT_UNFAVORITED',
      'ORDER_CREATED', 'ORDER_CANCELLED', 'APPOINTMENT_CREATED', 'APPOINTMENT_CANCELLED',
      'MESSAGE_RECEIVED', 'REVIEW_CREATED', 'USER_VISITED_BUSINESS',
    ],
    startFrom: 'latest',
    handle: (event) => defaultService.consume(event),
  });
  consumerRegistered = true;
}

module.exports = {
  DAILY_CAPS,
  SCORE_WINDOW_DAYS,
  buildInterestSignal,
  calculateInterestScore,
  createInterestScoreService,
  registerInterestScoreConsumer,
};