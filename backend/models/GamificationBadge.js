const mongoose = require('mongoose');

const CONDITION_TYPES = [
  'orders', 'reviews', 'visits', 'rewards_used', 'categories', 'follows',
  'referrals', 'streak_days', 'missions', 'profile_complete',
];

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  description: { type: String, default: '', maxlength: 300 },
  icon: { type: String, default: '🏅', maxlength: 16 },
  rarity: { type: String, enum: ['common', 'rare', 'epic', 'legendary'], default: 'common' },
  condition: {
    type: { type: String, enum: CONDITION_TYPES, required: true },
    target: { type: Number, required: true, min: 1 },
  },
  pointsReward: { type: Number, default: 0, min: 0, max: 10000 },
  active: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0 },
}, { timestamps: true });

schema.index({ active: 1, sortOrder: 1 });

module.exports = mongoose.model('GamificationBadge', schema);
module.exports.CONDITION_TYPES = CONDITION_TYPES;
