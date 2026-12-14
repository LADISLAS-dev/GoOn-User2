const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  availablePoints: { type: Number, default: 0, min: 0 },
  lifetimeEarnedPoints: { type: Number, default: 0, min: 0 },
  lifetimeSpentPoints: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

module.exports = mongoose.model('GoOnRewardsAccount', schema);
