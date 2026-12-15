const mongoose = require('mongoose');

const paymentRefundSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ['stripe', 'paypal'], required: true, index: true },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 200 },
    status: {
      type: String,
      enum: ['pending', 'succeeded', 'failed', 'pending_provider'],
      default: 'pending',
      index: true,
    },
    refundId: { type: String, default: '', trim: true, maxlength: 200 },
    transactionId: { type: String, default: '', trim: true, maxlength: 200 },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'SalesOrder', default: null, index: true },
    appointmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment', default: null, index: true },
    paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'SalesOrderPayment', default: null },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    merchantName: { type: String, default: '', trim: true, maxlength: 160 },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    amountMinor: { type: Number, required: true, min: 1 },
    currency: { type: String, required: true, uppercase: true, minlength: 3, maxlength: 3 },
    reason: { type: String, default: '', trim: true, maxlength: 300 },
    failureMessage: { type: String, default: '', trim: true, maxlength: 300 },
    providerPayload: { type: mongoose.Schema.Types.Mixed, default: null, select: false },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

paymentRefundSchema.index({ provider: 1, idempotencyKey: 1 }, { unique: true });
paymentRefundSchema.index({ companyId: 1, createdAt: -1 });
paymentRefundSchema.index({ orderId: 1, createdAt: -1 });
paymentRefundSchema.index({ appointmentId: 1, createdAt: -1 });

module.exports = mongoose.model('PaymentRefund', paymentRefundSchema);
