'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const uri = process.env.GOON_GROWTH_TEST_MONGO_URI;
const enabled = Boolean(uri);

const User = require('../models/User');
const Company = require('../models/company');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const GrowthOnboarding = require('../models/GrowthOnboarding');
const MerchantOnboarding = require('../models/MerchantOnboarding');
const GrowthReferralCode = require('../models/GrowthReferralCode');
const GrowthReferral = require('../models/GrowthReferral');
const MarketingAutomation = require('../models/MarketingAutomation');
const FeedbackEntry = require('../models/FeedbackEntry');
const HelpArticle = require('../models/HelpArticle');
const FeatureFlag = require('../models/FeatureFlag');
const { getMerchantOnboarding, getUserOnboarding, updateMerchantOnboarding, updateUserOnboarding } = require('../services/growthOnboardingService');
const referral = require('../services/growthReferralService');
const rewardService = require('../services/growthReferralRewardService');
const transfer = require('../services/growthDataTransferService');
const marketing = require('../services/growthMarketingService');
const platform = require('../services/growthPlatformService');
const bi = require('../services/growthBusinessIntelligenceService');

let owner;
let invitee;
let company;

test.before(async () => {
  if (!enabled) return;
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([User.deleteMany({}), Company.deleteMany({}), Product.deleteMany({}), Customer.deleteMany({}), GrowthOnboarding.deleteMany({}), MerchantOnboarding.deleteMany({}), GrowthReferralCode.deleteMany({}), GrowthReferral.deleteMany({}), MarketingAutomation.deleteMany({}), FeedbackEntry.deleteMany({}), HelpArticle.deleteMany({}), FeatureFlag.deleteMany({})]);
  owner = await User.create({ firebaseUid: 'growth-test-owner', name: 'Owner', email: 'owner@example.com' });
  invitee = await User.create({ firebaseUid: 'growth-test-invitee', name: 'Invitee', email: 'invitee@example.com' });
  company = await Company.create({ name: 'Café Test', ownerId: owner._id, categoryId: '2', openingHours: '09:00-18:00', logo: 'logo.png', services: [{ name: 'Café', price: 3 }], setupStatus: 'ready' });
  await Customer.create({ companyId: company._id, createdBy: owner._id, name: 'Client', email: 'client@example.com' });
  await Product.create({ companyId: company._id, createdBy: owner._id, updatedBy: owner._id, name: 'Produit', sku: 'P1', priceMinor: 100, currency: 'EUR' });
});

test.after(async () => {
  if (!enabled) return;
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

test('user onboarding persists choices and can skip every step', { skip: !enabled }, async () => {
  const initial = await getUserOnboarding(owner._id);
  assert.equal(initial.progress.total, 7);
  const updated = await updateUserOnboarding(owner._id, { step: 'interests', status: 'completed', interests: ['restaurants'], favoriteCategories: ['2'] });
  assert.equal(updated.progress.completed, 1);
  assert.deepEqual(updated.interests, ['restaurants']);
  const skipped = await updateUserOnboarding(owner._id, { skipAll: true });
  assert.equal(skipped.progress.percent, 100);
  assert.equal(skipped.complete, true);
});

test('merchant onboarding derives launch checklist from real company data', { skip: !enabled }, async () => {
  const initial = await getMerchantOnboarding(company._id);
  assert.equal(initial.progress.total, 12);
  assert.equal(initial.checklist.find((row) => row.key === 'logo').complete, true);
  assert.equal(initial.checklist.find((row) => row.key === 'catalog').complete, true);
  const updated = await updateMerchantOnboarding(company._id, { step: 'notifications', status: 'completed' }, owner._id);
  assert.ok(updated.progress.completed >= 2);
});

test('referrals enforce caps, block self-referral and track rewards', { skip: !enabled }, async () => {
  await assert.rejects(() => referral.acceptReferral({ code: 'UNKNOWN1', inviteeUserId: invitee._id }));
  const code = await referral.createReferralCode({ ownerType: 'user', ownerId: owner._id, maxUses: 1 });
  await assert.rejects(() => referral.acceptReferral({ code: code.code, inviteeUserId: owner._id }));
  const accepted = await referral.acceptReferral({ code: code.code, inviteeUserId: invitee._id, inviteeEmail: invitee.email, country: 'FR', timezone: 'Europe/Paris' });
  assert.equal(accepted.status, 'qualified');
  assert.equal(accepted.rewardAmountMinor, 500);
  assert.equal(accepted.countryCode, 'FR');
  await assert.rejects(() => referral.acceptReferral({ code: code.code, inviteeUserId: invitee._id }));
  const pendingStats = await referral.listReferralCodes({ ownerType: 'user', ownerId: owner._id });
  assert.equal(pendingStats.stats.qualified, 1);
  assert.equal(pendingStats.stats.wallet.availableMinor, 0);
  assert.equal(pendingStats.referrals.length, 1);
  await rewardService.recordInviteeActivity(invitee._id, '/growth/invites');
  const stats = await referral.listReferralCodes({ ownerType: 'user', ownerId: owner._id });
  assert.equal(stats.stats.rewarded, 1);
  assert.equal(stats.stats.wallet.availableMinor, 500);
  assert.equal(stats.referrals[0].inviteeUsedApp, true);
});

test('marketing automation never sends a draft and sends only after approval', { skip: !enabled }, async () => {
  const automation = await marketing.createAutomation({
    companyId: company._id,
    actorId: owner._id,
    input: { name: 'Relance', type: 'inactive', channel: 'push', audience: 'all', title: 'Bonjour', body: 'Revenez' },
  });
  await assert.rejects(() => marketing.sendAutomation({ companyId: company._id, automationId: automation._id, actorId: owner._id }), /approuv/i);
  const approved = await marketing.approveAutomation({ companyId: company._id, automationId: automation._id, actorId: owner._id });
  assert.equal(approved.status, 'approved');
  const sent = await marketing.sendAutomation({
    companyId: company._id,
    automationId: automation._id,
    actorId: owner._id,
    transport: { notify: async () => ({ ok: true }) },
  });
  assert.equal(sent.automation.status, 'sent');
});

test('import/export, feedback, defaults and BI run against MongoDB', { skip: !enabled }, async () => {
  const exported = await transfer.exportCompanyData({ companyId: company._id, entity: 'customers', format: 'csv' });
  assert.equal(exported.rowCount, 1);
  assert.match(exported.body, /client@example\.com/);
  const imported = await transfer.importCompanyData({ companyId: company._id, actorId: owner._id, entity: 'products', format: 'csv', content: 'name,sku,priceMinor,currency\nNouveau,NEW1,250,EUR' });
  assert.equal(imported.imported, 1);
  const feedback = await platform.createFeedback({ userId: owner._id, audience: 'user', input: { type: 'nps', score: 9 } });
  assert.equal(feedback.score, 9);
  const defaults = await platform.ensureGrowthDefaults();
  assert.equal(defaults.flags, 6);
  assert.ok(await HelpArticle.countDocuments({}) >= 8);
  const dashboard = await bi.getAdminBI({});
  assert.ok(dashboard.current.users >= 2);
  const merchantBi = await bi.getMerchantBI({ companyId: company._id });
  assert.equal(merchantBi.current.customers, 1);
});
