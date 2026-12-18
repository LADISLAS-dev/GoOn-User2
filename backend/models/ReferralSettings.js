const mongoose = require('mongoose');

const referralSettingsSchema = new mongoose.Schema({
  key: { type: String, default: 'default', unique: true, required: true },
  rewardAmountMinor: { type: Number, default: 500, min: 1, max: 1000000 },
  currency: { type: String, default: 'USD', uppercase: true, trim: true, maxlength: 3 },
  minPayoutMinor: { type: Number, default: 1000, min: 1, max: 1000000 },
  maxInvitesPerDay: { type: Number, default: 20, min: 1, max: 1000 },
  requireVerifiedAccount: { type: Boolean, default: true },
  autoPayoutEnabled: { type: Boolean, default: false },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('ReferralSettings', referralSettingsSchema);
