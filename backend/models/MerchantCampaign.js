const mongoose = require('mongoose');

const AUDIENCES = ['all', 'new', 'loyal', 'inactive', 'gold', 'platinum', 'rewards'];
const STATUSES = ['draft', 'scheduled', 'sending', 'sent', 'cancelled'];

const merchantCampaignSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    audience: { type: String, enum: AUDIENCES, default: 'all', index: true },
    messageTitle: { type: String, required: true, trim: true, maxlength: 80 },
    messageBody: { type: String, required: true, trim: true, maxlength: 500 },
    scheduledAt: { type: Date, default: null, index: true },
    durationDays: { type: Number, default: 1, min: 1, max: 30 },
    budgetMinor: { type: Number, default: 0, min: 0 },
    currency: { type: String, uppercase: true, default: 'USD', minlength: 3, maxlength: 3 },
    status: { type: String, enum: STATUSES, default: 'draft', index: true },
    stats: {
      targeted: { type: Number, default: 0, min: 0 },
      sent: { type: Number, default: 0, min: 0 },
      failed: { type: Number, default: 0, min: 0 },
    },
    sentAt: { type: Date, default: null },
    lastError: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: true },
);

merchantCampaignSchema.index({ companyId: 1, createdAt: -1 });
merchantCampaignSchema.index({ status: 1, scheduledAt: 1 });

module.exports = mongoose.model('MerchantCampaign', merchantCampaignSchema);
module.exports.AUDIENCES = AUDIENCES;
module.exports.STATUSES = STATUSES;
