const mongoose = require('mongoose');

const connectorInstallationSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    connectorKey: { type: String, required: true, trim: true, maxlength: 64, index: true },
    category: { type: String, enum: ['pos', 'local', 'calendar', 'email', 'sms'], required: true, index: true },
    provider: { type: String, required: true, trim: true, maxlength: 64 },
    status: { type: String, enum: ['installed', 'disabled', 'error'], default: 'installed', index: true },
    enabled: { type: Boolean, default: true, index: true },
    version: { type: String, default: '1.0.0', maxlength: 20 },
    scopes: { type: [{ type: String, trim: true, maxlength: 64 }], default: [] },
    configCiphertext: { type: String, required: true, select: false },
    configSummary: { type: mongoose.Schema.Types.Mixed, default: {} },
    lastTestAt: { type: Date, default: null },
    lastTestStatus: { type: String, enum: ['', 'ok', 'failed'], default: '' },
    lastTestError: { type: String, default: '', maxlength: 500 },
    lastSyncAt: { type: Date, default: null },
    lastError: { type: String, default: '', maxlength: 500 },
    installedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

connectorInstallationSchema.index({ companyId: 1, connectorKey: 1 }, { unique: true });
connectorInstallationSchema.index({ companyId: 1, category: 1, enabled: 1 });

module.exports = mongoose.model('ConnectorInstallation', connectorInstallationSchema);
