const mongoose = require('mongoose');

const userBusinessInterestSignalSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    sourceEventId: { type: String, required: true, maxlength: 128 },
    signalType: {
      type: String,
      enum: ['follow', 'unfollow', 'business_mute', 'business_unmute', 'business_hide', 'business_unhide', 'notification_ignored', 'product_view', 'service_view', 'product_favorite', 'product_unfavorite', 'order', 'order_cancel', 'appointment', 'appointment_cancel', 'message', 'review', 'visit'],
      required: true,
    },
    delta: { type: Number, required: true, min: -100, max: 100 },
    occurredAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

userBusinessInterestSignalSchema.index({ userId: 1, businessId: 1, sourceEventId: 1 }, { unique: true });
userBusinessInterestSignalSchema.index({ userId: 1, businessId: 1, occurredAt: -1 });
userBusinessInterestSignalSchema.index({ businessId: 1, signalType: 1, occurredAt: -1 });

module.exports = mongoose.model('UserBusinessInterestSignal', userBusinessInterestSignalSchema);