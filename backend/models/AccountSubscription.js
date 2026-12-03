const mongoose = require('mongoose');

const accountSubscriptionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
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
    gracePeriod: {
      plan: { type: String, enum: ['starter', 'growth', 'business'], default: null },
      startsAt: { type: Date, default: null },
      endsAt: { type: Date, default: null },
      grantedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      reason: { type: String, trim: true, maxlength: 500, default: '' },
      revokedAt: { type: Date, default: null },
    },
    stripeCustomerId: { type: String, default: '', trim: true, select: false },
    stripeSubscriptionId: { type: String, default: '', trim: true, select: false },
    stripeCheckoutSessionId: { type: String, default: '', trim: true, select: false },
    lastInvoiceStatus: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AccountSubscription', accountSubscriptionSchema);