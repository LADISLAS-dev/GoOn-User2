const mongoose = require('mongoose');

const aiMessageSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'AIConversation', required: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ['user', 'assistant'], required: true },
  content: { type: String, required: true, trim: true, maxlength: 3000 },
  retentionExpiresAt: { type: Date, required: true },
}, { timestamps: true });

aiMessageSchema.index({ conversationId: 1, createdAt: 1 });
aiMessageSchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AIMessage', aiMessageSchema);