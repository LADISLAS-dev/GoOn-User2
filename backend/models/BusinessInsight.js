const mongoose = require('mongoose');

const businessInsightSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    category: { type: String, enum: ['risk', 'opportunity', 'revenue', 'client', 'operation', 'trend'], default: 'trend', index: true },
    severity: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium', index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    summary: { type: String, default: '', trim: true, maxlength: 2000 },
    recommendation: { type: String, default: '', trim: true, maxlength: 2000 },
    confidence: { type: Number, min: 0, max: 1, default: 0.7 },
    evidence: { type: [String], default: [] },
    sourceRefs: { type: [mongoose.Schema.Types.Mixed], default: [] },
    generatedBy: { type: String, default: 'aiBusinessAnalytics', trim: true, maxlength: 60 },
    status: { type: String, enum: ['new', 'acknowledged', 'dismissed', 'converted'], default: 'new', index: true },
    fingerprint: { type: String, default: '', trim: true, maxlength: 120 },
    expiresAt: { type: Date, default: null, index: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true }
);

businessInsightSchema.index({ companyId: 1, status: 1, createdAt: -1 });
businessInsightSchema.index({ companyId: 1, fingerprint: 1 });

const BusinessInsight = mongoose.model('BusinessInsight', businessInsightSchema);
module.exports = BusinessInsight;
