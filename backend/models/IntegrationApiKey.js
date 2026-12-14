const mongoose = require('mongoose');

const integrationApiKeySchema = new mongoose.Schema(
  {
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'IntegrationApplication', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    prefix: { type: String, required: true, trim: true, maxlength: 24, index: true },
    keyHash: { type: String, required: true, unique: true, select: false },
    last4: { type: String, required: true, maxlength: 4 },
    environment: { type: String, enum: ['sandbox', 'live'], required: true, index: true },
    scopes: { type: [{ type: String, trim: true, maxlength: 64 }], default: [] },
    status: { type: String, enum: ['active', 'revoked', 'expired'], default: 'active', index: true },
    expiresAt: { type: Date, default: null },
    lastUsedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    rotatedFrom: { type: mongoose.Schema.Types.ObjectId, ref: 'IntegrationApiKey', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

integrationApiKeySchema.index({ applicationId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('IntegrationApiKey', integrationApiKeySchema);
