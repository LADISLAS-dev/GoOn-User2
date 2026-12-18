const mongoose = require('mongoose');

const memoryAccessPolicySchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    scope: { type: String, enum: ['company', 'role', 'user', 'client', 'meeting'], default: 'company', index: true },
    roleKey: { type: String, default: '', trim: true, maxlength: 40 },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null },
    memoryTiers: { type: [String], default: [] },
    nodeTypes: { type: [String], default: [] },
    allowedRoles: { type: [String], default: [] },
    canRead: { type: Boolean, default: true },
    canWrite: { type: Boolean, default: false },
    canShare: { type: Boolean, default: false },
    canExport: { type: Boolean, default: false },
    retentionDays: { type: Number, min: 0, max: 3650, default: 0 },
    privacyProfileKey: { type: String, default: 'standard', trim: true, maxlength: 30 },
    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

memoryAccessPolicySchema.index({ companyId: 1, scope: 1, isActive: 1 });

const MemoryAccessPolicy = mongoose.model('MemoryAccessPolicy', memoryAccessPolicySchema);
module.exports = MemoryAccessPolicy;
