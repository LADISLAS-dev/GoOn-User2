const mongoose = require('mongoose');

const businessEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, trim: true, maxlength: 128 },
    eventType: { type: String, required: true, trim: true, uppercase: true, maxlength: 64 },
    schemaVersion: { type: Number, required: true, min: 1 },
    occurredAt: { type: Date, required: true },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    priority: { type: String, enum: ['low', 'normal', 'high', 'critical'], default: 'normal' },
    correlationId: { type: String, default: null, maxlength: 128 },
    source: { type: String, default: null, maxlength: 80 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

businessEventSchema.index({ eventId: 1 }, { unique: true });
businessEventSchema.index({ eventType: 1, _id: 1 });
businessEventSchema.index({ businessId: 1, createdAt: -1 });
businessEventSchema.index({ businessId: 1, eventType: 1, 'metadata.productId': 1, userId: 1 });
businessEventSchema.index({ businessId: 1, eventType: 1, 'metadata.serviceId': 1, userId: 1 });
businessEventSchema.index({ userId: 1, eventType: 1, occurredAt: -1 });

module.exports = mongoose.model('BusinessEvent', businessEventSchema);