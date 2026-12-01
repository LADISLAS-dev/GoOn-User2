const mongoose = require('mongoose');

const businessActivityFeedEntrySchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    sourceEventId: { type: String, required: true, maxlength: 128 },
    eventType: { type: String, required: true, maxlength: 64 },
    entityId: { type: String, default: '', maxlength: 80 },
    eventAt: { type: Date, required: true },
    visibleFrom: { type: Date, default: Date.now },
    expiresAt: { type: Date, default: null },
    active: { type: Boolean, default: true },
    snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

businessActivityFeedEntrySchema.index({ sourceEventId: 1 }, { unique: true });
businessActivityFeedEntrySchema.index({ companyId: 1, active: 1, eventAt: -1, _id: -1 });

module.exports = mongoose.model('BusinessActivityFeedEntry', businessActivityFeedEntrySchema);