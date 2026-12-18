const mongoose = require('mongoose');

const referralWalletSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  currency: { type: String, default: 'USD', uppercase: true, trim: true, maxlength: 3 },
  availableMinor: { type: Number, default: 0, min: 0 },
  lifetimeEarnedMinor: { type: Number, default: 0, min: 0 },
  lifetimePaidMinor: { type: Number, default: 0, min: 0 },
  lastMovementAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('ReferralWallet', referralWalletSchema);
