const mongoose = require('mongoose');

const meetingSettingsSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, unique: true, index: true },
    suggestionsEnabled: { type: Boolean, default: true },
    coachEnabled: { type: Boolean, default: true },
    automationEnabled: { type: Boolean, default: false },
    crmAutoApply: { type: Boolean, default: false },
    retentionDays: { type: Number, default: 30, min: 0, max: 3650 },
    recordingRetentionDays: { type: Number, default: 30, min: 0, max: 3650 },
    providerPolicy: { type: String, default: 'default', trim: true, maxlength: 60 },
    provider: { type: String, default: '', trim: true, lowercase: true, maxlength: 40 },
    model: { type: String, default: '', trim: true, maxlength: 80 },
    fallbackProvider: { type: String, default: '', trim: true, lowercase: true, maxlength: 40 },
    fallbackModel: { type: String, default: '', trim: true, maxlength: 80 },
    temperature: { type: Number, default: 0.3, min: 0, max: 2 },
    maxTokens: { type: Number, default: 1200, min: 64, max: 32000 },
    language: { type: String, default: '', trim: true, lowercase: true, maxlength: 8 },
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
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('MeetingSettings', meetingSettingsSchema);
