const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, default: '', maxlength: 300 },
  icon: { type: String, default: '🔥', maxlength: 16 },
  threshold: { type: Number, required: true, min: 1, max: 3650 },
  points: { type: Number, required: true, min: 1, max: 10000 },
  active: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0 },
}, { timestamps: true });

schema.index({ active: 1, threshold: 1 });

module.exports = mongoose.model('GamificationBonus', schema);
