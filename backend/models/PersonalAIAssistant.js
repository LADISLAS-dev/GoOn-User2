const mongoose = require('mongoose');

const PRIVACY_MODES = ['private', 'company', 'shared'];

const personalAIAssistantSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    name: { type: String, default: 'GoOn Assistant', trim: true, maxlength: 60 },
    personality: { type: String, default: 'supportive', trim: true, maxlength: 40 },
    language: { type: String, default: 'fr', enum: ['fr', 'en', 'es', 'pt'], index: true },
    communicationStyle: { type: String, default: 'concise', trim: true, maxlength: 40 },
    goals: { type: [{ type: String, trim: true, maxlength: 160 }], default: [] },
    preferences: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    active: { type: Boolean, default: true, index: true },
    privacyMode: { type: String, enum: PRIVACY_MODES, default: 'private', index: true },
    permissions: {
      allowMeetingListening: { type: Boolean, default: false },
      allowPersonalMemory: { type: Boolean, default: true },
      allowAiAnalysis: { type: Boolean, default: true },
    },
    lastDataDeletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

personalAIAssistantSchema.statics.PRIVACY_MODES = PRIVACY_MODES;

module.exports = mongoose.model('PersonalAIAssistant', personalAIAssistantSchema);
module.exports.PRIVACY_MODES = PRIVACY_MODES;
