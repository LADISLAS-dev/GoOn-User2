const mongoose = require('mongoose');

const INSIGHT_CATEGORIES = ['topic', 'emotion', 'objection', 'decision', 'commitment', 'open_question', 'promised_task', 'opportunity', 'risk'];
const INSIGHT_IMPORTANCE = ['low', 'medium', 'high', 'critical'];

const liveMeetingInsightSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    appointmentId: { type: String, default: '', trim: true, maxlength: 120, index: true },
    meetingSessionId: { type: String, default: '', trim: true, maxlength: 120 },
    timestamp: { type: Date, default: Date.now, index: true },
    speaker: { type: String, default: '', trim: true, maxlength: 80 },
    category: { type: String, enum: INSIGHT_CATEGORIES, default: 'topic', index: true },
    importance: { type: String, enum: INSIGHT_IMPORTANCE, default: 'medium', index: true },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    excerpt: { type: String, default: '', trim: true, maxlength: 300 },
    suggestion: { type: String, default: '', trim: true, maxlength: 500 },
    consentGranted: { type: Boolean, default: false },
    source: { type: String, default: 'live', trim: true, maxlength: 40 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true }
);

liveMeetingInsightSchema.index({ userId: 1, appointmentId: 1, timestamp: -1 });

module.exports = mongoose.model('LiveMeetingInsight', liveMeetingInsightSchema);
module.exports.INSIGHT_CATEGORIES = INSIGHT_CATEGORIES;
module.exports.INSIGHT_IMPORTANCE = INSIGHT_IMPORTANCE;
