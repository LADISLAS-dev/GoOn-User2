const mongoose = require('mongoose');

const meetingConsentSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    participantKey: { type: String, default: '', trim: true, maxlength: 40 },
    participantName: { type: String, default: '', trim: true, maxlength: 160 },
    consentVersion: { type: String, required: true, trim: true, maxlength: 20 },
    consentTextHash: { type: String, required: true, maxlength: 64 },
    method: {
      type: String,
      enum: ['explicit_confirmation', 'verbal_on_recording', 'written'],
      default: 'explicit_confirmation',
    },
    grantedAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    ipHash: { type: String, default: '', maxlength: 64 },
    deviceInfo: { type: String, default: '', maxlength: 200 },
    retentionExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingConsentSchema.index({ meetingId: 1, participantKey: 1, grantedAt: -1 });
meetingConsentSchema.index({ companyId: 1, meetingId: 1, revokedAt: 1 });
meetingConsentSchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('MeetingConsent', meetingConsentSchema);
