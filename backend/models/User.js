const mongoose = require('mongoose');

const notificationPreferencesSchema = new mongoose.Schema(
  {
    masterEnabled: { type: Boolean, default: true },
    allowMessages: { type: Boolean, default: true },
    allowBookings: { type: Boolean, default: true },
    allowGeneral: { type: Boolean, default: true },
    allowNewProducts: { type: Boolean, default: true },
    allowPromotions: { type: Boolean, default: true },
    allowNewServices: { type: Boolean, default: true },
    allowAddressChanges: { type: Boolean, default: true },
    allowBusinessHours: { type: Boolean, default: true },
    allowReviewResponses: { type: Boolean, default: true },
    allowBusinessEvents: { type: Boolean, default: true },
    allowBusinessPhotos: { type: Boolean, default: true },
    allowDeliveryUpdates: { type: Boolean, default: true },
    nearbyBusinessNotifications: { type: Boolean, default: true },
    nearbyBackgroundNotifications: { type: Boolean, default: true },
    nearbyRadiusKm: { type: Number, enum: [0.5, 1], default: 1 },
    bannerEnabled: { type: Boolean, default: true },
    soundEnabled: { type: Boolean, default: true },
    badgeEnabled: { type: Boolean, default: true },
    quietHoursEnabled: { type: Boolean, default: false },
    quietStart: { type: String, default: '22:00' },
    quietEnd: { type: String, default: '07:00' },
    pollingIntervalSec: { type: Number, default: 8 },
    rewardsPush: { type: Boolean, default: true },
    rewardsInApp: { type: Boolean, default: true },
    rewardsPromotions: { type: Boolean, default: true },
    rewardsExpiryReminders: { type: Boolean, default: true },
    rewardsBonus: { type: Boolean, default: true },
    rewardsNewRewards: { type: Boolean, default: true },
    digestEnabled: { type: Boolean, default: false },
    digestIntervalHours: { type: Number, default: 4 },
    digestLastSentAt: { type: Date, default: null },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema({
  firebaseUid: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  email: { type: String, required: true },
  expoPushToken: String,
  expoPushTokens: { type: [String], default: [] },
  expoPushRegistrations: {
    type: [
      {
        token: { type: String, required: true },
        appOwnership: { type: String, default: null },
        executionEnvironment: { type: String, default: null },
        updatedAt: { type: Date, default: Date.now },
      },
    ],
    default: [],
  },
  avatar: { type: String, default: '' },
  avatarMediaAssetId: { type: mongoose.Schema.Types.ObjectId, ref: 'MediaAsset', default: null },
  bio: { type: String, default: '' },
  phone: { type: String, default: '', trim: true, maxlength: 40 },
  language: { type: String, default: 'en' },
  country: { type: String, default: '', uppercase: true, trim: true, maxlength: 8 },
  timezone: { type: String, default: '', trim: true, maxlength: 64 },
  lastDeviceIdHash: { type: String, default: '', trim: true, maxlength: 64 },
  lastIpHash: { type: String, default: '', trim: true, maxlength: 64 },
  homeBusinessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
  adminAccessStatus: { type: String, enum: ['active', 'suspended'], default: 'active', select: false },
  adminAccessChangedAt: { type: Date, default: null, select: false },
  adminAccessChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, select: false },
  adminAccessReason: { type: String, default: '', trim: true, maxlength: 500, select: false },
  stripeCustomerId: { type: String, default: '', select: false },
  stripeCardConsentAt: { type: Date, default: null, select: false },
  stripeCardConsentVersion: { type: String, default: '', select: false },
  stripeCardSetupSessionId: { type: String, default: '', select: false },
  lastActiveAt: { type: Date, default: null },
  blockedUsers: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    default: [],
  },
  notificationPreferences: {
    type: notificationPreferencesSchema,
    default: () => ({}),
  },
  notificationDigestLease: {
    type: new mongoose.Schema({
      token: { type: String, required: true },
      state: { type: String, enum: ['claimed', 'sending', 'recovering'], required: true },
      expiresAt: { type: Date, required: true },
      notificationIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Notification' }], default: [] },
    }, { _id: false }),
    default: undefined,
    select: false,
  },
}, { timestamps: true });

// Supports the digest worker's equality filter and deterministic _id pagination.
userSchema.index({ 'notificationPreferences.digestEnabled': 1, 'notificationPreferences.masterEnabled': 1, _id: 1 });
userSchema.index({ lastActiveAt: -1 });

module.exports = mongoose.model('User', userSchema);