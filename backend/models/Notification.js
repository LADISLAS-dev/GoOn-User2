const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
    },

    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      default: null,
    },

    targetType: {
      type: String,
      enum: ['BUSINESS', 'BUSINESS_EVENT', 'PRODUCT', 'PROMOTION', 'APPOINTMENT', 'ORDER', 'CONVERSATION', 'DISCOVERY', 'SUPPORT'],
      default: null,
    },

    targetId: { type: String, default: '', maxlength: 128 },
    deepLink: { type: String, default: '', maxlength: 512 },
    imageUrl: { type: String, default: '', maxlength: 2048 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },

    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
    },

    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: function isSenderRequired() { return this.senderType !== 'system'; },
    },

    senderType: { type: String, enum: ['user', 'system'], default: 'user' },
    senderName: { type: String, default: '', trim: true, maxlength: 80 },

    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    title: String,

    message: {
      type: String,
      required: true,
    },

    type: {
      type: String,
      default: 'message', // message | appointment
    },
    priority: { type: String, enum: ['low', 'normal', 'high', 'critical'], default: 'normal' },

    status: {
      type: String,
      default: 'pending', // pending | accepted | rejected
    },

    read: {
      type: Boolean,
      default: false,
    },
    readAt: { type: Date, default: null },
    openedAt: { type: Date, default: null },

    date: String, // appointment date optional

    errorMessage: {
      type: String,
      default: null,
    },

    deliveryState: {
      type: String,
      default: 'pending', // pending | sent | failed | digest_queued | digest_sent
    },

    deliveryUncertain: {
      type: Boolean,
      default: false,
    },

    digestQueuedAt: {
      type: Date,
      default: null,
    },

    digestSentAt: {
      type: Date,
      default: null,
    },

    idempotencyKey: {
      type: String,
      maxlength: 256,
    },
  },
  { timestamps: true }
);

notificationSchema.index(
  { receiverId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
notificationSchema.index({ receiverId: 1, companyId: 1, type: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);