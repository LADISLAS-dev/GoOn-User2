const mongoose = require('mongoose');

const businessEventDeliverySchema = new mongoose.Schema(
  {
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessEvent', required: true },
    eventId: { type: String, required: true, maxlength: 128 },
    consumerKey: { type: String, required: true, maxlength: 80 },
    status: { type: String, enum: ['pending', 'processing', 'retry', 'processed', 'dead'], default: 'pending' },
    attempts: { type: Number, default: 0, min: 0 },
    availableAt: { type: Date, default: Date.now },
    leaseToken: { type: String, default: null, maxlength: 128 },
    leaseUntil: { type: Date, default: null },
    lastError: { type: String, default: null, maxlength: 500 },
    lastErrorCode: { type: String, default: null, maxlength: 80 },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

businessEventDeliverySchema.index({ eventId: 1, consumerKey: 1 }, { unique: true });
businessEventDeliverySchema.index({ consumerKey: 1, status: 1, availableAt: 1, leaseUntil: 1 });

module.exports = mongoose.model('BusinessEventDelivery', businessEventDeliverySchema);