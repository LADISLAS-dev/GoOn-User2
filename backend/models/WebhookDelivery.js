const mongoose = require('mongoose');

const webhookDeliverySchema = new mongoose.Schema(
  {
    endpointId: { type: mongoose.Schema.Types.ObjectId, ref: 'WebhookEndpoint', required: true, index: true },
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'IntegrationApplication', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'IntegrationEvent', required: true, index: true },
    eventType: { type: String, required: true, maxlength: 80, index: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['pending', 'delivering', 'retry', 'delivered', 'dead'], default: 'pending', index: true },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 6, min: 1, max: 20 },
    availableAt: { type: Date, default: Date.now, index: true },
    leaseToken: { type: String, default: null, maxlength: 128 },
    leaseUntil: { type: Date, default: null },
    responseStatus: { type: Number, default: null },
    responseBody: { type: String, default: '', maxlength: 1000 },
    durationMs: { type: Number, default: 0, min: 0 },
    signature: { type: String, default: '', maxlength: 200 },
    lastError: { type: String, default: '', maxlength: 500 },
    deliveredAt: { type: Date, default: null },
    replayedFrom: { type: mongoose.Schema.Types.ObjectId, ref: 'WebhookDelivery', default: null },
  },
  { timestamps: true }
);

webhookDeliverySchema.index({ endpointId: 1, createdAt: -1 });
webhookDeliverySchema.index({ status: 1, availableAt: 1, leaseUntil: 1 });
// One delivery per event and endpoint. Replays carry replayedFrom and are excluded.
webhookDeliverySchema.index(
  { eventId: 1, endpointId: 1 },
  { unique: true, partialFilterExpression: { replayedFrom: null } },
);
webhookDeliverySchema.index({ applicationId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('WebhookDelivery', webhookDeliverySchema);
