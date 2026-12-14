const mongoose = require('mongoose');

const integrationEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true, maxlength: 128 },
    eventType: { type: String, required: true, trim: true, maxlength: 80, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    idempotencyKey: { type: String, default: null, maxlength: 180 },
    endpointCount: { type: Number, default: 0, min: 0 },
    source: { type: String, default: 'goon', maxlength: 80 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

integrationEventSchema.index({ companyId: 1, eventType: 1, createdAt: -1 });
integrationEventSchema.index({ companyId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });

module.exports = mongoose.model('IntegrationEvent', integrationEventSchema);
