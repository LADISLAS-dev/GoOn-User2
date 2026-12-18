const mongoose = require('mongoose');

const meetingAIMetricsSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    periodType: { type: String, enum: ['day', 'month'], default: 'day' },
    periodKey: { type: String, required: true, maxlength: 10 },
    requestsTotal: { type: Number, default: 0, min: 0 },
    requestsSucceeded: { type: Number, default: 0, min: 0 },
    requestsFailed: { type: Number, default: 0, min: 0 },
    providerErrors: { type: Number, default: 0, min: 0 },
    transcriptionCount: { type: Number, default: 0, min: 0 },
    transcriptionTotalMs: { type: Number, default: 0, min: 0 },
    summaryCount: { type: Number, default: 0, min: 0 },
    summaryTotalMs: { type: Number, default: 0, min: 0 },
    analysisCount: { type: Number, default: 0, min: 0 },
    analysisTotalMs: { type: Number, default: 0, min: 0 },
    latencyMsTotal: { type: Number, default: 0, min: 0 },
    latencySamples: { type: Number, default: 0, min: 0 },
    dailyCostUsd: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

meetingAIMetricsSchema.index({ companyId: 1, periodType: 1, periodKey: 1 }, { unique: true });
meetingAIMetricsSchema.index({ periodKey: -1 });

module.exports = mongoose.model('MeetingAIMetrics', meetingAIMetricsSchema);
