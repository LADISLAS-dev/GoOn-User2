const mongoose = require('mongoose');

const salesOrderLineSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true, trim: true, maxlength: 120 },
    sku: { type: String, required: true, trim: true, maxlength: 64 },
    size: { type: String, default: '', trim: true, maxlength: 32 },
    color: { type: String, default: '', trim: true, maxlength: 40 },
    quantity: { type: Number, required: true, min: 1 },
    unitPriceMinor: { type: Number, required: true, min: 0 },
    lineTotalMinor: { type: Number, required: true, min: 0 },
    note: { type: String, default: '', trim: true, maxlength: 200 },
  },
  { _id: true }
);

const salesOrderSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    orderNumber: { type: String, required: true, trim: true, maxlength: 48 },
    status: { type: String, enum: ['draft', 'confirmed', 'ready', 'fulfilled', 'cancelled'], default: 'draft', index: true },
    channel: { type: String, enum: ['pro', 'restaurant_app', 'retail_app'], default: 'pro', index: true },
    tableNumber: { type: String, default: '', trim: true, maxlength: 24 },
    fulfillmentType: { type: String, enum: ['dine_in', 'takeaway', 'pickup', 'delivery'], default: 'dine_in' },
    deliveryAddress: { type: String, default: '', trim: true, maxlength: 500 },
    deliveryLatitude: { type: Number, default: null, min: -90, max: 90 },
    deliveryLongitude: { type: Number, default: null, min: -180, max: 180 },
    deliveryDistanceKm: { type: Number, default: 0, min: 0, max: 500 },
    deliveryFeeMinor: { type: Number, default: 0, min: 0 },
    promotionCode: { type: String, default: '', trim: true, uppercase: true, maxlength: 32 },
    promotionCouponId: { type: mongoose.Schema.Types.ObjectId, ref: 'PromotionCoupon', default: null },
    promotionReservationStatus: { type: String, enum: ['', 'reserved', 'redeemed', 'released'], default: '' },
    promotionReservationExpiresAt: { type: Date, default: null },
    discountMinor: { type: Number, default: 0, min: 0 },
    loyaltyPointsEarned: { type: Number, default: 0, min: 0 },
    loyaltyPointsAwarded: { type: Boolean, default: false },
    loyaltyPointsRedeemed: { type: Number, default: 0, min: 0 },
    loyaltyDiscountMinor: { type: Number, default: 0, min: 0 },
    loyaltyReservationStatus: { type: String, enum: ['', 'reserved', 'redeemed', 'released'], default: '' },
    loyaltyReservationExpiresAt: { type: Date, default: null },
    tipRateBps: { type: Number, default: 0, min: 0, max: 1500 },
    tipMinor: { type: Number, default: 0, min: 0 },
    paymentMethod: { type: String, enum: ['pay_at_venue', 'stripe', 'paypal'], default: 'pay_at_venue' },
    paymentStatus: { type: String, enum: ['unpaid', 'authorized', 'partially_paid', 'paid', 'failed', 'voided', 'partially_refunded', 'refunded'], default: 'unpaid', index: true },
    paidMinor: { type: Number, default: 0, min: 0 },
    refundedMinor: { type: Number, default: 0, min: 0 },
    stripeCheckoutSessionId: { type: String, default: '', trim: true },
    stripePaymentIntentId: { type: String, default: '', trim: true },
    stripeAccountId: { type: String, default: '', trim: true },
    stripeMode: { type: String, enum: ['test', 'live'], default: null },
    stripeApplicationFeeMinor: { type: Number, default: 0, min: 0 },
    paypalOrderId: { type: String, default: '', trim: true },
    paypalAuthorizationId: { type: String, default: '', trim: true },
    customer: {
      name: { type: String, default: '', trim: true, maxlength: 120 },
      email: { type: String, default: '', trim: true, lowercase: true, maxlength: 254 },
      phone: { type: String, default: '', trim: true, maxlength: 40 },
    },
    currency: { type: String, required: true, uppercase: true, minlength: 3, maxlength: 3 },
    lines: { type: [salesOrderLineSchema], required: true, validate: (lines) => lines.length > 0 },
    totalMinor: { type: Number, required: true, min: 0 },
    confirmedAt: { type: Date, default: null },
    readyAt: { type: Date, default: null },
    fulfilledAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    notes: { type: String, default: '', trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

salesOrderSchema.index({ companyId: 1, orderNumber: 1 }, { unique: true });
salesOrderSchema.index({ companyId: 1, status: 1, createdAt: -1 });
salesOrderSchema.index({ companyId: 1, createdAt: -1 });
salesOrderSchema.index({ companyId: 1, customerId: 1, createdAt: -1 });
salesOrderSchema.index({ createdBy: 1, channel: 1, createdAt: -1 });
salesOrderSchema.index({ createdBy: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('SalesOrder', salesOrderSchema);