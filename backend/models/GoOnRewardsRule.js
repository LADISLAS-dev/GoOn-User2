const mongoose = require('mongoose');

// A rule key describes how a member earns GoOn Points.
// `paid_order` earns a variable amount (rate x amount paid).
// Event keys earn a fixed amount once per eligible event.
const EVENT_RULE_KEYS = ['signup', 'profile_complete', 'visit_confirmed', 'review', 'referral'];
const RULE_KEYS = ['paid_order', ...EVENT_RULE_KEYS];

const schema = new mongoose.Schema({
  key: { type: String, enum: RULE_KEYS, required: true, unique: true },
  enabled: { type: Boolean, default: false },
  pointsPerMajorUnit: { type: Number, default: 1, min: 0, max: 1000 },
  maxPointsPerOrder: { type: Number, default: 10000, min: 1, max: 10000000 },
  fixedPoints: { type: Number, default: 0, min: 0, max: 10000000 },
  // Platform-wide daily earning cap per user. 0 means no cap. Stored on the paid_order rule.
  dailyPointsLimitPerUser: { type: Number, default: 0, min: 0, max: 10000000 },
  // Large-award alert. 0 disables the check; the alert never blocks a payment.
  suspiciousAwardThreshold: { type: Number, default: 50000, min: 0, max: 10000000 },
  suspiciousAwardAlertEnabled: { type: Boolean, default: true },
  // Short-lived lock that stops two recovery runs at the same time.
  recoveryLockOwner: { type: String, default: null, maxlength: 100 },
  recoveryLockExpiresAt: { type: Date, default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('GoOnRewardsRule', schema);
module.exports.RULE_KEYS = RULE_KEYS;
module.exports.EVENT_RULE_KEYS = EVENT_RULE_KEYS;
