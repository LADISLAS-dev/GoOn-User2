const mongoose = require('mongoose');

const privacyProfileSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null, index: true },
    scopeKey: { type: String, required: true, unique: true, index: true, maxlength: 120 },
    profileKey: {
      type: String,
      enum: ['standard', 'medical', 'legal', 'financial', 'hr', 'government', 'custom'],
      default: 'standard',
    },
    // '' on a meeting override means "inherit from company policy".
    aiMode: {
      type: String,
      enum: ['', 'local_only', 'private_cloud', 'approved_providers', 'standard'],
      default: '',
    },
    allowedAiProviders: { type: [{ type: String, trim: true, lowercase: true, maxlength: 40 }], default: [] },
    customConfig: { type: mongoose.Schema.Types.Mixed, default: {} },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

privacyProfileSchema.index({ companyId: 1, profileKey: 1 });
privacyProfileSchema.index({ companyId: 1, meetingId: 1 });

module.exports = mongoose.model('PrivacyProfile', privacyProfileSchema);
