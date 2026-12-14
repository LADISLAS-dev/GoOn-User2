const mongoose = require('mongoose');

const featureFlagSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 80, index: true },
  label: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', trim: true, maxlength: 500 },
  enabled: { type: Boolean, default: false, index: true },
  rolloutPercent: { type: Number, default: 100, min: 0, max: 100 },
  audience: { type: String, enum: ['all', 'users', 'professionals', 'admins'], default: 'all' },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('FeatureFlag', featureFlagSchema);
