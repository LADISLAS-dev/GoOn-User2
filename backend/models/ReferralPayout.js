const mongoose = require('mongoose');

const referralPayoutSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  walletId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralWallet', required: true, index: true },
  amountMinor: { type: Number, required: true, min: 1 },
  currency: { type: String, default: 'USD', uppercase: true, trim: true, maxlength: 3 },
  method: {
    type: String,
    enum: ['paypal', 'stripe', 'bank_transfer', 'mobile_money', 'cash', 'other'],
    required: true,
  },
  destination: { type: String, default: '', trim: true, maxlength: 300 },
  reference: { type: String, default: '', trim: true, maxlength: 160 },
  note: { type: String, default: '', trim: true, maxlength: 500 },
  status: { type: String, enum: ['pending', 'paid', 'cancelled'], default: 'pending', index: true },
  source: { type: String, enum: ['admin', 'request'], default: 'admin' },
  payoutRequestId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralPayoutRequest', default: null, index: true },
  provider: { type: String, enum: ['manual', 'paypal', 'stripe'], default: 'manual' },
  providerPayoutId: { type: String, default: '', trim: true, maxlength: 180 },
  providerStatus: { type: String, default: '', trim: true, maxlength: 60 },
  autoPayoutError: { type: String, default: '', trim: true, maxlength: 500 },
  autoPayoutAttemptedAt: { type: Date, default: null },
  idempotencyKey: { type: String, required: true, maxlength: 180, unique: true },
  paidAt: { type: Date, default: null },
  paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  cancelledAt: { type: Date, default: null },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  cancelReason: { type: String, default: '', trim: true, maxlength: 500 },
  transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralWalletTransaction', default: null },
  refundTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralWalletTransaction', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

referralPayoutSchema.index({ userId: 1, createdAt: -1 });
referralPayoutSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('ReferralPayout', referralPayoutSchema);
