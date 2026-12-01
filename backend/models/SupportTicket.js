const mongoose = require('mongoose');

const attachmentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 180 },
  mimeType: { type: String, required: true, trim: true, maxlength: 100 },
  format: { type: String, required: true, trim: true, maxlength: 12 },
  sizeBytes: { type: Number, required: true, min: 1, max: 10 * 1024 * 1024 },
  publicId: { type: String, required: true, select: false },
}, { _id: true });

const messageSchema = new mongoose.Schema({
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  authorType: { type: String, enum: ['client', 'professional', 'support'], required: true },
  body: { type: String, default: '', trim: true, maxlength: 5000 },
  attachments: { type: [attachmentSchema], default: [] },
  createdAt: { type: Date, default: Date.now },
}, { _id: true });

const eventSchema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  actorType: { type: String, enum: ['client', 'professional', 'support', 'system'], required: true },
  action: { type: String, required: true, trim: true, maxlength: 48 },
  fromStatus: { type: String, default: '', maxlength: 32 },
  toStatus: { type: String, default: '', maxlength: 32 },
  details: { type: String, default: '', trim: true, maxlength: 240 },
  createdAt: { type: Date, default: Date.now },
}, { _id: true });

const supportTicketSchema = new mongoose.Schema({
  requesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  requesterType: { type: String, enum: ['client', 'professional'], required: true, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  relatedEntityType: { type: String, enum: ['', 'order', 'payment', 'store'], default: '' },
  relatedEntityId: { type: String, default: '', trim: true, maxlength: 128 },
  category: {
    type: String,
    enum: [
      'account', 'order', 'payment', 'refund', 'store', 'products',
      'services', 'business_profile', 'technical', 'general',
    ],
    required: true,
  },
  subject: { type: String, required: true, trim: true, maxlength: 120 },
  status: {
    type: String,
    enum: ['new', 'open', 'awaiting_support', 'awaiting_requester', 'resolved', 'closed'],
    default: 'new',
    index: true,
  },
  priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal', index: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  messages: { type: [messageSchema], default: [] },
  events: { type: [eventSchema], default: [] },
  lastActivityAt: { type: Date, default: Date.now, index: true },
  resolvedAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
}, { timestamps: true });

supportTicketSchema.index({ requesterId: 1, requesterType: 1, lastActivityAt: -1 });
supportTicketSchema.index({ companyId: 1, lastActivityAt: -1 });
supportTicketSchema.index({ status: 1, priority: 1, lastActivityAt: -1 });
supportTicketSchema.index({ 'events.action': 1, createdAt: -1 });

module.exports = mongoose.model('SupportTicket', supportTicketSchema);