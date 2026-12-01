const mongoose = require('mongoose');

const businessPublicEventViewSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessPublicEvent', required: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    viewedAt: { type: Date, default: Date.now, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

businessPublicEventViewSchema.index({ eventId: 1, userId: 1 }, { unique: true });
businessPublicEventViewSchema.index({ companyId: 1, eventId: 1, viewedAt: -1 });

module.exports = mongoose.model('BusinessPublicEventView', businessPublicEventViewSchema);