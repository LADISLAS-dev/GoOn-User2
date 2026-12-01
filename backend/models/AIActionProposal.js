const mongoose = require('mongoose');

const aiActionProposalSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    actionType: { type: String, enum: ['company.description.update'], required: true },
    traceId: { type: String, required: true, maxlength: 64 },
    baseDescription: { type: String, default: '', maxlength: 180 },
    payload: {
      description: { type: String, required: true, maxlength: 180 },
    },
    payloadHash: { type: String, required: true, maxlength: 64 },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'executed', 'failed', 'expired'], default: 'pending', index: true },
    expiresAt: { type: Date, required: true, index: true },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    executedAt: { type: Date, default: null },
    lastErrorCode: { type: String, default: '', maxlength: 80 },
  },
  { timestamps: true }
);

aiActionProposalSchema.index({ companyId: 1, ownerId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('AIActionProposal', aiActionProposalSchema);