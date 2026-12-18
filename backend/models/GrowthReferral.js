const mongoose = require('mongoose');

const growthReferralSchema = new mongoose.Schema({
  codeId: { type: mongoose.Schema.Types.ObjectId, ref: 'GrowthReferralCode', required: true, index: true },
  code: { type: String, required: true, uppercase: true, trim: true, maxlength: 16, index: true },
  inviterType: { type: String, enum: ['user', 'merchant', 'admin'], required: true },
  inviterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  inviteeUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  inviteeEmailHash: { type: String, default: '', trim: true, maxlength: 64 },
  status: { type: String, enum: ['pending', 'qualified', 'rewarded', 'rejected'], default: 'pending', index: true },
  fraudScore: { type: Number, default: 0, min: 0, max: 100 },
  fraudFlags: { type: [String], default: [] },
  qualifiedAt: { type: Date, default: null },
  rewardedAt: { type: Date, default: null },
  rewardPoints: { type: Number, default: 0, min: 0 },
  inviteeRewardPoints: { type: Number, default: 0, min: 0 },
  rewardAmountMinor: { type: Number, default: 500, min: 0 },
  currency: { type: String, default: 'USD', uppercase: true, trim: true, maxlength: 3 },
  countryCode: { type: String, default: '', uppercase: true, trim: true, maxlength: 8 },
  countryName: { type: String, default: '', trim: true, maxlength: 80 },
  timezone: { type: String, default: '', trim: true, maxlength: 64 },
  ipHash: { type: String, default: '', trim: true, maxlength: 64, index: true },
  deviceIdHash: { type: String, default: '', trim: true, maxlength: 64, index: true },
  inviteeFirstUsedAt: { type: Date, default: null },
  inviteeLastUsedAt: { type: Date, default: null },
  inviteeUsageCount: { type: Number, default: 0, min: 0 },
  walletTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralWalletTransaction', default: null },
  rejectedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: '', trim: true, maxlength: 500 },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

growthReferralSchema.index({ inviterId: 1, createdAt: -1 });
growthReferralSchema.index({ inviteeUserId: 1, codeId: 1 }, { unique: true });
growthReferralSchema.index({ inviterId: 1, createdAt: 1 });

module.exports = mongoose.model('GrowthReferral', growthReferralSchema);
