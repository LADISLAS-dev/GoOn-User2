const mongoose = require('mongoose');

const meetingEventOutboxSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, trim: true, maxlength: 160, unique: true, index: true },
    eventType: { type: String, required: true, trim: true, maxlength: 80, index: true },
    aggregateId: { type: String, required: true, trim: true, maxlength: 120, index: true },
    aggregateType: { type: String, required: true, trim: true, maxlength: 60, default: 'meeting' },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed', 'dead_letter'],
      default: 'pending',
      index: true,
    },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 5, min: 1, max: 20 },
    lastError: { type: String, default: '', maxlength: 1000 },
    lockedAt: { type: Date, default: null },
    runAt: { type: Date, default: Date.now, index: true },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingEventOutboxSchema.index({ status: 1, runAt: 1 });
meetingEventOutboxSchema.index({ aggregateType: 1, aggregateId: 1, createdAt: -1 });
meetingEventOutboxSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });

module.exports = mongoose.model('MeetingEventOutbox', meetingEventOutboxSchema);
