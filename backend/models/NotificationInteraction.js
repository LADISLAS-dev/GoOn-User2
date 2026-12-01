const mongoose = require('mongoose');

const notificationInteractionSchema = new mongoose.Schema(
  {
    interactionKey: { type: String, required: true, maxlength: 256 },
    notificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Notification', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
    targetType: { type: String, default: '', maxlength: 32 },
    targetId: { type: String, default: '', maxlength: 128 },
    eventType: { type: String, enum: ['opened', 'destination_requested', 'detail_viewed', 'detail_closed', 'dismissed', 'action_completed'], required: true },
    source: { type: String, enum: ['push', 'center', 'deep_link', 'system'], default: 'center' },
    actionType: { type: String, default: '', maxlength: 64 },
    durationMs: { type: Number, default: 0, min: 0, max: 900000 },
    occurredAt: { type: Date, default: Date.now, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

notificationInteractionSchema.index({ interactionKey: 1 }, { unique: true });
notificationInteractionSchema.index({ businessId: 1, eventType: 1, occurredAt: -1 });
notificationInteractionSchema.index({ notificationId: 1, occurredAt: 1 });

module.exports = mongoose.model('NotificationInteraction', notificationInteractionSchema);