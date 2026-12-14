const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', trim: true, maxlength: 1000 },
  pointsCost: { type: Number, required: true, min: 1, max: 10000000 },
  quantityLimit: { type: Number, default: null, min: 1, max: 1000000 },
  reservedQuantity: { type: Number, default: 0, min: 0 },
  redeemedQuantity: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['draft', 'active', 'archived'], default: 'draft', index: true },
  startsAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  conditions: { type: String, default: '', trim: true, maxlength: 500 },
}, { timestamps: true });

schema.index({ companyId: 1, status: 1, startsAt: 1, expiresAt: 1 });

module.exports = mongoose.model('GoOnRewardOffer', schema);
