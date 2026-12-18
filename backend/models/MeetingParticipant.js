const mongoose = require('mongoose');

const meetingParticipantSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', required: true, index: true },
    participantKey: { type: String, required: true, trim: true, maxlength: 40 },
    name: { type: String, default: '', trim: true, maxlength: 160 },
    email: { type: String, default: '', trim: true, lowercase: true, maxlength: 254 },
    role: { type: String, enum: ['host', 'guest', 'team', 'customer'], default: 'guest' },
    speakerKey: { type: String, default: '', trim: true, maxlength: 40 },
    consentStatus: {
      type: String,
      enum: ['pending', 'granted', 'revoked', 'not_required'],
      default: 'pending',
      index: true,
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

meetingParticipantSchema.index({ meetingId: 1, participantKey: 1 }, { unique: true });
meetingParticipantSchema.index({ companyId: 1, meetingId: 1 });

module.exports = mongoose.model('MeetingParticipant', meetingParticipantSchema);
