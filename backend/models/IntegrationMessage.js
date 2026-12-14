const mongoose = require('mongoose');

const integrationMessageSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    channel: { type: String, enum: ['email', 'sms'], required: true, index: true },
    provider: { type: String, required: true, trim: true, maxlength: 40, index: true },
    recipient: { type: String, required: true, trim: true, maxlength: 320 },
    template: { type: String, default: '', maxlength: 80 },
    subject: { type: String, default: '', maxlength: 200 },
    body: { type: String, default: '', maxlength: 5000 },
    status: { type: String, enum: ['queued', 'processing', 'sent', 'retry', 'failed', 'bounced', 'delivered'], default: 'queued', index: true },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 3, min: 1, max: 10 },
    availableAt: { type: Date, default: Date.now, index: true },
    leaseToken: { type: String, default: null, maxlength: 128 },
    leaseUntil: { type: Date, default: null },
    providerMessageId: { type: String, default: '', maxlength: 200 },
    error: { type: String, default: '', maxlength: 500 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    sentAt: { type: Date, default: null },
    bouncedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

integrationMessageSchema.index({ companyId: 1, channel: 1, createdAt: -1 });
integrationMessageSchema.index({ status: 1, availableAt: 1, leaseUntil: 1 });

module.exports = mongoose.model('IntegrationMessage', integrationMessageSchema);
