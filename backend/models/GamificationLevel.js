const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  icon: { type: String, default: '🌱', maxlength: 16 },
  color: { type: String, default: '#6b7280', maxlength: 20 },
  rank: { type: Number, required: true, min: 1, unique: true },
  threshold: { type: Number, required: true, min: 0 },
  benefits: { type: [String], default: [] },
  active: { type: Boolean, default: true },
}, { timestamps: true });

module.exports = mongoose.model('GamificationLevel', schema);
