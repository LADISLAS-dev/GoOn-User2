const mongoose = require('mongoose');

const businessPublicEventAttendanceSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessPublicEvent', required: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['attending'], default: 'attending' },
  },
  { timestamps: true }
);

businessPublicEventAttendanceSchema.index({ eventId: 1, userId: 1 }, { unique: true });
businessPublicEventAttendanceSchema.index({ companyId: 1, eventId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('BusinessPublicEventAttendance', businessPublicEventAttendanceSchema);