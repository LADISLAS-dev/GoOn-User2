const mongoose = require('mongoose');

const SCOPES = ['personal', 'city', 'neighborhood', 'merchant', 'friends'];
const OBJECTIVE_TYPES = ['visits', 'new_businesses', 'reviews'];

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, default: '', maxlength: 300 },
  icon: { type: String, default: '🏆', maxlength: 16 },
  scope: { type: String, enum: SCOPES, default: 'personal' },
  objectiveType: { type: String, enum: OBJECTIVE_TYPES, required: true },
  target: { type: Number, required: true, min: 1, max: 10000 },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
  city: { type: String, default: '', trim: true, maxlength: 100 },
  neighborhood: { type: String, default: '', trim: true, maxlength: 100 },
  startsAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  rewardPoints: { type: Number, required: true, min: 1, max: 10000 },
  active: { type: Boolean, default: true },
}, { timestamps: true });

schema.index({ active: 1, startsAt: 1, expiresAt: 1 });
schema.index({ companyId: 1, active: 1 });

module.exports = mongoose.model('GamificationChallenge', schema);
