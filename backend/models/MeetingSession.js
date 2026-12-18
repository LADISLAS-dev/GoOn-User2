const mongoose = require('mongoose');

const meetingSessionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    appointmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment', default: null, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    title: { type: String, trim: true, maxlength: 160, default: '' },
    kind: {
      type: String,
      enum: ['in_person', 'call', 'online_goon', 'other'],
      default: 'in_person',
    },
    status: {
      type: String,
      enum: [
        'scheduled',
        'consent_pending',
        'recording',
        'running',
        'paused',
        'processing',
        'transcribing',
        'analyzing',
        'summarizing',
        'ready',
        'completed',
        'archived',
        'expired',
        'failed',
        'cancelled',
        'deleted',
      ],
      default: 'scheduled',
      index: true,
    },
    scheduledAt: { type: Date, default: null, index: true },
    startedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    pausedAt: { type: Date, default: null },
    pausedSec: { type: Number, default: 0, min: 0 },
    durationSec: { type: Number, default: 0, min: 0 },
    language: { type: String, default: 'fr', maxlength: 8 },
    objectives: { type: String, default: '', maxlength: 2000 },
    objectivesSource: {
      type: String,
      enum: ['', 'user', 'dictated', 'ai_suggested'],
      default: '',
    },
    retentionDays: { type: Number, default: 30, min: 0, max: 3650 },
    recordingRetentionDays: { type: Number, default: 30, min: 0, max: 3650 },
    providerPolicy: { type: String, default: 'default', maxlength: 60 },
    privacyProfileKey: {
      type: String,
      enum: ['', 'standard', 'medical', 'legal', 'financial', 'hr', 'government', 'custom'],
      default: '',
    },
    aiPrivacyMode: {
      type: String,
      enum: ['', 'local_only', 'private_cloud', 'approved_providers', 'standard'],
      default: '',
    },
    allowedAiProviders: { type: [{ type: String, trim: true, lowercase: true, maxlength: 40 }], default: [] },
    privacyCustomConfig: { type: mongoose.Schema.Types.Mixed, default: {} },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    previousStatus: { type: String, default: '', maxlength: 40 },
    traceId: { type: String, default: '', maxlength: 80, index: true },
    cancelledAt: { type: Date, default: null },
    retentionExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingSessionSchema.index({ companyId: 1, startedAt: -1 });
meetingSessionSchema.index({ companyId: 1, status: 1, startedAt: -1 });
meetingSessionSchema.index({ companyId: 1, scheduledAt: 1 });
meetingSessionSchema.index({ companyId: 1, customerId: 1, createdAt: -1 });
meetingSessionSchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('MeetingSession', meetingSessionSchema);
