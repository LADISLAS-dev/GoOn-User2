const mongoose = require('mongoose');

const meetingCRMInteractionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null, index: true },
    interactionKey: { type: String, required: true, trim: true, maxlength: 160 },
    type: {
      type: String,
      enum: ['meeting_summary', 'action', 'decision', 'opportunity', 'risk', 'follow_up', 'note'],
      default: 'note',
      index: true,
    },
    title: { type: String, default: '', trim: true, maxlength: 200 },
    content: { type: String, default: '', trim: true, maxlength: 4000 },
    status: { type: String, enum: ['proposed', 'applied', 'rejected'], default: 'applied', index: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    autoApplied: { type: Boolean, default: false },
  },
  { timestamps: true }
);

meetingCRMInteractionSchema.index({ companyId: 1, interactionKey: 1 }, { unique: true });
meetingCRMInteractionSchema.index({ companyId: 1, customerId: 1, createdAt: -1 });
meetingCRMInteractionSchema.index({ companyId: 1, meetingId: 1, createdAt: -1 });

module.exports = mongoose.model('MeetingCRMInteraction', meetingCRMInteractionSchema);
