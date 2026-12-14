const mongoose = require('mongoose');

const enterpriseWorkflowRunSchema = new mongoose.Schema(
  {
    workflowId: { type: mongoose.Schema.Types.ObjectId, ref: 'EnterpriseWorkflow', required: true, index: true },
    workflowVersion: { type: Number, required: true, min: 1 },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    idempotencyKey: { type: String, required: true, maxlength: 180 },
    mode: { type: String, enum: ['simulation', 'execution'], required: true },
    status: { type: String, enum: ['simulated', 'executed', 'partial', 'failed', 'skipped'], required: true, index: true },
    matched: { type: Boolean, default: false },
    context: { type: mongoose.Schema.Types.Mixed, default: {} },
    conditionResults: { type: [mongoose.Schema.Types.Mixed], default: [] },
    actionResults: { type: [mongoose.Schema.Types.Mixed], default: [] },
    error: { type: String, default: '', maxlength: 500 },
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

enterpriseWorkflowRunSchema.index({ idempotencyKey: 1 }, { unique: true });
enterpriseWorkflowRunSchema.index({ workflowId: 1, createdAt: -1 });
enterpriseWorkflowRunSchema.index({ companyId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('EnterpriseWorkflowRun', enterpriseWorkflowRunSchema);
