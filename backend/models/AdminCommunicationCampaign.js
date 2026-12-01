const mongoose = require('mongoose');

const communicationCampaignSchema = new mongoose.Schema({
  channel: { type: String, enum: ['email', 'push'], required: true, index: true },
  audience: { type: String, enum: ['all', 'users', 'professionals', 'individual'], required: true },
  recipientIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 5000 },
  mediaUrl: { type: String, default: '', trim: true, maxlength: 2048 },
  mediaType: { type: String, enum: ['none', 'image', 'video'], default: 'none' },
  status: { type: String, enum: ['draft', 'queued', 'sending', 'completed', 'partial', 'failed', 'uncertain'], default: 'draft', index: true },
  totalRecipients: { type: Number, default: 0 },
  processedRecipients: { type: Number, default: 0 },
  deliveredCount: { type: Number, default: 0 },
  failedCount: { type: Number, default: 0 },
  skippedCount: { type: Number, default: 0 },
  pushFailedCount: { type: Number, default: 0 },
  lastError: { type: String, default: '', maxlength: 500 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  startedAt: { type: Date, default: null },
  finishedAt: { type: Date, default: null },
  leaseExpiresAt: { type: Date, default: null, index: true },
}, { timestamps: true });

communicationCampaignSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model('AdminCommunicationCampaign', communicationCampaignSchema);