const mongoose = require('mongoose');

const webhookEndpointSchema = new mongoose.Schema(
  {
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'IntegrationApplication', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    url: { type: String, required: true, trim: true, maxlength: 500 },
    description: { type: String, default: '', trim: true, maxlength: 200 },
    events: { type: [{ type: String, trim: true, maxlength: 80 }], default: [] },
    status: { type: String, enum: ['active', 'paused', 'disabled'], default: 'active', index: true },
    secretCiphertext: { type: String, required: true, select: false },
    secretLast4: { type: String, default: '', maxlength: 4 },
    version: { type: String, default: 'v1', maxlength: 16 },
    lastDeliveryAt: { type: Date, default: null },
    lastSuccessAt: { type: Date, default: null },
    lastFailureAt: { type: Date, default: null },
    failureCount: { type: Number, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

webhookEndpointSchema.index({ applicationId: 1, status: 1, createdAt: -1 });
webhookEndpointSchema.index({ companyId: 1, events: 1, status: 1 });

module.exports = mongoose.model('WebhookEndpoint', webhookEndpointSchema);
