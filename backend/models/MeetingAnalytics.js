const mongoose = require('mongoose');

const meetingAnalyticsSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    periodType: { type: String, enum: ['day', 'month'], default: 'month' },
    periodKey: { type: String, required: true, maxlength: 10 },
    plan: { type: String, enum: ['free', 'pro', 'business', 'enterprise'], default: 'free' },
    meetingsCount: { type: Number, default: 0, min: 0 },
    totalDurationSec: { type: Number, default: 0, min: 0 },
    aiMinutesUsed: { type: Number, default: 0, min: 0 },
    tokensInput: { type: Number, default: 0, min: 0 },
    tokensOutput: { type: Number, default: 0, min: 0 },
    aiCostUsd: { type: Number, default: 0, min: 0 },
    errorsCount: { type: Number, default: 0, min: 0 },
    latencyMsTotal: { type: Number, default: 0, min: 0 },
    latencySamples: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

meetingAnalyticsSchema.index({ companyId: 1, periodType: 1, periodKey: 1 }, { unique: true });
meetingAnalyticsSchema.index({ companyId: 1, periodKey: -1 });

module.exports = mongoose.model('MeetingAnalytics', meetingAnalyticsSchema);
