'use strict';

const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  moduleKey: { type: String, required: true, maxlength: 60, index: true },
  action: { type: String, required: true, maxlength: 80, index: true },
  actorType: { type: String, enum: ['user', 'merchant', 'admin', 'system'], default: 'system' },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  inputSummary: { type: String, default: '', maxlength: 300 },
  outputSummary: { type: String, default: '', maxlength: 300 },
  explanation: { type: String, default: '', maxlength: 600 },
  durationMs: { type: Number, default: 0, min: 0 },
}, { timestamps: { createdAt: true, updatedAt: false } });

schema.index({ createdAt: -1 });
schema.index({ companyId: 1, createdAt: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });

module.exports = mongoose.model('AIHistory', schema);
