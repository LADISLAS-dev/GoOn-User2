'use strict';

const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  type: { type: String, required: true, maxlength: 80, index: true },
  moduleKey: { type: String, default: '', maxlength: 60, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: { createdAt: true, updatedAt: false } });

schema.index({ createdAt: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('AIEvent', schema);
