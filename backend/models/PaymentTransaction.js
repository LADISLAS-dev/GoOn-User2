const mongoose = require('mongoose');

// Payment ledger used for idempotence. `amount` is stored in minor currency units
// (same convention as SalesOrder.totalMinor and SalesOrderPayment.amountMinor).
const paymentTransactionSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ['stripe', 'paypal'], required: true, index: true },
    externalId: { type: String, default: '', trim: true, maxlength: 200 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 200 },
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, required: true, uppercase: true, minlength: 3, maxlength: 3 },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'SalesOrder', default: null, index: true },
    appointmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment', default: null, index: true },
    merchantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    status: {
      type: String,
      enum: ['pending', 'authorized', 'captured', 'voided', 'failed', 'partially_refunded', 'refunded'],
      default: 'pending',
      index: true,
    },
  },
  { timestamps: true }
);

paymentTransactionSchema.index({ idempotencyKey: 1 }, { unique: true });
paymentTransactionSchema.index({ provider: 1, externalId: 1 });
paymentTransactionSchema.index({ provider: 1, orderId: 1, status: 1 });
paymentTransactionSchema.index({ provider: 1, appointmentId: 1, status: 1 });

module.exports = mongoose.model('PaymentTransaction', paymentTransactionSchema);
