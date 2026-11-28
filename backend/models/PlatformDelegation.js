const mongoose = require('mongoose');

const platformDelegationSchema = new mongoose.Schema(
  {
    firebaseUid: { type: String, required: true, unique: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    companyIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true }],
    roleKey: { type: String, enum: ['manager', 'staff'], default: 'manager' },
    status: { type: String, enum: ['active', 'suspended', 'revoked'], default: 'active', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

platformDelegationSchema.index({ status: 1, updatedAt: -1 });

module.exports = mongoose.model('PlatformDelegation', platformDelegationSchema);
