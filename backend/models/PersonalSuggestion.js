const mongoose = require('mongoose');

const SUGGESTION_TYPES = ['reminder', 'follow_up', 'email_draft', 'preparation', 'improvement', 'learning'];
const SUGGESTION_STATUSES = ['pending', 'approved', 'rejected', 'applied', 'failed'];

const personalSuggestionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    type: { type: String, enum: SUGGESTION_TYPES, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    rationale: { type: String, default: '', trim: true, maxlength: 1000 },
    payload: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    status: { type: String, enum: SUGGESTION_STATUSES, default: 'pending', index: true },
    sourceType: { type: String, default: 'assistant', trim: true, maxlength: 60 },
    sourceId: { type: String, default: '', trim: true, maxlength: 120 },
    dueAt: { type: Date, default: null, index: true },
    approvedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    appliedAt: { type: Date, default: null },
    actionResult: { type: mongoose.Schema.Types.Mixed, default: null },
    expiresAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

personalSuggestionSchema.index({ userId: 1, status: 1, createdAt: -1 });
personalSuggestionSchema.index({ userId: 1, status: 1, dueAt: 1 });

module.exports = mongoose.model('PersonalSuggestion', personalSuggestionSchema);
module.exports.SUGGESTION_TYPES = SUGGESTION_TYPES;
module.exports.SUGGESTION_STATUSES = SUGGESTION_STATUSES;
