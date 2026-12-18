const mongoose = require('mongoose');

const aiWorkflowRunSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    workflowId: { type: mongoose.Schema.Types.ObjectId, ref: 'AIWorkflow', default: null, index: true },
    triggerEvent: { type: String, required: true, trim: true, maxlength: 80, index: true },
    aggregateId: { type: String, default: '', trim: true, maxlength: 120 },
    status: { type: String, enum: ['proposed', 'completed', 'failed', 'skipped'], default: 'proposed', index: true },
    actionsCreated: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AIAgentAction' }], default: [] },
    input: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    output: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    errorMessage: { type: String, default: '', maxlength: 500 },
    idempotencyKey: { type: String, default: '', trim: true, maxlength: 180, index: true },
    executedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

aiWorkflowRunSchema.index({ companyId: 1, triggerEvent: 1, createdAt: -1 });
aiWorkflowRunSchema.index(
  { companyId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } } }
);

module.exports = mongoose.model('AIWorkflowRun', aiWorkflowRunSchema);
