const mongoose = require('mongoose');

// Persistent proof that a Super Admin ran a real recovery preview.
// It is stored in MongoDB so every Render instance sees the same proof.
const schema = new mongoose.Schema({
  token: { type: String, required: true, unique: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  sinceDays: { type: Number, required: true, min: 1, max: 90 },
  limit: { type: Number, required: true, min: 1, max: 200 },
  operationKeys: { type: [String], default: [] },
  operationCount: { type: Number, default: 0, min: 0 },
  totalPoints: { type: Number, default: 0, min: 0 },
  fingerprint: { type: String, required: true },
  status: { type: String, enum: ['pending', 'used', 'expired'], default: 'pending', index: true },
  runId: { type: String, default: null },
  usedAt: { type: Date, default: null },
  usedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

schema.index({ status: 1, expiresAt: 1 });
// Expired proofs are kept one day for support, then removed by MongoDB TTL.
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 86400 });

module.exports = mongoose.model('GoOnRewardsRecoveryPreview', schema);
