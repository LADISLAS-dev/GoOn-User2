const mongoose = require('mongoose');

const enterpriseSnapshotSchema = new mongoose.Schema(
  {
    scope: { type: String, enum: ['admin', 'merchant', 'customer'], required: true, index: true },
    subjectKey: { type: String, required: true, trim: true, maxlength: 80 },
    kind: { type: String, enum: ['executive', 'merchant_360', 'customer_360', 'health', 'monitoring'], required: true },
    periodDays: { type: Number, default: 30, min: 1, max: 365 },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    generatedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

enterpriseSnapshotSchema.index(
  { scope: 1, subjectKey: 1, kind: 1, periodDays: 1 },
  { unique: true }
);
// Keep a short audit window after logical expiry; reads always check expiresAt first.
enterpriseSnapshotSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

module.exports = mongoose.model('EnterpriseSnapshot', enterpriseSnapshotSchema);
