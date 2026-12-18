const mongoose = require('mongoose');

const meetingJobLogSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    message: { type: String, required: true, maxlength: 300 },
  },
  { _id: false }
);

const meetingJobSchema = new mongoose.Schema(
  {
    jobKey: { type: String, default: '', trim: true, maxlength: 160, index: true },
    type: {
      type: String,
      enum: [
        'TRANSCRIPTION',
        'SPEAKER_ANALYSIS',
        'SUMMARY_GENERATION',
        'TASK_EXTRACTION',
        'ACTION_EXTRACTION',
        'DECISION_EXTRACTION',
        'RISK_ANALYSIS',
        'OPPORTUNITY_ANALYSIS',
        'CRM_UPDATE',
        'MEETING_COACH',
        'AI_ANALYSIS',
        'MEMORY_UPDATE',
        'NOTIFICATION',
      ],
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['queued', 'processing', 'completed', 'failed', 'retrying'],
      default: 'queued',
      index: true,
    },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null, index: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    result: { type: mongoose.Schema.Types.Mixed, default: {} },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 3, min: 1, max: 10 },
    runAt: { type: Date, default: Date.now, index: true },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    durationMs: { type: Number, default: 0, min: 0 },
    error: { type: String, default: '', maxlength: 500 },
    errorCode: { type: String, default: '', maxlength: 80 },
    logs: { type: [meetingJobLogSchema], default: [] },
  },
  { timestamps: true }
);

meetingJobSchema.index({ status: 1, runAt: 1 });
meetingJobSchema.index({ meetingId: 1, type: 1, createdAt: -1 });
meetingJobSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });

module.exports = mongoose.model('MeetingJob', meetingJobSchema);
