const mongoose = require('mongoose');

const meetingFileSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', required: true, index: true },
    type: {
      type: String,
      enum: ['audio', 'video', 'transcript', 'summary_pdf', 'document', 'image', 'other'],
      default: 'other',
      index: true,
    },
    storageProvider: {
      type: String,
      enum: ['s3', 'r2', 'gcs', 'cloudinary', 'local'],
      default: 's3',
    },
    bucket: { type: String, default: '', trim: true, maxlength: 120 },
    objectKey: { type: String, default: '', trim: true, maxlength: 500 },
    url: { type: String, default: '', trim: true, maxlength: 1000 },
    mimeType: { type: String, default: '', trim: true, maxlength: 120 },
    size: { type: Number, default: 0, min: 0 },
    durationSec: { type: Number, default: 0, min: 0 },
    checksum: { type: String, default: '', trim: true, maxlength: 128 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    deletedAt: { type: Date, default: null },
    retentionExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingFileSchema.index({ companyId: 1, meetingId: 1, type: 1 });
meetingFileSchema.index({ meetingId: 1, createdAt: -1 });
meetingFileSchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('MeetingFile', meetingFileSchema);
