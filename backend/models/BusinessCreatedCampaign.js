const mongoose = require('mongoose');

const businessCreatedCampaignSchema = new mongoose.Schema(
  {
    windowKey: { type: String, required: true, unique: true, maxlength: 100 },
    windowStart: { type: Date, required: true, index: true },
    windowEnd: { type: Date, required: true },
    singleEventId: { type: String, default: null, maxlength: 128 },
    status: { type: String, enum: ['pending', 'processing', 'completed', 'dead'], default: 'pending', index: true },
    availableAt: { type: Date, required: true, index: true },
    cutoffAt: { type: Date, default: null },
    recipientCursor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    leaseToken: { type: String, default: null, maxlength: 128 },
    leaseUntil: { type: Date, default: null },
    attempts: { type: Number, default: 0, min: 0 },
    eligibleCount: { type: Number, default: 0, min: 0 },
    notificationCount: { type: Number, default: 0, min: 0 },
    skippedCount: { type: Number, default: 0, min: 0 },
    lastError: { type: String, default: null, maxlength: 500 },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

businessCreatedCampaignSchema.index({ status: 1, availableAt: 1, windowEnd: 1, leaseUntil: 1 });

module.exports = mongoose.model('BusinessCreatedCampaign', businessCreatedCampaignSchema);