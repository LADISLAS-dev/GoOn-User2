const mongoose = require('mongoose');

const growthReferralCodeSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true, minlength: 6, maxlength: 16, index: true },
  ownerType: { type: String, enum: ['user', 'merchant', 'admin'], required: true, index: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  status: { type: String, enum: ['active', 'paused', 'revoked'], default: 'active', index: true },
  maxUses: { type: Number, default: 10, min: 1, max: 1000 },
  uses: { type: Number, default: 0, min: 0 },
  rewardPoints: { type: Number, default: 200, min: 0, max: 100000 },
  inviteeRewardPoints: { type: Number, default: 100, min: 0, max: 100000 },
  rewardDescription: { type: String, default: 'Parrainage GoOn', trim: true, maxlength: 200 },
  expiresAt: { type: Date, default: null },
  lastUsedAt: { type: Date, default: null },
}, { timestamps: true });

growthReferralCodeSchema.index({ ownerType: 1, ownerId: 1, createdAt: -1 });

module.exports = mongoose.model('GrowthReferralCode', growthReferralCodeSchema);
