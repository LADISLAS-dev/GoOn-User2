const mongoose = require('mongoose');

const PERSONAL_REMINDER_OPTIONS = [0, 15, 30, 60, 1440];

const personalAppointmentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    startAt: { type: Date, required: true },
    durationMinutes: { type: Number, default: 60, min: 5, max: 1440 },
    location: { type: String, default: '', trim: true, maxlength: 200 },
    videoLink: { type: String, default: '', trim: true, maxlength: 500 },
    notes: { type: String, default: '', trim: true, maxlength: 1000 },
    reminderMinutesBefore: { type: Number, enum: PERSONAL_REMINDER_OPTIONS, default: 0 },
    reminderSentAt: { type: Date, default: null },
    startPromptSentAt: { type: Date, default: null },
    status: { type: String, enum: ['planned', 'completed', 'cancelled'], default: 'planned', index: true },
  },
  { timestamps: true }
);

personalAppointmentSchema.index({ userId: 1, startAt: 1 });
personalAppointmentSchema.index({ userId: 1, status: 1, startAt: 1 });
personalAppointmentSchema.index({ status: 1, reminderSentAt: 1, startAt: 1 });

module.exports = mongoose.model('PersonalAppointment', personalAppointmentSchema);
