const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, default: '', maxlength: 300 },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  active: { type: Boolean, default: true },
  rewardMultiplier: { type: Number, default: 1, min: 1, max: 5 },
}, { timestamps: true });

schema.index({ active: 1, startsAt: 1, endsAt: 1 });

module.exports = mongoose.model('GamificationSeason', schema);
