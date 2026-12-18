const mongoose = require('mongoose');

const meetingSpeakerSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', required: true, index: true },
    speakerId: { type: String, required: true, trim: true, maxlength: 80 },
    displayName: { type: String, default: '', trim: true, maxlength: 160 },
    type: {
      type: String,
      enum: ['unknown', 'participant', 'customer', 'employee', 'assistant'],
      default: 'unknown',
      index: true,
    },
    confidence: { type: Number, default: null, min: 0, max: 1 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    participantKey: { type: String, default: '', trim: true, maxlength: 40 },
    participantId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingParticipant', default: null },
  },
  { timestamps: true }
);

meetingSpeakerSchema.index({ meetingId: 1, speakerId: 1 }, { unique: true });
meetingSpeakerSchema.index({ companyId: 1, meetingId: 1, createdAt: 1 });
meetingSpeakerSchema.index({ companyId: 1, type: 1 });

module.exports = mongoose.model('MeetingSpeaker', meetingSpeakerSchema);
