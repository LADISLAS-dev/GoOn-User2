const mongoose = require('mongoose');

const integrationUsageSchema = new mongoose.Schema(
  {
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'IntegrationApplication', required: true, index: true },
    periodType: { type: String, enum: ['minute', 'month'], required: true, index: true },
    periodKey: { type: String, required: true, maxlength: 20, index: true },
    count: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

integrationUsageSchema.index({ applicationId: 1, periodType: 1, periodKey: 1 }, { unique: true });
integrationUsageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 400 });

module.exports = mongoose.model('IntegrationUsage', integrationUsageSchema);
