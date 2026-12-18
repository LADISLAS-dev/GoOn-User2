const mongoose = require('mongoose');

const meetingRecordingSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', required: true, index: true },
    storageProvider: {
      type: String,
      enum: ['s3', 'r2', 'gcs', 'local'],
      default: 's3',
      index: true,
    },
    storageKey: { type: String, default: '', trim: true, maxlength: 500 },
    fileType: { type: String, enum: ['audio', 'video', 'other'], default: 'audio' },
    mimeType: { type: String, default: 'audio/webm', trim: true, maxlength: 120 },
    size: { type: Number, default: 0, min: 0 },
    duration: { type: Number, default: 0, min: 0 },
    encryptionVersion: { type: Number, default: null, min: 1 },
    status: {
      type: String,
      enum: ['pending', 'uploading', 'uploaded', 'processing', 'completed', 'failed', 'deleted'],
      default: 'pending',
      index: true,
    },
    error: { type: String, default: '', maxlength: 500 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    startedUploadAt: { type: Date, default: null },
    uploadedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    storageCleanupStatus: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: null,
      index: true,
    },
    storageCleanupAttempts: { type: Number, default: 0, min: 0 },
    storageCleanupLastError: { type: String, default: '', maxlength: 500 },
    storageCleanupQueuedAt: { type: Date, default: null },
    storageCleanupStartedAt: { type: Date, default: null },
    storageCleanedAt: { type: Date, default: null },
    storageCleanupNextAttemptAt: { type: Date, default: null },
    retentionExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingRecordingSchema.index({ companyId: 1, meetingId: 1, status: 1 });
meetingRecordingSchema.index({ companyId: 1, storageProvider: 1, storageKey: 1 });
meetingRecordingSchema.index({ status: 1, storageCleanupStatus: 1, storageCleanupNextAttemptAt: 1 });
meetingRecordingSchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('MeetingRecording', meetingRecordingSchema);
