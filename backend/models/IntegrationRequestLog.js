const mongoose = require('mongoose');

const integrationRequestLogSchema = new mongoose.Schema(
  {
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'IntegrationApplication', required: true, index: true },
    apiKeyId: { type: mongoose.Schema.Types.ObjectId, ref: 'IntegrationApiKey', default: null, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    requestId: { type: String, default: '', maxlength: 128 },
    method: { type: String, required: true, maxlength: 12 },
    path: { type: String, required: true, maxlength: 300 },
    status: { type: Number, required: true, min: 100, max: 599 },
    durationMs: { type: Number, default: 0, min: 0 },
    ip: { type: String, default: '', maxlength: 64 },
    userAgent: { type: String, default: '', maxlength: 300 },
    errorCode: { type: String, default: '', maxlength: 80 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

integrationRequestLogSchema.index({ applicationId: 1, createdAt: -1 });
integrationRequestLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

module.exports = mongoose.model('IntegrationRequestLog', integrationRequestLogSchema);
