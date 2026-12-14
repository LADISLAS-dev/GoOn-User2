const mongoose = require('mongoose');

const OBJECTIVE_TYPES = [
  'orders', 'reviews', 'visits', 'rewards_used', 'categories', 'follows',
  'referrals', 'profile_complete', 'badges', 'missions',
];
const PERIODS = ['daily', 'weekly', 'monthly', 'seasonal'];

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, default: '', maxlength: 300 },
  icon: { type: String, default: '🎯', maxlength: 16 },
  period: { type: String, enum: PERIODS, required: true },
  objective: {
    type: { type: String, enum: OBJECTIVE_TYPES, required: true },
    target: { type: Number, required: true, min: 1, max: 10000 },
  },
  rewardPoints: { type: Number, required: true, min: 1, max: 10000 },
  seasonKey: { type: String, default: '', maxlength: 40 },
  startsAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  active: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0 },
}, { timestamps: true });

schema.index({ active: 1, period: 1, sortOrder: 1 });

module.exports = mongoose.model('GamificationMission', schema);
module.exports.OBJECTIVE_TYPES = OBJECTIVE_TYPES;
module.exports.PERIODS = PERIODS;
