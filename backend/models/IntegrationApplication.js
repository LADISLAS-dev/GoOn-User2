const mongoose = require('mongoose');

const integrationApplicationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 80 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    website: { type: String, default: '', trim: true, maxlength: 300 },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    status: { type: String, enum: ['active', 'suspended', 'revoked'], default: 'active', index: true },
    environment: { type: String, enum: ['sandbox', 'live'], default: 'sandbox', index: true },
    scopes: { type: [{ type: String, trim: true, maxlength: 64 }], default: [] },
    rateLimitPerMinute: { type: Number, default: 60, min: 1, max: 10000 },
    monthlyQuota: { type: Number, default: 100000, min: 100, max: 100000000 },
    requestCount: { type: Number, default: 0, min: 0 },
    lastRequestAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

integrationApplicationSchema.index({ companyId: 1, slug: 1 }, { unique: true });
integrationApplicationSchema.index({ companyId: 1, status: 1, createdAt: -1 });
integrationApplicationSchema.index({ ownerId: 1, createdAt: -1 });

module.exports = mongoose.model('IntegrationApplication', integrationApplicationSchema);
