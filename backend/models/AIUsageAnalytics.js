const mongoose = require('mongoose');

const aiUsageAnalyticsSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    periodKey: { type: String, required: true, trim: true, maxlength: 20, index: true },
    date: { type: Date, default: Date.now, index: true },
    feature: { type: String, enum: ['rag', 'copilot', 'memory', 'workflow', 'quality', 'analytics', 'actions', 'search', 'security', 'other'], default: 'other', index: true },
    requests: { type: Number, default: 0, min: 0 },
    tokensInput: { type: Number, default: 0, min: 0 },
    tokensOutput: { type: Number, default: 0, min: 0 },
    costUsd: { type: Number, default: 0, min: 0 },
    timeSavedMinutes: { type: Number, default: 0, min: 0 },
    actionsProposed: { type: Number, default: 0, min: 0 },
    actionsAccepted: { type: Number, default: 0, min: 0 },
    errors: { type: Number, default: 0, min: 0 },
    activeUserIds: { type: [String], default: [] },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true, suppressReservedKeysWarning: true }
);

aiUsageAnalyticsSchema.index({ companyId: 1, periodKey: 1, feature: 1 }, { unique: true });

const AIUsageAnalytics = mongoose.model('AIUsageAnalytics', aiUsageAnalyticsSchema);
module.exports = AIUsageAnalytics;
