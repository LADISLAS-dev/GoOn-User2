const mongoose = require('mongoose');

const meetingAIRequestLogSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    provider: { type: String, required: true, trim: true, maxlength: 60, index: true },
    model: { type: String, default: '', trim: true, maxlength: 80 },
    operation: { type: String, required: true, trim: true, maxlength: 60, index: true },
    tokensInput: { type: Number, default: 0, min: 0 },
    tokensOutput: { type: Number, default: 0, min: 0 },
    duration: { type: Number, default: 0, min: 0 },
    cost: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['success', 'failed', 'blocked'], default: 'success', index: true },
    error: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: true }
);

meetingAIRequestLogSchema.index({ companyId: 1, createdAt: -1 });
meetingAIRequestLogSchema.index({ provider: 1, createdAt: -1 });
meetingAIRequestLogSchema.index({ companyId: 1, userId: 1, createdAt: -1 });
meetingAIRequestLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });

module.exports = mongoose.model('MeetingAIRequestLog', meetingAIRequestLogSchema);
