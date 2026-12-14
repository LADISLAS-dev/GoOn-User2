const mongoose = require('mongoose');

const TRIGGER_TYPES = ['inactivity', 'segment', 'health_drop', 'goal_reached', 'schedule', 'manual'];
const CONDITION_FIELDS = [
  'segment', 'days_since_purchase', 'lifetime_points', 'total_orders',
  'health_score', 'city', 'reward_redemptions', 'average_basket_minor',
];
const OPERATORS = ['eq', 'neq', 'gte', 'lte', 'gt', 'lt', 'in', 'contains'];
const ACTION_TYPES = [
  'create_task', 'notify_merchant', 'send_notification', 'send_campaign',
  'create_coupon', 'send_email', 'send_sms', 'wait',
];
const STATUSES = ['draft', 'active', 'paused'];

const conditionSchema = new mongoose.Schema({
  field: { type: String, enum: CONDITION_FIELDS, required: true },
  operator: { type: String, enum: OPERATORS, required: true },
  value: { type: mongoose.Schema.Types.Mixed, required: true },
}, { _id: false });

const actionSchema = new mongoose.Schema({
  type: { type: String, enum: ACTION_TYPES, required: true },
  title: { type: String, default: '', trim: true, maxlength: 120 },
  message: { type: String, default: '', trim: true, maxlength: 1000 },
  delayMinutes: { type: Number, default: 0, min: 0, max: 10080 },
  config: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { _id: false });

const enterpriseWorkflowSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    status: { type: String, enum: STATUSES, default: 'draft', index: true },
    trigger: {
      type: { type: String, enum: TRIGGER_TYPES, default: 'manual' },
      config: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    conditions: { type: [conditionSchema], default: [] },
    actions: { type: [actionSchema], default: [] },
    version: { type: Number, default: 1, min: 1 },
    approvalRequired: { type: Boolean, default: true },
    lastSimulationAt: { type: Date, default: null },
    lastRunAt: { type: Date, default: null },
    runCount: { type: Number, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

enterpriseWorkflowSchema.index({ companyId: 1, status: 1, updatedAt: -1 });
enterpriseWorkflowSchema.index({ status: 1, 'trigger.type': 1 });

module.exports = mongoose.model('EnterpriseWorkflow', enterpriseWorkflowSchema);
module.exports.ACTION_TYPES = ACTION_TYPES;
module.exports.CONDITION_FIELDS = CONDITION_FIELDS;
module.exports.OPERATORS = OPERATORS;
module.exports.STATUSES = STATUSES;
module.exports.TRIGGER_TYPES = TRIGGER_TYPES;
