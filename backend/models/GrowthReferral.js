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
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

growthReferralSchema.index({ inviterId: 1, createdAt: -1 });
growthReferralSchema.index({ inviteeUserId: 1, codeId: 1 }, { unique: true });
growthReferralSchema.index({ inviterId: 1, createdAt: 1 });

module.exports = mongoose.model('GrowthReferral', growthReferralSchema);
