const mongoose = require('mongoose');

const aiMarketingDraftSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  channel: { type: String, enum: ['instagram', 'facebook', 'whatsapp', 'linkedin', 'email'], required: true },
  audience: { type: String, required: true, trim: true, maxlength: 120 },
  objective: { type: String, required: true, trim: true, maxlength: 180 },
  scheduleAt: { type: Date, default: null },
  budgetMinor: { type: Number, default: null, min: 0, max: 100000000000 },
  currency: { type: String, required: true, uppercase: true, minlength: 3, maxlength: 3, default: 'USD' },
  content: { type: String, required: true, trim: true, maxlength: 3000 },
  status: { type: String, enum: ['draft', 'archived'], default: 'draft', index: true },
}, { timestamps: true });

aiMarketingDraftSchema.index({ companyId: 1, createdBy: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('AIMarketingDraft', aiMarketingDraftSchema);