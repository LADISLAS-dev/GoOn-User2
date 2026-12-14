const mongoose = require('mongoose');

const updateSchema = new mongoose.Schema({
  status: { type: String, enum: ['pending', 'in_review', 'resolved', 'rejected'], required: true },
  message: { type: String, default: '', maxlength: 300 },
  at: { type: Date, required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { _id: false });

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  sourceType: { type: String, enum: ['order', 'appointment'], required: true },
  sourceId: { type: String, required: true, maxlength: 64 },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
  reference: { type: String, default: '', maxlength: 128 },
  amountMinor: { type: Number, default: null, min: 0 },
  currency: { type: String, default: '', maxlength: 8 },
  status: { type: String, enum: ['pending', 'in_review', 'resolved', 'rejected'], default: 'pending', index: true },
  outcome: { type: String, enum: ['points_added', 'no_anomaly', 'not_eligible', null], default: null },
  comment: { type: String, default: '', maxlength: 500 },
  resolutionNote: { type: String, default: '', maxlength: 500 },
  updates: { type: [updateSchema], default: [] },
}, { timestamps: true });

// One claim per paid source, so a retry never creates a duplicate request.
schema.index({ userId: 1, sourceType: 1, sourceId: 1 }, { unique: true });
schema.index({ userId: 1, createdAt: -1 });
schema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('GoOnRewardsPointClaim', schema);
