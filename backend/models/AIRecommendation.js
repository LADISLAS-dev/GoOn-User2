'use strict';

const mongoose = require('mongoose');

const KINDS = ['business', 'reward', 'promotion', 'product', 'event', 'service', 'restaurant', 'merchant', 'trend'];
const TARGET_TYPES = ['company', 'reward', 'promotion', 'product', 'event', 'service', 'merchant', 'trend'];

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  moduleKey: { type: String, default: 'user_recommendations', maxlength: 60 },
  kind: { type: String, enum: KINDS, required: true, index: true },
  targetType: { type: String, enum: TARGET_TYPES, required: true },
  targetId: { type: String, required: true, maxlength: 80 },
  title: { type: String, required: true, trim: true, maxlength: 140 },
  subtitle: { type: String, default: '', trim: true, maxlength: 220 },
  reason: { type: String, required: true, trim: true, maxlength: 400 },
  dataSources: { type: [String], default: [] },
  score: { type: Number, default: 0, min: 0, max: 100 },
  confidence: { type: Number, default: 0, min: 0, max: 1 },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  computedAt: { type: Date, required: true, index: true },
  expiresAt: { type: Date, required: true },
  hiddenAt: { type: Date, default: null, index: true },
  clickedAt: { type: Date, default: null },
  acceptedAt: { type: Date, default: null },
}, { timestamps: true });

schema.index({ userId: 1, kind: 1, targetType: 1, targetId: 1 }, { unique: true });
schema.index({ userId: 1, hiddenAt: 1, expiresAt: 1, score: -1 });
schema.index({ moduleKey: 1, computedAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AIRecommendation', schema);
module.exports.KINDS = KINDS;
module.exports.TARGET_TYPES = TARGET_TYPES;
