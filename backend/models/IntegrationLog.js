const mongoose = require('mongoose');

const integrationLogSchema = new mongoose.Schema(
  {
    level: { type: String, enum: ['info', 'warn', 'error'], default: 'info', index: true },
    action: { type: String, required: true, trim: true, maxlength: 80, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'IntegrationApplication', default: null, index: true },
    connectorKey: { type: String, default: '', maxlength: 64 },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    message: { type: String, default: '', maxlength: 500 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

integrationLogSchema.index({ createdAt: -1 });
integrationLogSchema.index({ companyId: 1, createdAt: -1 });

module.exports = mongoose.model('IntegrationLog', integrationLogSchema);
