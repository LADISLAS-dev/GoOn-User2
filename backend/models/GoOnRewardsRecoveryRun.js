const mongoose = require('mongoose');

const ERROR_CODES = [
  'ALREADY_REWARDED', 'SOURCE_NOT_ELIGIBLE', 'SOURCE_NOT_FOUND', 'INVALID_SOURCE', 'USER_NOT_FOUND',
  'ACCOUNT_ERROR', 'TRANSACTION_ERROR', 'DAILY_LIMIT_REACHED', 'CONCURRENT_MODIFICATION', 'DATABASE_ERROR', 'UNKNOWN_ERROR',
];

const itemSchema = new mongoose.Schema({
  kind: { type: String, enum: ['order', 'appointment'], required: true },
  sourceId: { type: String, required: true },
  status: { type: String, enum: ['credited', 'already_rewarded', 'skipped', 'failed'], required: true },
  pointsCalculated: { type: Number, default: 0, min: 0 },
  pointsCredited: { type: Number, default: 0, min: 0 },
  errorCode: { type: String, enum: [...ERROR_CODES, null], default: null },
  message: { type: String, default: '', maxlength: 200 },
  idempotencyKey: { type: String, default: '' },
  at: { type: Date, required: true },
}, { _id: false });

const summarySchema = new mongoose.Schema({
  scanned: { type: Number, default: 0 },
  recoverable: { type: Number, default: 0 },
  credited: { type: Number, default: 0 },
  alreadyRewarded: { type: Number, default: 0 },
  skipped: { type: Number, default: 0 },
  failed: { type: Number, default: 0 },
  creditedPoints: { type: Number, default: 0 },
  errors: { type: Object, default: {} },
}, { _id: false, suppressReservedKeysWarning: true });

const schema = new mongoose.Schema({
  runId: { type: String, required: true, unique: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  previewToken: { type: String, required: true },
  sinceDays: { type: Number, required: true },
  limit: { type: Number, required: true },
  status: { type: String, enum: ['running', 'completed', 'interrupted', 'failed'], default: 'running', index: true },
  startedAt: { type: Date, required: true },
  deadlineAt: { type: Date, default: null },
  finishedAt: { type: Date, default: null },
  items: { type: [itemSchema], default: [] },
  summary: { type: summarySchema, default: () => ({}) },
}, { timestamps: true, suppressReservedKeysWarning: true });

schema.index({ status: 1, startedAt: 1 });

module.exports = mongoose.model('GoOnRewardsRecoveryRun', schema);
module.exports.ERROR_CODES = ERROR_CODES;
