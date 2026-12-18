const mongoose = require('mongoose');

const meetingFeatureFlagSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 60, index: true },
    scope: { type: String, enum: ['global', 'company', 'user'], default: 'global', index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    enabled: { type: Boolean, default: false },
    beta: { type: Boolean, default: false },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

meetingFeatureFlagSchema.index({ key: 1, scope: 1, companyId: 1, userId: 1 }, { unique: true });
meetingFeatureFlagSchema.index({ scope: 1, companyId: 1, userId: 1, updatedAt: -1 });

module.exports = mongoose.model('MeetingFeatureFlag', meetingFeatureFlagSchema);
