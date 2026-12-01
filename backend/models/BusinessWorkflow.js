const mongoose = require('mongoose');

const workflowStepSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', trim: true, maxlength: 500 },
  priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
  dueOffsetDays: { type: Number, min: 0, max: 365, default: 0 },
}, { _id: false });

const businessWorkflowSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', trim: true, maxlength: 600 },
    steps: { type: [workflowStepSchema], required: true, validate: [(steps) => steps.length > 0 && steps.length <= 12, 'A workflow needs between 1 and 12 steps.'] },
    status: { type: String, enum: ['active', 'archived'], default: 'active', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

businessWorkflowSchema.index({ companyId: 1, status: 1, updatedAt: -1 });

module.exports = mongoose.model('BusinessWorkflow', businessWorkflowSchema);