const mongoose = require('mongoose');

const referralWalletTransactionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  walletId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralWallet', required: true, index: true },
  type: { type: String, enum: ['credit', 'debit'], required: true },
  amountMinor: { type: Number, required: true, min: 1 },
  balanceAfterMinor: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'USD', uppercase: true, trim: true, maxlength: 3 },
  sourceType: {
    type: String,
    enum: ['referral_reward', 'admin_adjustment', 'payout', 'payout_refund'],
    required: true,
  },
  sourceId: { type: String, required: true, maxlength: 128 },
  idempotencyKey: { type: String, required: true, maxlength: 180, unique: true },
  referralId: { type: mongoose.Schema.Types.ObjectId, ref: 'GrowthReferral', default: null, index: true },
  description: { type: String, default: '', trim: true, maxlength: 300 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: { createdAt: true, updatedAt: false } });

referralWalletTransactionSchema.index({ userId: 1, createdAt: -1, _id: -1 });
referralWalletTransactionSchema.index({ sourceType: 1, sourceId: 1 });

module.exports = mongoose.model('ReferralWalletTransaction', referralWalletTransactionSchema);
