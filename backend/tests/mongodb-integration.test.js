'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const uri = String(process.env.MONGODB_TEST_URI || '').trim();
const isSafeTestUri = /(localhost|127\.0\.0\.1|_test|test_)/i.test(uri);
const enabled = Boolean(uri && isSafeTestUri);

test('MongoDB integration: gamification models round-trip', { skip: !enabled ? 'Set MONGODB_TEST_URI to a local/test database.' : false }, async () => {
  const GamificationLevel = require('../models/GamificationLevel');
  const UserGamification = require('../models/UserGamification');

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await mongoose.connection.dropDatabase();
    await Promise.all([GamificationLevel.syncIndexes(), UserGamification.syncIndexes()]);

    const level = await GamificationLevel.create({
      key: 'test_level', name: 'Test', rank: 99, threshold: 1234, benefits: ['Test'],
    });
    assert.equal(level.key, 'test_level');

    const userId = new mongoose.Types.ObjectId();
    const profile = await UserGamification.create({
      userId,
      lifetimePoints: 1234,
      levelKey: 'test_level',
      badges: [{ key: 'first_purchase', earnedAt: new Date() }],
      claimedMissions: [{ key: 'daily_visit', periodKey: '2026-12-11', points: 10 }],
    });
    const loaded = await UserGamification.findOne({ userId }).lean();
    assert.equal(loaded.levelKey, 'test_level');
    assert.equal(loaded.badges.length, 1);
    assert.equal(loaded.claimedMissions[0].points, 10);

    const duplicate = await UserGamification.create({ userId }).then(() => null).catch((error) => error);
    assert.equal(duplicate?.code, 11000);
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
