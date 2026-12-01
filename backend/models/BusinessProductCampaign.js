const mongoose = require('mongoose');

const businessProductCampaignSchema = new mongoose.Schema({
  windowKey: { type: String, required: true, unique: true, maxlength: 180 },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  windowStart: { type: Date, required: true },
  windowEnd: { type: Date, required: true },
  singleEventId: { type: String, default: null, maxlength: 128 },
  status: { type: String, enum: ['pending', 'processing', 'completed', 'dead'], default: 'pending', index: true },
  availableAt: { type: Date, required: true, index: true },
  cutoffAt: { type: Date, default: null },
  leaseToken: { type: String, default: null, maxlength: 128 },
  leaseUntil: { type: Date, default: null },
  attempts: { type: Number, default: 0, min: 0 },
  notifiedCount: { type: Number, default: 0, min: 0 },
  skippedCount: { type: Number, default: 0, min: 0 },
  lastError: { type: String, default: null, maxlength: 500 },
  completedAt: { type: Date, default: null },
}, { timestamps: true });

businessProductCampaignSchema.index({ status: 1, availableAt: 1, windowEnd: 1, leaseUntil: 1 });
businessProductCampaignSchema.index({ companyId: 1, windowStart: -1 });

module.exports = mongoose.model('BusinessProductCampaign', businessProductCampaignSchema);