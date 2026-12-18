const mongoose = require('mongoose');

const meetingWorkerHealthSchema = new mongoose.Schema(
  {
    workerName: { type: String, required: true, trim: true, maxlength: 80, unique: true, index: true },
    running: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['running', 'idle', 'degraded', 'stopped', 'error'],
      default: 'stopped',
    },
    lastHeartbeatAt: { type: Date, default: null },
    lastRunAt: { type: Date, default: null },
    lastSuccessAt: { type: Date, default: null },
    lastErrorAt: { type: Date, default: null },
    lastError: { type: String, default: '', maxlength: 500 },
    totalRuns: { type: Number, default: 0, min: 0 },
    totalErrors: { type: Number, default: 0, min: 0 },
    lastDurationMs: { type: Number, default: 0, min: 0 },
    averageDurationMs: { type: Number, default: 0, min: 0 },
    startedAt: { type: Date, default: null },
    stoppedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingWorkerHealthSchema.index({ status: 1, lastHeartbeatAt: -1 });

module.exports = mongoose.model('MeetingWorkerHealth', meetingWorkerHealthSchema);
