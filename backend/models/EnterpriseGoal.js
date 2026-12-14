const mongoose = require('mongoose');

const GOAL_SCOPES = ['admin', 'merchant', 'customer'];
const GOAL_METRICS = [
  'revenue', 'orders', 'customers', 'retention', 'health_score', 'rewards',
  'campaigns', 'appointments', 'lifetime_value', 'custom',
];
const GOAL_STATUSES = ['active', 'completed', 'paused', 'cancelled'];

const enterpriseGoalSchema = new mongoose.Schema(
  {
    scope: { type: String, enum: GOAL_SCOPES, required: true, index: true },
    subjectKey: { type: String, required: true, trim: true, maxlength: 80, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    metric: { type: String, enum: GOAL_METRICS, required: true },
    targetValue: { type: Number, required: true, min: 0 },
    currentValue: { type: Number, default: 0, min: 0 },
    unit: { type: String, default: 'number', maxlength: 24 },
    deadline: { type: Date, default: null, index: true },
    status: { type: String, enum: GOAL_STATUSES, default: 'active', index: true },
    rewardPoints: { type: Number, default: 0, min: 0, max: 100000 },
    notifyOnComplete: { type: Boolean, default: true },
    completedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

enterpriseGoalSchema.index({ scope: 1, subjectKey: 1, status: 1, deadline: 1 });
enterpriseGoalSchema.index({ deadline: 1, status: 1 });

module.exports = mongoose.model('EnterpriseGoal', enterpriseGoalSchema);
module.exports.GOAL_SCOPES = GOAL_SCOPES;
module.exports.GOAL_METRICS = GOAL_METRICS;
module.exports.GOAL_STATUSES = GOAL_STATUSES;
