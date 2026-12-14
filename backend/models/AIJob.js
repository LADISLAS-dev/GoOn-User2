'use strict';

const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  jobKey: { type: String, required: true, maxlength: 160, index: true },
  moduleKey: { type: String, required: true, maxlength: 60, index: true },
  status: { type: String, enum: ['queued', 'running', 'completed', 'failed'], default: 'queued', index: true },
  attempts: { type: Number, default: 0, min: 0 },
  startedAt: { type: Date, default: null },
  finishedAt: { type: Date, default: null },
  durationMs: { type: Number, default: 0, min: 0 },
  error: { type: String, default: '', maxlength: 500 },
  resultSummary: { type: mongoose.Schema.Types.Mixed, default: {} },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

schema.index({ moduleKey: 1, createdAt: -1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('AIJob', schema);
