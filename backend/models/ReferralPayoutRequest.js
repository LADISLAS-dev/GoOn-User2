const mongoose = require('mongoose');

const referralPayoutRequestSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  amountMinor: { type: Number, required: true, min: 1 },
  currency: { type: String, default: 'USD', uppercase: true, trim: true, maxlength: 3 },
  method: {
    type: String,
    enum: ['paypal', 'stripe', 'bank_transfer', 'mobile_money', 'cash', 'other'],
    required: true,
  },
  destination: { type: String, required: true, trim: true, minlength: 2, maxlength: 300 },
  note: { type: String, default: '', trim: true, maxlength: 300 },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'cancelled', 'paid'],
    default: 'pending',
    index: true,
  },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: '', trim: true, maxlength: 500 },
  cancelledAt: { type: Date, default: null },
  payoutId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralPayout', default: null },
}, { timestamps: true });

referralPayoutRequestSchema.index({ userId: 1, createdAt: -1 });
referralPayoutRequestSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('ReferralPayoutRequest', referralPayoutRequestSchema);
