const mongoose = require('mongoose');

const promotionCouponSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 32 },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    currency: { type: String, required: true, uppercase: true, minlength: 3, maxlength: 3 },
    discountPercent: { type: Number, required: true, min: 1, max: 90 },
    minSubtotalMinor: { type: Number, default: 0, min: 0 },
    maxDiscountMinor: { type: Number, default: null, min: 1 },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    maxRedemptions: { type: Number, default: null, min: 1 },
    redemptionCount: { type: Number, default: 0, min: 0 },
    reservedCount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['active', 'archived'], default: 'active', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    applicableProductIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }], default: [], index: true },
  },
  { timestamps: true }
);

promotionCouponSchema.index({ companyId: 1, code: 1 }, { unique: true });
promotionCouponSchema.index({ companyId: 1, status: 1, expiresAt: 1 });

module.exports = mongoose.model('PromotionCoupon', promotionCouponSchema);