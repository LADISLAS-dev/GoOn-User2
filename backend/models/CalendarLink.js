const mongoose = require('mongoose');

const calendarLinkSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    appointmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment', required: true, index: true },
    connectorKey: { type: String, required: true, maxlength: 64, index: true },
    provider: { type: String, required: true, maxlength: 40 },
    externalEventId: { type: String, default: '', maxlength: 200, index: true },
    etag: { type: String, default: '', maxlength: 200 },
    status: { type: String, enum: ['synced', 'pending', 'conflict', 'failed', 'deleted'], default: 'pending', index: true },
    lastSyncedAt: { type: Date, default: null },
    conflictWith: { type: String, default: '', maxlength: 200 },
    error: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: true }
);

calendarLinkSchema.index({ companyId: 1, appointmentId: 1 }, { unique: true });

module.exports = mongoose.model('CalendarLink', calendarLinkSchema);
