const mongoose = require('mongoose');

const companySubscriptionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, unique: true, index: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    plan: { type: String, enum: ['starter', 'growth', 'business'], default: null },
    billingCycle: { type: String, enum: ['monthly', 'yearly'], default: null },
    status: {
      type: String,
      enum: ['inactive', 'trialing', 'active', 'past_due', 'cancelled', 'incomplete', 'paused'],
      default: 'inactive',
      index: true,
    },
    trialUsedAt: { type: Date, default: null },
    trialStartedAt: { type: Date, default: null },
    trialEndsAt: { type: Date, default: null },
    currentPeriodStart: { type: Date, default: null },
    currentPeriodEnd: { type: Date, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    cancelledAt: { type: Date, default: null },
    stripeCustomerId: { type: String, default: '', trim: true, select: false },
    stripeSubscriptionId: { type: String, default: '', trim: true, select: false },
    stripeCheckoutSessionId: { type: String, default: '', trim: true, select: false },
    lastInvoiceStatus: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CompanySubscription', companySubscriptionSchema);
