const mongoose = require('mongoose');

const privacyEventSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null, index: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    actorType: { type: String, enum: ['user', 'guest', 'system'], default: 'system' },
    eventType: { type: String, required: true, trim: true, maxlength: 100, index: true },
    action: { type: String, default: '', trim: true, maxlength: 100 },
    resourceType: { type: String, default: '', trim: true, maxlength: 60 },
    resourceId: { type: String, default: '', trim: true, maxlength: 120 },
    outcome: { type: String, enum: ['allowed', 'blocked', 'recorded', 'failed'], default: 'recorded', index: true },
    reasonCode: { type: String, default: '', trim: true, maxlength: 100 },
    message: { type: String, default: '', trim: true, maxlength: 500 },
    profileKey: { type: String, default: '', trim: true, maxlength: 40 },
    aiMode: { type: String, default: '', trim: true, maxlength: 40 },
    provider: { type: String, default: '', trim: true, maxlength: 40 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, default: '', maxlength: 64 },
    userAgent: { type: String, default: '', maxlength: 256 },
    occurredAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

privacyEventSchema.index({ companyId: 1, occurredAt: -1 });
privacyEventSchema.index({ companyId: 1, eventType: 1, occurredAt: -1 });
privacyEventSchema.index({ meetingId: 1, occurredAt: -1 });
privacyEventSchema.index({ companyId: 1, outcome: 1, occurredAt: -1 });

module.exports = mongoose.model('PrivacyEvent', privacyEventSchema);
