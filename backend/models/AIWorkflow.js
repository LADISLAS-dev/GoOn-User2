const mongoose = require('mongoose');

const WORKFLOW_TRIGGERS = [
  'meeting.completed',
  'meeting.summary.ready',
  'meeting.actions.generated',
  'meeting.crm.updated',
  'ai.followup.generated',
  'customer.created',
  'invoice.pending',
  'appointment.created',
  // Phase 5 — Autonomous Business AI Platform.
  'time.scheduled',
  'condition.met',
  'anomaly.detected',
];

const workflowStepSchema = new mongoose.Schema(
  {
    actionType: { type: String, required: true, trim: true, maxlength: 60 },
    title: { type: String, default: '', trim: true, maxlength: 160 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    payload: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    requiresApproval: { type: Boolean, default: true },
  },
  { _id: false }
);

const aiWorkflowSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 600 },
    triggerEvent: { type: String, enum: WORKFLOW_TRIGGERS, required: true, index: true },
    enabled: { type: Boolean, default: false, index: true },
    approvalStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    source: { type: String, enum: ['user', 'company', 'template'], default: 'user' },
    steps: { type: [workflowStepSchema], default: [] },
    settings: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    lastRunAt: { type: Date, default: null },
    runCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

aiWorkflowSchema.index({ companyId: 1, triggerEvent: 1, enabled: 1, approvalStatus: 1 });
aiWorkflowSchema.index({ companyId: 1, userId: 1, createdAt: -1 });

const AIWorkflow = mongoose.model('AIWorkflow', aiWorkflowSchema);

module.exports = AIWorkflow;
module.exports.WORKFLOW_TRIGGERS = WORKFLOW_TRIGGERS;
