const mongoose = require('mongoose');

const aiAutomationRunSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    ruleId: { type: mongoose.Schema.Types.ObjectId, ref: 'AIAutomationRule', default: null, index: true },
    type: { type: String, required: true, trim: true, maxlength: 60, index: true },
    status: {
      type: String,
      enum: ['proposed', 'applied', 'skipped', 'awaiting_approval', 'failed'],
      default: 'proposed',
      index: true,
    },
    requiresApproval: { type: Boolean, default: true },
    requiresUserValidation: { type: Boolean, default: true },
    input: { type: mongoose.Schema.Types.Mixed, default: {} },
    output: { type: mongoose.Schema.Types.Mixed, default: {} },
    proposals: { type: [mongoose.Schema.Types.Mixed], default: [] },
    appliedCount: { type: Number, default: 0, min: 0 },
    idempotencyKey: { type: String, default: '', trim: true, maxlength: 180, index: true },
    errorMessage: { type: String, default: '', maxlength: 500 },
    executedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

aiAutomationRunSchema.index({ companyId: 1, type: 1, createdAt: -1 });
aiAutomationRunSchema.index({ companyId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } } });

module.exports = mongoose.model('AIAutomationRun', aiAutomationRunSchema);
