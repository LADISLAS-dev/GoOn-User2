const mongoose = require('mongoose');

// Temporary slot lock created when a client selects a time slot.
// The unique index guarantees two clients cannot hold the same slot.
const appointmentHoldSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    startAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

appointmentHoldSchema.index({ companyId: 1, startAt: 1 }, { unique: true });
appointmentHoldSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AppointmentHold', appointmentHoldSchema);
