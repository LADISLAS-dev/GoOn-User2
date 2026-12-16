const mongoose = require('mongoose');

// A client can ask to be notified when a slot frees up for a company (optionally for a given day).
const appointmentWaitlistSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    day: { type: String, default: '', trim: true, maxlength: 10 },
    notifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

appointmentWaitlistSchema.index({ companyId: 1, userId: 1, day: 1 }, { unique: true });

module.exports = mongoose.model('AppointmentWaitlist', appointmentWaitlistSchema);
