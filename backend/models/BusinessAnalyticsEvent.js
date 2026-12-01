const mongoose = require('mongoose');

const businessAnalyticsEventSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    sourceEventId: { type: String, required: true, maxlength: 128 },
    eventType: { type: String, required: true, maxlength: 64 },
    entityType: { type: String, default: '', maxlength: 32 },
    entityId: { type: String, default: '', maxlength: 80 },
    quantity: { type: Number, default: 0, min: 0 },
    occurredAt: { type: Date, required: true },
    channel: { type: String, default: '', maxlength: 40 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

businessAnalyticsEventSchema.index({ sourceEventId: 1 }, { unique: true });
businessAnalyticsEventSchema.index({ companyId: 1, occurredAt: -1, eventType: 1 });
businessAnalyticsEventSchema.index({ companyId: 1, entityType: 1, eventType: 1, occurredAt: -1 });

module.exports = mongoose.model('BusinessAnalyticsEvent', businessAnalyticsEventSchema);
