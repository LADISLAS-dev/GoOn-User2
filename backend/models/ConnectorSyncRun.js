const mongoose = require('mongoose');

const connectorSyncRunSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    connectorKey: { type: String, required: true, maxlength: 64, index: true },
    category: { type: String, enum: ['pos', 'local', 'calendar'], required: true, index: true },
    direction: { type: String, enum: ['pull', 'push', 'bidirectional'], default: 'pull' },
    status: { type: String, enum: ['running', 'success', 'partial', 'failed'], default: 'running', index: true },
    itemsRead: { type: Number, default: 0, min: 0 },
    itemsWritten: { type: Number, default: 0, min: 0 },
    conflicts: { type: Number, default: 0, min: 0 },
    durationMs: { type: Number, default: 0, min: 0 },
    error: { type: String, default: '', maxlength: 500 },
    summary: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

connectorSyncRunSchema.index({ companyId: 1, category: 1, createdAt: -1 });

module.exports = mongoose.model('ConnectorSyncRun', connectorSyncRunSchema);
