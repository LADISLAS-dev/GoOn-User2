const mongoose = require('mongoose');

const businessWorkflowRunSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    workflowId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessWorkflow', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    taskIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'BusinessTask' }], default: [] },
    status: { type: String, enum: ['active', 'completed', 'cancelled'], default: 'active', index: true },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

businessWorkflowRunSchema.index({ companyId: 1, status: 1, updatedAt: -1 });

module.exports = mongoose.model('BusinessWorkflowRun', businessWorkflowRunSchema);