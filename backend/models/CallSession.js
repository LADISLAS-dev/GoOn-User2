const mongoose = require('mongoose');

const callSessionSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    callerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    callType: {
      type: String,
      enum: ['video', 'audio'],
      default: 'video',
    },
    roomUrl: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['ringing', 'accepted', 'declined', 'ended', 'missed'],
      default: 'ringing',
      index: true,
    },
    messageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    invitedUserIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    acceptedAt: { type: Date, default: null },
    declinedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

callSessionSchema.index({ receiverId: 1, status: 1, createdAt: -1 });
callSessionSchema.index({ callerId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('CallSession', callSessionSchema);
