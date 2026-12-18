'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MERCHANT_STEPS,
  USER_STEPS,
  buildSteps,
  progressOf,
} = require('../services/growthOnboardingService');
const {
  evaluateReferralFraud,
  generateReferralCode,
  isValidCode,
  normalizeCode,
} = require('../services/growthReferralService');
const {
  parseCsv,
  parseImportContent,
  toCsv,
  toPdf,
  toXls,
} = require('../services/growthDataTransferService');
const { normalizeMarketingInput } = require('../services/growthMarketingService');
const {
  normalizeFeedbackInput,
} = require('../services/growthPlatformService');
const {
  normalizeRange,
  percentChange,
  rate,
} = require('../services/growthBusinessIntelligenceService');

test('user and merchant onboarding keep stable optional steps', () => {
  assert.equal(USER_STEPS.length, 7);
  assert.equal(MERCHANT_STEPS.length, 12);
  const steps = buildSteps(USER_STEPS, [{ key: 'welcome', status: 'skipped', completedAt: new Date() }]);
  assert.equal(steps.find((step) => step.key === 'welcome').status, 'skipped');
  assert.equal(steps.find((step) => step.key === 'interests').status, 'pending');
  const progress = progressOf(steps);
  assert.equal(progress.total, 7);
  assert.equal(progress.percent, 14);
});

test('referral codes are valid, unique-looking and self-referral is blocked', () => {
  const first = generateReferralCode();
  const second = generateReferralCode();
  assert.equal(isValidCode(first), true);
  assert.notEqual(first, second);
  assert.equal(normalizeCode(' goon-2026 '), 'GOON2026');
  const fraud = evaluateReferralFraud({
    inviterId: 'a',
    inviteeUserId: 'a',
    inviteeEmail: 'test@mailinator.com',
  });
  assert.equal(fraud.blocked, true);
  assert.ok(fraud.flags.includes('self_referral'));
  assert.ok(fraud.flags.includes('disposable_email'));
  assert.equal(evaluateReferralFraud({ inviterId: 'a', inviteeUserId: 'b', recentInvites: 1 }).blocked, false);
  const networkFraud = evaluateReferralFraud({ inviterId: 'a', inviteeUserId: 'b', sameIp: true, sameDevice: true });
  assert.equal(networkFraud.blocked, true);
  assert.ok(networkFraud.flags.includes('same_network'));
  assert.ok(networkFraud.flags.includes('same_device'));
  const phoneFraud = evaluateReferralFraud({ inviterId: 'a', inviteeUserId: 'b', samePhone: true });
  assert.equal(phoneFraud.blocked, true);
  assert.ok(phoneFraud.flags.includes('same_phone'));
  const unverified = evaluateReferralFraud({ inviterId: 'a', inviteeUserId: 'b', unverified: true });
  assert.equal(unverified.blocked, false);
  assert.equal(unverified.score, 50);
  assert.ok(unverified.flags.includes('unverified_account'));
  const dailyLimit = evaluateReferralFraud({ inviterId: 'a', inviteeUserId: 'b', recentInvites: 3, maxInvitesPerDay: 3 });
  assert.ok(dailyLimit.flags.includes('daily_limit'));
});

test('CSV parsing handles quotes, commas and line breaks', () => {
  const rows = parseCsv('name,email,note\n"Doe, Jane",jane@example.com,"Line 1\nLine 2"\nJohn,john@example.com,ok');
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0], 'Doe, Jane');
  assert.equal(rows[1][2], 'Line 1\nLine 2');
  const objects = parseImportContent({ content: 'name,email\nJane,jane@example.com', format: 'csv' });
  assert.equal(objects[0].email, 'jane@example.com');
  const json = parseImportContent({ content: '{"rows":[{"name":"A"}]}', format: 'json' });
  assert.equal(json[0].name, 'A');
  assert.throws(() => parseImportContent({ content: '{"rows":{}}', format: 'json' }));
});

test('export serializers produce valid CSV, Excel-compatible HTML and PDF headers', () => {
  const rows = [{ name: 'Café, "GoOn"', value: 2 }];
  assert.ok(toCsv(rows).includes('"Café, ""GoOn"""'));
  assert.ok(toXls(rows).startsWith('<!doctype html>'));
  assert.ok(toPdf(rows).startsWith('%PDF-1.4'));
});

test('marketing input requires a channel and refuses invalid types', () => {
  const input = normalizeMarketingInput({ name: 'Relance', type: 'inactive', channel: 'push', title: 'Bonjour', body: 'Revenez nous voir' });
  assert.equal(input.channel, 'push');
  assert.throws(() => normalizeMarketingInput({ name: 'X', type: 'unknown', channel: 'push', title: 'Hello', body: 'Body' }));
  assert.throws(() => normalizeMarketingInput({ name: 'X', type: 'vip', channel: 'sms', title: 'Hello', body: 'Body', scheduledAt: 'not-a-date' }));
});

test('feedback and BI helpers validate scores, periods and percentages', () => {
  assert.equal(normalizeFeedbackInput({ type: 'nps', score: 9 }).score, 9);
  assert.throws(() => normalizeFeedbackInput({ type: 'nps', score: 12 }));
  const range = normalizeRange('2026-01-01', '2026-01-31');
  assert.equal(range.days, 30);
  assert.equal(percentChange(120, 100), 20);
  assert.equal(percentChange(0, 0), 0);
  assert.equal(rate(2, 4), 50);
});
