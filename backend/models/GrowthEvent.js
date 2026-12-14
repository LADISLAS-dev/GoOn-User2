const mongoose = require('mongoose');

const growthEventSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  audience: { type: String, enum: ['user', 'merchant', 'admin', 'system'], default: 'system', index: true },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  occurredAt: { type: Date, default: Date.now },
}, { timestamps: true });

growthEventSchema.index({ name: 1, occurredAt: -1 });
growthEventSchema.index({ occurredAt: -1 });
growthEventSchema.index({ occurredAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

module.exports = mongoose.model('GrowthEvent', growthEventSchema);
