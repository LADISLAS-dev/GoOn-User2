const mongoose = require('mongoose');

const personalCoachReportSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    periodType: { type: String, enum: ['week', 'month'], default: 'month', index: true },
    periodKey: { type: String, required: true, trim: true, maxlength: 30, index: true },
    summary: { type: String, default: '', trim: true, maxlength: 4000 },
    metrics: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    strengths: { type: [String], default: [] },
    improvements: { type: [String], default: [] },
    recommendations: { type: [mongoose.Schema.Types.Mixed], default: [] },
    comparisons: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    generatedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

personalCoachReportSchema.index({ userId: 1, periodType: 1, periodKey: 1 }, { unique: true });

module.exports = mongoose.model('PersonalCoachReport', personalCoachReportSchema);
