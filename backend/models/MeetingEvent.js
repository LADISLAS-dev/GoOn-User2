const mongoose = require('mongoose');

const meetingEventSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, trim: true, maxlength: 80, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null, index: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    traceId: { type: String, default: '', maxlength: 80 },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['recorded', 'dispatched', 'consumed', 'failed'], default: 'recorded' },
    occurredAt: { type: Date, default: Date.now, index: true },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingEventSchema.index({ companyId: 1, meetingId: 1, occurredAt: -1 });
meetingEventSchema.index({ type: 1, occurredAt: -1 });
meetingEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('MeetingEvent', meetingEventSchema);
