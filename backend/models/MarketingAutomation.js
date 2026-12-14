const mongoose = require('mongoose');

const marketingAutomationSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  type: {
    type: String,
    enum: ['inactive', 'birthday', 'vip', 'abandoned_cart', 'lunch', 'weekend', 'new_customer', 'custom'],
    required: true,
    index: true,
  },
  channel: { type: String, enum: ['push', 'email', 'sms'], default: 'push', index: true },
  audience: { type: String, enum: ['all', 'new', 'loyal', 'inactive', 'gold', 'platinum', 'rewards'], default: 'all' },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  body: { type: String, required: true, trim: true, maxlength: 2000 },
  scheduledAt: { type: Date, default: null, index: true },
  status: {
    type: String,
    enum: ['draft', 'scheduled', 'approved', 'sending', 'sent', 'cancelled', 'failed'],
    default: 'draft',
    index: true,
  },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  lastSentAt: { type: Date, default: null },
  stats: {
    targeted: { type: Number, default: 0, min: 0 },
    sent: { type: Number, default: 0, min: 0 },
    failed: { type: Number, default: 0, min: 0 },
    opened: { type: Number, default: 0, min: 0 },
    clicked: { type: Number, default: 0, min: 0 },
  },
  lastError: { type: String, default: '', maxlength: 500 },
}, { timestamps: true });

marketingAutomationSchema.index({ companyId: 1, status: 1, scheduledAt: 1 });
marketingAutomationSchema.index({ status: 1, approvedAt: 1, scheduledAt: 1 });

module.exports = mongoose.model('MarketingAutomation', marketingAutomationSchema);
