const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ['stripe', 'paypal'], required: true, index: true },
    eventId: { type: String, required: true, trim: true, maxlength: 200 },
    eventType: { type: String, default: '', trim: true, maxlength: 120 },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['received', 'processing', 'processed', 'failed', 'ignored'],
      default: 'received',
      index: true,
    },
    retries: { type: Number, default: 0, min: 0 },
    lastError: { type: String, default: '', trim: true, maxlength: 500 },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'WebhookEvents' }
);

webhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });
webhookEventSchema.index({ status: 1, createdAt: -1 });
webhookEventSchema.index({ provider: 1, processedAt: -1 });

module.exports = mongoose.model('WebhookEvent', webhookEventSchema);
