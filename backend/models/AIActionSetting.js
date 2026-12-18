const mongoose = require('mongoose');

const aiActionSettingSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, unique: true, index: true },
    crmAutopilotEnabled: { type: Boolean, default: false },
    crmAutopilotApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    crmAutopilotApprovedAt: { type: Date, default: null },
    explicitCompanyApproval: { type: Boolean, default: false },
    preferences: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AIActionSetting', aiActionSettingSchema);
