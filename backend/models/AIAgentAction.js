const mongoose = require('mongoose');

const ACTION_TYPES = [
  'send_email',
  'send_sms',
  'create_task',
  'create_reminder',
  'schedule_appointment',
  'update_crm',
  'generate_document',
  'send_notification',
  'prepare_meeting',
];

const ACTION_STATUSES = [
  'pending',
  'waiting_approval',
  'approved',
  'executing',
  'completed',
  'failed',
  'cancelled',
  'rolled_back',
];

const historyEntrySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    action: { type: String, default: '', maxlength: 80 },
    detail: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const aiAgentActionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    actionType: { type: String, enum: ACTION_TYPES, required: true, index: true },
    source: { type: String, default: 'manual', trim: true, maxlength: 60, index: true },
    sourceId: { type: String, default: '', trim: true, maxlength: 120, index: true },
    title: { type: String, default: '', trim: true, maxlength: 160 },
    summary: { type: String, default: '', trim: true, maxlength: 1000 },
    confidence: { type: Number, min: 0, max: 1, default: 0.7 },
    status: { type: String, enum: ACTION_STATUSES, default: 'waiting_approval', index: true },
    approvalRequired: { type: Boolean, default: true, index: true },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    rejectedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    postponedUntil: { type: Date, default: null },
    postponeCount: { type: Number, default: 0, min: 0 },
    scheduledAt: { type: Date, default: null, index: true },
    executionStartedAt: { type: Date, default: null },
    executedAt: { type: Date, default: null },
    rollbackAvailable: { type: Boolean, default: false, index: true },
    rolledBackAt: { type: Date, default: null },
    rollbackBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    rollbackReason: { type: String, default: '', trim: true, maxlength: 500 },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 3, min: 1, max: 10 },
    lastError: { type: String, default: '', maxlength: 1000 },
    nextRetryAt: { type: Date, default: null, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null, index: true },
    workflowId: { type: mongoose.Schema.Types.ObjectId, ref: 'AIWorkflow', default: null, index: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    rollbackData: { type: mongoose.Schema.Types.Mixed, default: null },
    history: { type: [historyEntrySchema], default: [] },
    idempotencyKey: { type: String, default: '', trim: true, maxlength: 180, index: true },
  },
  { timestamps: true }
);

aiAgentActionSchema.index({ companyId: 1, status: 1, scheduledAt: 1, createdAt: 1 });
aiAgentActionSchema.index({ companyId: 1, userId: 1, status: 1, createdAt: -1 });
aiAgentActionSchema.index({ companyId: 1, actionType: 1, status: 1, createdAt: -1 });
aiAgentActionSchema.index(
  { companyId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } } }
);

const AIAgentAction = mongoose.model('AIAgentAction', aiAgentActionSchema);

module.exports = AIAgentAction;
module.exports.ACTION_TYPES = ACTION_TYPES;
module.exports.ACTION_STATUSES = ACTION_STATUSES;
