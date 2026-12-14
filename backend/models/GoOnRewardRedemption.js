const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  offerId: { type: mongoose.Schema.Types.ObjectId, ref: 'GoOnRewardOffer', required: true, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  status: { type: String, enum: ['reserved', 'redeemed', 'expired', 'cancelled'], default: 'reserved', index: true },
  activeRedemptionKey: { type: String, default: null },
  pointsSpent: { type: Number, required: true, min: 1 },
  redemptionCodeHash: { type: String, required: true, select: false },
  // Short-lived code, readable only by its owner through /rewards/me so the app
  // can show it again after a restart. Validation still uses the hash.
  redemptionCode: { type: String, default: null, select: false },
  redemptionRequestId: { type: String, required: true, maxlength: 100 },
  expiresAt: { type: Date, required: true },
  confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  confirmedAt: { type: Date, default: null },
}, { timestamps: true });

schema.index({ userId: 1, redemptionRequestId: 1 }, { unique: true });
schema.index({ activeRedemptionKey: 1 }, { unique: true, partialFilterExpression: { activeRedemptionKey: { $type: 'string' } } });
schema.index({ companyId: 1, status: 1, createdAt: -1 });
schema.index({ userId: 1, status: 1, confirmedAt: -1 });

module.exports = mongoose.model('GoOnRewardRedemption', schema);
