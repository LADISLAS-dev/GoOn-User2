const mongoose = require('mongoose');

const aiAutomationRuleSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    type: {
      type: String,
      enum: ['task_creation', 'next_meeting_prep', 'follow_up_reminder', 'smart_reminder', 'agenda_organization', 'agenda_generation'],
      required: true,
      index: true,
    },
    label: { type: String, default: '', trim: true, maxlength: 120 },
    enabled: { type: Boolean, default: false, index: true },
    approvalStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    source: { type: String, enum: ['user', 'company'], default: 'user' },
    configuredByCompany: { type: Boolean, default: false },
    settings: { type: mongoose.Schema.Types.Mixed, default: {} },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    rejectedAt: { type: Date, default: null },
    lastRunAt: { type: Date, default: null },
    runCount: { type: Number, default: 0, min: 0 },
    idempotencyKey: { type: String, default: '', trim: true, maxlength: 180 },
  },
  { timestamps: true }
);

aiAutomationRuleSchema.index({ companyId: 1, userId: 1, type: 1 }, { unique: true });
aiAutomationRuleSchema.index({ companyId: 1, type: 1, enabled: 1 });

module.exports = mongoose.model('AIAutomationRule', aiAutomationRuleSchema);
