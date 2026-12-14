const mongoose = require('mongoose');

const stepSchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true, maxlength: 32 },
  status: { type: String, enum: ['pending', 'completed', 'skipped'], default: 'pending' },
  completedAt: { type: Date, default: null },
}, { _id: false });

const merchantOnboardingSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, unique: true, index: true },
  version: { type: Number, default: 1 },
  steps: { type: [stepSchema], default: [] },
  checklist: { type: [mongoose.Schema.Types.Mixed], default: [] },
  completedAt: { type: Date, default: null },
  skippedAllAt: { type: Date, default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('MerchantOnboarding', merchantOnboardingSchema);
