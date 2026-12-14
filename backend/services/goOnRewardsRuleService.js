'use strict';

const GoOnRewardsRule = require('../models/GoOnRewardsRule');

const { RULE_KEYS, EVENT_RULE_KEYS } = GoOnRewardsRule;

const MAX_FIXED_POINTS = 10000000;

// Proposed amounts. They are defaults only: the Super Admin can change them
// from GoOn Admin, and nothing is written to the database before the first save.
const PAID_ORDER_DEFAULTS = Object.freeze({ enabled: false, pointsPerMajorUnit: 1, maxPointsPerOrder: 10000 });
const DEFAULT_DAILY_POINTS_LIMIT = 0;
const DEFAULT_SUSPICIOUS_THRESHOLD = 50000;
const EVENT_RULE_DEFAULTS = Object.freeze({
  signup: Object.freeze({ enabled: false, fixedPoints: 100 }),
  profile_complete: Object.freeze({ enabled: false, fixedPoints: 50 }),
  visit_confirmed: Object.freeze({ enabled: false, fixedPoints: 150 }),
  review: Object.freeze({ enabled: false, fixedPoints: 50 }),
  referral: Object.freeze({ enabled: false, fixedPoints: 200 }),
});

function isEventRuleKey(key) {
  return EVENT_RULE_KEYS.includes(String(key || ''));
}

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

/** Rule shown by the API when nothing is stored yet. */
function defaultRuleFor(key) {
  if (key === 'paid_order') return { key, ...PAID_ORDER_DEFAULTS, updatedAt: null };
  const defaults = EVENT_RULE_DEFAULTS[key];
  if (!defaults) return null;
  return { key, ...defaults, updatedAt: null };
}

/** Stored values merged with defaults, limited to the fields of that rule type. */
function presentRule(key, stored) {
  const base = defaultRuleFor(key);
  if (!base) return null;
  if (!stored) return base;
  if (key === 'paid_order') {
    return {
      key,
      enabled: Boolean(stored.enabled),
      pointsPerMajorUnit: Number(stored.pointsPerMajorUnit ?? base.pointsPerMajorUnit),
      maxPointsPerOrder: Number(stored.maxPointsPerOrder ?? base.maxPointsPerOrder),
      updatedAt: stored.updatedAt || null,
    };
  }
  return {
    key,
    enabled: Boolean(stored.enabled),
    fixedPoints: Number(stored.fixedPoints ?? base.fixedPoints),
    updatedAt: stored.updatedAt || null,
  };
}

/** Validates the body of an event rule update. The amount is an integer between 0 and 10 000 000. */
function normalizeEventRulePayload(key, payload) {
  if (!isEventRuleKey(key)) throw Object.assign(new Error('Règle GoOn Rewards inconnue.'), { status: 404 });
  const { enabled, fixedPoints } = payload || {};
  if (typeof enabled !== 'boolean'
    || !Number.isSafeInteger(fixedPoints) || fixedPoints < 0 || fixedPoints > MAX_FIXED_POINTS) {
    throw badRequest('Activez ou désactivez la règle et indiquez un nombre de points entier entre 0 et 10 000 000.');
  }
  return { enabled, fixedPoints };
}

/** Every event rule, merged with stored values, in a stable order. */
async function getEventRules() {
  const stored = await GoOnRewardsRule.find({ key: { $in: EVENT_RULE_KEYS } }).lean();
  const byKey = new Map((Array.isArray(stored) ? stored : []).map((rule) => [rule.key, rule]));
  return EVENT_RULE_KEYS.map((key) => presentRule(key, byKey.get(key)));
}

/** Platform-wide daily earning cap. 0 means no cap. */
function normalizePlatformLimits(payload) {
  const value = Number(payload?.dailyPointsLimitPerUser);
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_FIXED_POINTS) {
    throw badRequest('Indique un plafond journalier entier entre 0 et 10 000 000 points (0 = aucun plafond).');
  }
  return { dailyPointsLimitPerUser: value };
}

async function getPlatformLimits() {
  const stored = await GoOnRewardsRule.findOne({ key: 'paid_order' }).lean();
  return { dailyPointsLimitPerUser: Number(stored?.dailyPointsLimitPerUser ?? DEFAULT_DAILY_POINTS_LIMIT) };
}

async function updatePlatformLimits({ dailyPointsLimitPerUser, updatedBy = null }) {
  const fields = normalizePlatformLimits({ dailyPointsLimitPerUser });
  const saved = await GoOnRewardsRule.findOneAndUpdate(
    { key: 'paid_order' },
    { $set: { ...fields, updatedBy }, $setOnInsert: { key: 'paid_order' } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  return { dailyPointsLimitPerUser: Number(saved?.dailyPointsLimitPerUser ?? DEFAULT_DAILY_POINTS_LIMIT) };
}

/** Large-award alert. Threshold 0 or a disabled alert turns the check off. */
function normalizeSuspiciousAwardSettings(payload) {
  const threshold = Number(payload?.threshold);
  const alertEnabled = payload?.alertEnabled;
  if (!Number.isSafeInteger(threshold) || threshold < 0 || threshold > MAX_FIXED_POINTS) {
    throw badRequest('Indique un seuil entier entre 0 et 10 000 000 points.');
  }
  if (typeof alertEnabled !== 'boolean') throw badRequest('Indique si l’alerte de gain suspect est active.');
  return { suspiciousAwardThreshold: threshold, suspiciousAwardAlertEnabled: alertEnabled };
}

async function getSuspiciousAwardSettings() {
  const stored = await GoOnRewardsRule.findOne({ key: 'paid_order' }).lean();
  return {
    threshold: Number(stored?.suspiciousAwardThreshold ?? DEFAULT_SUSPICIOUS_THRESHOLD),
    alertEnabled: stored?.suspiciousAwardAlertEnabled !== false,
  };
}

async function updateSuspiciousAwardSettings({ threshold, alertEnabled, updatedBy = null }) {
  const fields = normalizeSuspiciousAwardSettings({ threshold, alertEnabled });
  const saved = await GoOnRewardsRule.findOneAndUpdate(
    { key: 'paid_order' },
    { $set: { ...fields, updatedBy }, $setOnInsert: { key: 'paid_order' } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  return {
    threshold: Number(saved?.suspiciousAwardThreshold ?? DEFAULT_SUSPICIOUS_THRESHOLD),
    alertEnabled: saved?.suspiciousAwardAlertEnabled !== false,
  };
}

/** Saves one event rule. Validation runs again so a direct call stays safe. */
async function updateEventRule({ key, payload, updatedBy = null }) {
  const fields = normalizeEventRulePayload(key, payload);
  const saved = await GoOnRewardsRule.findOneAndUpdate(
    { key },
    { $set: { ...fields, updatedBy }, $setOnInsert: { key } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  return presentRule(key, saved);
}

module.exports = {
  RULE_KEYS,
  EVENT_RULE_KEYS,
  MAX_FIXED_POINTS,
  PAID_ORDER_DEFAULTS,
  EVENT_RULE_DEFAULTS,
  DEFAULT_DAILY_POINTS_LIMIT,
  DEFAULT_SUSPICIOUS_THRESHOLD,
  normalizePlatformLimits,
  getPlatformLimits,
  updatePlatformLimits,
  normalizeSuspiciousAwardSettings,
  getSuspiciousAwardSettings,
  updateSuspiciousAwardSettings,
  isEventRuleKey,
  defaultRuleFor,
  presentRule,
  normalizeEventRulePayload,
  getEventRules,
  updateEventRule,
};
