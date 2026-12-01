const mongoose = require('mongoose');

const businessPublicEventSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', trim: true, maxlength: 1200 },
  venue: { type: String, default: '', trim: true, maxlength: 160 },
  imageUrl: { type: String, default: '', trim: true, maxlength: 2048 },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, default: null },
  status: { type: String, enum: ['published', 'cancelled'], default: 'published' },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

businessPublicEventSchema.index({ companyId: 1, status: 1, startsAt: 1 });

module.exports = mongoose.model('BusinessPublicEvent', businessPublicEventSchema);