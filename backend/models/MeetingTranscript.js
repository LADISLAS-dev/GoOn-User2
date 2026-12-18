const mongoose = require('mongoose');

const meetingTranscriptSegmentSchema = new mongoose.Schema(
  {
    speakerId: { type: String, default: '', trim: true, maxlength: 80 },
    startTime: { type: Number, required: true, min: 0 },
    endTime: { type: Number, required: true, min: 0 },
    text: { type: String, required: true, trim: true, maxlength: 10000 },
    confidence: { type: Number, default: null, min: 0, max: 1 },
    encrypted: { type: Boolean, default: false },
  },
  { _id: true }
);

const meetingTranscriptSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', required: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: 'pending',
      index: true,
    },
    language: { type: String, default: 'fr', trim: true, maxlength: 5 },
    provider: { type: String, default: '', trim: true, maxlength: 60 },
    duration: { type: Number, default: 0, min: 0 },
    processingTime: { type: Number, default: 0, min: 0 },
    recordingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingRecording', default: null, index: true },
    speakerMapping: { type: mongoose.Schema.Types.Mixed, default: {} },
    processingMetadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    segments: { type: [meetingTranscriptSegmentSchema], default: [] },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    errorMessage: { type: String, default: '', maxlength: 500 },
    failedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    retentionExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingTranscriptSchema.index({ meetingId: 1 }, { unique: true });
meetingTranscriptSchema.index({ companyId: 1, meetingId: 1 });
meetingTranscriptSchema.index({ companyId: 1, status: 1, createdAt: -1 });
meetingTranscriptSchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('MeetingTranscript', meetingTranscriptSchema);
