const mongoose = require('mongoose');

const businessTaskSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 2000 },
    status: { type: String, enum: ['todo', 'in_progress', 'blocked', 'done', 'cancelled'], default: 'todo', index: true },
    priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal', index: true },
    dueAt: { type: Date, default: null, index: true },
    assigneeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
    workflowRunId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessWorkflowRun', default: null, index: true },
    workflowTitle: { type: String, default: '', trim: true, maxlength: 100 },
    workflowStepIndex: { type: Number, min: 0, max: 11, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

businessTaskSchema.index({ companyId: 1, status: 1, dueAt: 1, updatedAt: -1 });

module.exports = mongoose.model('BusinessTask', businessTaskSchema);