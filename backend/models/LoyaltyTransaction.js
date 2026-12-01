const mongoose = require('mongoose');

const loyaltyTransactionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'LoyaltyAccount', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'SalesOrder', required: true },
    currency: { type: String, required: true, uppercase: true, minlength: 3, maxlength: 3 },
    points: { type: Number, required: true, min: 1 },
    type: { type: String, enum: ['earn', 'redeem', 'refund', 'reversal'], default: 'earn' },
  },
  { timestamps: true }
);

loyaltyTransactionSchema.index({ orderId: 1, type: 1 }, { unique: true });
loyaltyTransactionSchema.index({ companyId: 1, userId: 1, createdAt: -1 });

module.exports = mongoose.model('LoyaltyTransaction', loyaltyTransactionSchema);