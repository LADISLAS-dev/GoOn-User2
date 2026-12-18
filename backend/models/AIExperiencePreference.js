const mongoose = require('mongoose');

const widgetPreferenceSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 60 },
    enabled: { type: Boolean, default: true },
    order: { type: Number, default: 0, min: 0, max: 100 },
    size: { type: String, enum: ['small', 'medium', 'large'], default: 'medium' },
  },
  { _id: false }
);

const aiExperiencePreferenceSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    widgets: { type: [widgetPreferenceSchema], default: [] },
    version: { type: Number, default: 1, min: 1 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

aiExperiencePreferenceSchema.index({ companyId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('AIExperiencePreference', aiExperiencePreferenceSchema);
