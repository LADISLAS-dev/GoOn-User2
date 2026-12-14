'use strict';

const mongoose = require('mongoose');

const METRICS = ['revenue', 'footfall', 'reward_usage', 'churn_risk', 'growth'];

const pointSchema = new mongoose.Schema({
  day: { type: String, required: true, maxlength: 10 },
  value: { type: Number, required: true },
  low: { type: Number, default: null },
  high: { type: Number, default: null },
}, { _id: false });

const schema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  metric: { type: String, enum: METRICS, required: true, index: true },
  horizonDays: { type: Number, required: true, min: 1, max: 90 },
  points: { type: [pointSchema], default: [] },
  confidence: { type: Number, default: 0, min: 0, max: 1 },
  factors: { type: [String], default: [] },
  method: { type: String, default: 'moving_average_weekday', maxlength: 80 },
  computedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

schema.index({ companyId: 1, metric: 1, horizonDays: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AIForecast', schema);
module.exports.METRICS = METRICS;
