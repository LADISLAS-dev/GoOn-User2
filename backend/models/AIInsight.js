'use strict';

const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  moduleKey: { type: String, required: true, maxlength: 60, index: true },
  kind: { type: String, default: 'insight', maxlength: 40, index: true },
  key: { type: String, default: '', maxlength: 80 },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  body: { type: String, required: true, trim: true, maxlength: 600 },
  severity: { type: String, enum: ['info', 'positive', 'warning', 'critical'], default: 'info' },
  metric: { type: String, default: '', maxlength: 60 },
  value: { type: Number, default: 0 },
  confidence: { type: Number, default: 0, min: 0, max: 1 },
  dataSources: { type: [String], default: [] },
  explanation: { type: String, default: '', trim: true, maxlength: 600 },
  computedAt: { type: Date, required: true, index: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

schema.index({ companyId: 1, moduleKey: 1, computedAt: -1 });
schema.index({ companyId: 1, kind: 1, computedAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AIInsight', schema);
