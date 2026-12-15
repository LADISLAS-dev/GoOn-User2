const mongoose = require('mongoose');

const stepSchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true, maxlength: 32 },
  status: { type: String, enum: ['pending', 'completed', 'skipped'], default: 'pending' },
  completedAt: { type: Date, default: null },
}, { _id: false });

const growthOnboardingSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  version: { type: Number, default: 1 },
  interests: { type: [String], default: [] },
  favoriteCategories: { type: [String], default: [] },
  hiddenCategories: { type: [String], default: [] },
  locationPermission: { type: String, enum: ['unknown', 'granted', 'denied', 'skipped'], default: 'unknown' },
  notificationsPermission: { type: String, enum: ['unknown', 'granted', 'denied', 'skipped'], default: 'unknown' },
  profileImported: { type: Boolean, default: false },
  steps: { type: [stepSchema], default: [] },
  tutorialCompletedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  skippedAllAt: { type: Date, default: null },
  lastStep: { type: String, default: '', trim: true, maxlength: 32 },
}, { timestamps: true });

module.exports = mongoose.model('GrowthOnboarding', growthOnboardingSchema);
