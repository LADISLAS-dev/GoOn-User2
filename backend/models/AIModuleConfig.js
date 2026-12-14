'use strict';

const mongoose = require('mongoose');

const MODULE_KEYS = [
  'user_recommendations',
  'merchant_assistant',
  'campaign_generator',
  'analytics_forecast',
  'gamification_suggestions',
];

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, enum: MODULE_KEYS },
  label: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, default: '', trim: true, maxlength: 240 },
  enabled: { type: Boolean, default: true, index: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('AIModuleConfig', schema);
module.exports.MODULE_KEYS = MODULE_KEYS;
