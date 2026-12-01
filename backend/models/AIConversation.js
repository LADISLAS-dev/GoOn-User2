const mongoose = require('mongoose');

const aiConversationSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true, maxlength: 80 },
  lastMessagePreview: { type: String, default: '', trim: true, maxlength: 180 },
  retentionExpiresAt: { type: Date, required: true },
}, { timestamps: true });

aiConversationSchema.index({ companyId: 1, ownerId: 1, updatedAt: -1 });
aiConversationSchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AIConversation', aiConversationSchema);