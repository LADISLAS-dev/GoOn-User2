const mongoose = require('mongoose');

const BRIEF_KINDS = ['morning_brief', 'evening_reflection', 'meeting_report'];

const dailyPersonalBriefSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    kind: { type: String, enum: BRIEF_KINDS, default: 'morning_brief', index: true },
    referenceId: { type: String, default: '', trim: true, maxlength: 160 },
    dateKey: { type: String, default: '', trim: true, maxlength: 20, index: true },
    title: { type: String, default: '', trim: true, maxlength: 200 },
    summary: { type: String, default: '', trim: true, maxlength: 4000 },
    data: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    generatedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

dailyPersonalBriefSchema.index({ userId: 1, kind: 1, referenceId: 1 }, { unique: true });

module.exports = mongoose.model('DailyPersonalBrief', dailyPersonalBriefSchema);
module.exports.BRIEF_KINDS = BRIEF_KINDS;
