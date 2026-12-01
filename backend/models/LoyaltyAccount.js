const mongoose = require('mongoose');

const loyaltyAccountSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    currency: { type: String, required: true, uppercase: true, minlength: 3, maxlength: 3 },
    pointsBalance: { type: Number, default: 0 },
    reservedPoints: { type: Number, default: 0, min: 0 },
    lifetimeEarnedPoints: { type: Number, default: 0, min: 0 },
    lifetimeRedeemedPoints: { type: Number, default: 0, min: 0 },
    lifetimeReversedPoints: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

loyaltyAccountSchema.index({ companyId: 1, userId: 1, currency: 1 }, { unique: true });

module.exports = mongoose.model('LoyaltyAccount', loyaltyAccountSchema);