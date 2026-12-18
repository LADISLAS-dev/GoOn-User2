const mongoose = require('mongoose');

const meetingUsageSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    periodKey: { type: String, required: true, maxlength: 7 },
    minutesUsed: { type: Number, default: 0, min: 0 },
    minutesLimit: { type: Number, default: 600, min: 0 },
    sessionsStarted: { type: Number, default: 0, min: 0 },
    sessionsCompleted: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

meetingUsageSchema.index({ companyId: 1, periodKey: 1 }, { unique: true });

module.exports = mongoose.model('MeetingUsage', meetingUsageSchema);
