const mongoose = require('mongoose');

const aiQualityScoreSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    entityType: { type: String, enum: ['summary', 'action', 'meeting', 'document', 'email_draft', 'workflow', 'rag_answer', 'copilot', 'search', 'memory', 'feedback', 'global'], required: true, index: true },
    entityId: { type: String, default: '', trim: true, maxlength: 120, index: true },
    periodDays: { type: Number, default: 30, min: 1, max: 365 },
    summaryPrecision: { type: Number, min: 0, max: 100, default: 0 },
    actionQuality: { type: Number, min: 0, max: 100, default: 0 },
    errorRate: { type: Number, min: 0, max: 100, default: 0 },
    refusalRate: { type: Number, min: 0, max: 100, default: 0 },
    humanCorrectionRate: { type: Number, min: 0, max: 100, default: 0 },
    overallScore: { type: Number, min: 0, max: 100, default: 0 },
    grade: { type: String, enum: ['excellent', 'good', 'medium', 'poor'], default: 'medium' },
    sampleSize: { type: Number, default: 0, min: 0 },
    details: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    evaluatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    evaluatedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

aiQualityScoreSchema.index({ companyId: 1, entityType: 1, evaluatedAt: -1 });

const AIQualityScore = mongoose.model('AIQualityScore', aiQualityScoreSchema);
module.exports = AIQualityScore;
