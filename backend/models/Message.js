const mongoose = require('mongoose');

const messageReplySchema = new mongoose.Schema(
  {
    messageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    senderName: { type: String, default: '' },
    text: { type: String, default: '' },
    callUrl: { type: String, default: null },
    callType: { type: String, default: null },
    attachmentName: { type: String, default: null },
    attachmentMime: { type: String, default: null },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    text: {
      type: String,
      default: '',
      trim: true,
    },
    callUrl: {
      type: String,
      default: null,
    },
    callType: {
      type: String,
      enum: ['video', 'audio'],
      default: 'video',
    },
    attachmentUrl: {
      type: String,
      default: null,
    },
    attachmentName: {
      type: String,
      default: null,
    },
    attachmentMime: {
      type: String,
      default: null,
    },
    attachmentSize: {
      type: Number,
      default: null,
    },
    editedAt: {
      type: Date,
      default: null,
    },
    replyTo: {
      type: messageReplySchema,
      default: null,
    },
  },
  { timestamps: true }
);

messageSchema.pre('validate', function ensureMessageContent(next) {
  const hasText = typeof this.text === 'string' && this.text.trim().length > 0;
  const hasAttachment = typeof this.attachmentUrl === 'string' && this.attachmentUrl.trim().length > 0;
  const hasCall = typeof this.callUrl === 'string' && this.callUrl.trim().length > 0;

  if (!hasText && !hasAttachment && !hasCall) {
    return next(new Error('Message must include text, an attachment or a video call'));
  }

  return next();
});

module.exports = mongoose.model('Message', messageSchema);