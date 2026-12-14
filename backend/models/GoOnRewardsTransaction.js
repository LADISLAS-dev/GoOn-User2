const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'GoOnRewardsAccount', required: true },
  type: { type: String, enum: ['earn', 'spend', 'reverse', 'expire', 'adjust'], required: true },
  // Direction of the balance change for manual adjustments. Null on older rows.
  direction: { type: String, enum: ['credit', 'debit'], default: null },
  points: { type: Number, required: true, min: 1 },
  balanceAfter: { type: Number, required: true, min: 0 },
  sourceType: {
    type: String,
    enum: ['paid_order', 'paid_appointment', 'reward', 'challenge', 'referral', 'admin', 'signup', 'profile_complete', 'visit_confirmed', 'review', 'gamification_badge', 'gamification_mission', 'gamification_streak', 'gamification_challenge'],
    required: true,
  },
  sourceId: { type: String, required: true, maxlength: 128 },
  idempotencyKey: { type: String, required: true, maxlength: 180 },
  // Set on the counter-entry only, so one transaction can never be reversed twice.
  reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: 'GoOnRewardsTransaction', default: null },
  description: { type: String, default: '', trim: true, maxlength: 200 },
  expiresAt: { type: Date, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });

schema.index({ userId: 1, createdAt: -1, _id: -1 });
schema.index({ idempotencyKey: 1 }, { unique: true });
schema.index({ reversalOf: 1 }, { unique: true, partialFilterExpression: { reversalOf: { $type: 'objectId' } } });
schema.index({ sourceType: 1, sourceId: 1 });

module.exports = mongoose.model('GoOnRewardsTransaction', schema);
