const mongoose = require('mongoose');

const aiFeedbackSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    entityType: { type: String, enum: ['summary', 'action', 'meeting', 'document', 'email_draft', 'workflow', 'rag_answer', 'copilot', 'search', 'memory', 'feedback'], default: 'feedback', index: true },
    entityId: { type: String, default: '', trim: true, maxlength: 120, index: true },
    actionType: { type: String, default: '', trim: true, maxlength: 60 },
    verdict: { type: String, enum: ['accepted', 'rejected', 'corrected', 'helpful', 'not_helpful', 'neutral'], default: 'neutral', index: true },
    rating: { type: Number, min: 1, max: 5, default: null },
    reason: { type: String, default: '', trim: true, maxlength: 500 },
    correction: { type: String, default: '', trim: true, maxlength: 4000 },
    signals: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    learned: { type: Boolean, default: false },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true }
);

aiFeedbackSchema.index({ companyId: 1, entityType: 1, createdAt: -1 });
aiFeedbackSchema.index({ companyId: 1, verdict: 1, createdAt: -1 });

const AIFeedback = mongoose.model('AIFeedback', aiFeedbackSchema);
module.exports = AIFeedback;
