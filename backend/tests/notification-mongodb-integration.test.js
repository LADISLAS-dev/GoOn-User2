const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { createNotificationEngine } = require('../services/notificationEngine');
const { processUserDigest } = require('../services/notificationDigestService');

const uri = process.env.GOON_NOTIFICATION_TEST_MONGO_URI;

test('MongoDB enforces notification idempotency and coordinates digest workers', { skip: !uri }, async () => {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
  try {
    await Notification.init();
    const user = await User.create({
      firebaseUid: `notification-test-${new mongoose.Types.ObjectId()}`,
      name: 'Test user', email: 'test@example.invalid', expoPushToken: 'ExpoPushToken[test]',
      notificationPreferences: { masterEnabled: true, digestEnabled: true },
    });
    let pushCount = 0;
    const engine = createNotificationEngine({ sendPush: async () => { pushCount += 1; return { successCount: 1 }; } });
    const request = {
      receiver: user,
      notification: { senderId: user._id, message: 'Test', type: 'order', idempotencyKey: `integration:${user._id}` },
    };
    const results = await Promise.all(Array.from({ length: 10 }, () => engine.notify(request)));
    assert.equal(new Set(results.map((notification) => String(notification._id))).size, 1);
    assert.equal(pushCount, 1);
    assert.equal(await Notification.countDocuments({ receiverId: user._id, idempotencyKey: request.notification.idempotencyKey }), 1);

    const queued = await Notification.create({ senderId: user._id, receiverId: user._id, message: 'Digest', type: 'message', deliveryState: 'digest_queued' });
    let startPush;
    let finishPush;
    const started = new Promise((resolve) => { startPush = resolve; });
    let digestPushCount = 0;
    const sendPush = async () => {
      digestPushCount += 1;
      startPush();
      return new Promise((resolve) => { finishPush = resolve; });
    };
    const first = processUserDigest(user, { sendPush });
    await started;
    await processUserDigest(user, { sendPush });
    assert.equal(digestPushCount, 1);
    finishPush({ success: true });
    await first;
    assert.equal((await Notification.findById(queued._id)).deliveryState, 'digest_sent');
    assert.equal((await User.findById(user._id).select('+notificationDigestLease')).notificationDigestLease, undefined);

    const disabledUser = await User.create({
      firebaseUid: `notification-disabled-${new mongoose.Types.ObjectId()}`,
      name: 'Disabled user', email: 'disabled@example.invalid', expoPushToken: 'ExpoPushToken[disabled]',
      notificationPreferences: { masterEnabled: true, digestEnabled: true, allowMessages: false },
    });
    const disabledNotification = await Notification.create({
      senderId: disabledUser._id, receiverId: disabledUser._id, message: 'Disabled', type: 'message', deliveryState: 'digest_queued',
    });
    let disabledPushCount = 0;
    await processUserDigest(disabledUser, { sendPush: async () => { disabledPushCount += 1; return { success: true }; } });
    assert.equal(disabledPushCount, 0);
    assert.equal((await Notification.findById(disabledNotification._id)).deliveryState, 'failed');

    const interruptedUser = await User.create({
      firebaseUid: `notification-interrupted-${new mongoose.Types.ObjectId()}`,
      name: 'Interrupted user', email: 'interrupted@example.invalid', expoPushToken: 'ExpoPushToken[interrupted]',
      notificationPreferences: { masterEnabled: true, digestEnabled: true },
    });
    const interruptedNotification = await Notification.create({
      senderId: interruptedUser._id, receiverId: interruptedUser._id, message: 'Interrupted', type: 'message', deliveryState: 'digest_queued',
    });
    await User.updateOne({ _id: interruptedUser._id }, { $set: { notificationDigestLease: {
      token: 'interrupted', state: 'sending', expiresAt: new Date(0), notificationIds: [interruptedNotification._id],
    } } });
    let recoveredPushCount = 0;
    await processUserDigest(interruptedUser, { sendPush: async () => { recoveredPushCount += 1; return { success: true }; } });
    assert.equal(recoveredPushCount, 0);
    assert.equal((await Notification.findById(interruptedNotification._id)).deliveryState, 'digest_uncertain');
  } finally {
    await mongoose.disconnect();
  }
});