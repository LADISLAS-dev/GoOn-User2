const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const BusinessEvent = require('../models/BusinessEvent');
const BusinessCreatedCampaign = require('../models/BusinessCreatedCampaign');
const Company = require('../models/company');
const DeletedAccount = require('../models/DeletedAccount');
const User = require('../models/User');
const { createBusinessCreatedAnnouncementService } = require('../services/businessCreatedAnnouncementService');

const uri = process.env.GOON_BUSINESS_ANNOUNCEMENT_TEST_MONGO_URI;

test('business-created campaigns group events and notify only active general-enabled accounts', { skip: !uri }, async () => {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
  try {
    await Promise.all([
      BusinessEvent.init(), BusinessCreatedCampaign.init(), Company.init(), User.init(), DeletedAccount.init(),
    ]);
    await Promise.all([
      BusinessEvent.deleteMany({}), BusinessCreatedCampaign.deleteMany({}), Company.deleteMany({}),
      User.deleteMany({}), DeletedAccount.deleteMany({}),
    ]);

    const ownerId = new mongoose.Types.ObjectId();
    const businesses = await Company.create([
      { name: 'Cafe Awa', ownerId, setupStatus: 'ready' },
      { name: 'Atelier Nafi', ownerId, setupStatus: 'ready' },
    ]);
    const eventTime = new Date();
    const events = await BusinessEvent.create(businesses.map((business, index) => ({
      eventId: `announcement-event-${index}`,
      eventType: 'BUSINESS_CREATED',
      schemaVersion: 1,
      occurredAt: eventTime,
      createdAt: eventTime,
      businessId: business._id,
      userId: ownerId,
      metadata: { name: business.name },
      priority: 'high',
    })));

    const profiles = await User.create([
      { firebaseUid: 'active-user', name: 'Active', email: 'active@example.invalid', language: 'fr', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
      { firebaseUid: 'deleted-user', name: 'Deleted', email: 'deleted@example.invalid', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
      { firebaseUid: 'disabled-user', name: 'Disabled', email: 'disabled@example.invalid', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
      { firebaseUid: 'missing-user', name: 'Missing', email: 'missing@example.invalid', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
      { firebaseUid: 'general-off-user', name: 'General off', email: 'general-off@example.invalid', notificationPreferences: { masterEnabled: true, allowGeneral: false } },
    ]);
    await DeletedAccount.create({ firebaseUid: 'deleted-user' });

    const notifications = [];
    let clock = new Date(eventTime.getTime());
    const service = createBusinessCreatedAnnouncementService({
      firebaseAuth: {
        async getUsers(identifiers) {
          const requested = new Set(identifiers.map((item) => item.uid));
          return {
            users: [
              { uid: 'active-user', disabled: false },
              { uid: 'disabled-user', disabled: true },
            ].filter((record) => requested.has(record.uid)),
            notFound: [{ uid: 'missing-user' }].filter((record) => requested.has(record.uid)),
          };
        },
      },
      notificationSender: { async notify(request) { notifications.push(request); return { deliveryState: 'sent' }; } },
      windowMs: 60 * 60 * 1000,
      now: () => clock,
    });

    await service.enqueue(events[0]);
    await service.enqueue(events[1]);
    assert.equal(await BusinessCreatedCampaign.countDocuments({}), 1);

    const windowEnd = new Date(Math.floor(eventTime.getTime() / (60 * 60 * 1000)) * (60 * 60 * 1000) + (60 * 60 * 1000));
    clock = new Date(windowEnd.getTime() + 1);
    await service.processNextCampaign();

    assert.equal(notifications.length, 1);
    assert.equal(String(notifications[0].receiver._id), String(profiles[0]._id));
    assert.equal(notifications[0].notification.senderType, 'system');
    assert.equal(notifications[0].notification.senderName, 'GoOn');
    assert.equal(notifications[0].notification.type, 'business_created');
    assert.match(notifications[0].notification.message, /2 nouvelles entreprises/);
    assert.equal(notifications[0].data.businessIds.length, 2);
    const campaign = await BusinessCreatedCampaign.findOne({}).lean();
    assert.equal(campaign.status, 'completed');
    assert.equal(campaign.eligibleCount, 1);
    assert.equal(campaign.skippedCount, 3);
  } finally {
    await mongoose.disconnect();
  }
});
