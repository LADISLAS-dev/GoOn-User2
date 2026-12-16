const mongoose = require('mongoose');

const serviceSelectionSchema = new mongoose.Schema({
  serviceId: { type: String, default: '' },
  name: { type: String, default: '' },
  quantity: { type: Number, min: 1, max: 10, default: 1 },
  categoryId: { type: String, default: '' },
  category: { type: String, default: '' },
  price: { type: Number, default: null },
  selectedImage: { type: String, default: '' },
}, { _id: false });

const appointmentSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
    },

    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    message: {
      type: String,
      required: true,
    },

    date: String,

    marketplaceListingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketplaceListing', default: null },

    serviceSelection: { type: serviceSelectionSchema, default: undefined },
    serviceSelections: { type: [serviceSelectionSchema], default: [] },
    rentalDetails: {
      pickupAt: { type: Date, default: null },
      returnAt: { type: Date, default: null },
      pickupLocation: { type: String, default: '', trim: true, maxlength: 500 },
      rentalDays: { type: Number, min: 1, max: 365, default: null },
    },
    paymentMethod: { type: String, enum: ['', 'stripe', 'paypal'], default: '' },
    paymentStatus: { type: String, enum: ['unpaid', 'authorized', 'paid', 'failed', 'voided', 'partially_refunded', 'refunded'], default: 'unpaid' },
    // totalMinor is the amount charged online (deposit when one is configured, full price otherwise).
    totalMinor: { type: Number, min: 0, default: 0 },
    // Full service price, kept for display when an online deposit is charged.
    serviceTotalMinor: { type: Number, min: 0, default: 0 },
    depositMinor: { type: Number, min: 0, default: 0 },
    paidMinor: { type: Number, min: 0, default: 0 },
    refundedMinor: { type: Number, min: 0, default: 0 },
    currency: { type: String, uppercase: true, default: 'USD' },
    stripeCheckoutSessionId: { type: String, default: '', trim: true },
    stripePaymentIntentId: { type: String, default: '', trim: true },
    stripeAccountId: { type: String, default: '', trim: true },
    stripeMode: { type: String, enum: ['test', 'live'], default: null },
    stripeApplicationFeeMinor: { type: Number, min: 0, default: 0 },
    paypalOrderId: { type: String, default: '', trim: true },
    paypalAuthorizationId: { type: String, default: '', trim: true },

    type: {
      type: String,
      default: 'appointment',
    },

    status: {
      type: String,
      default: 'pending', // pending | accepted | rejected | completed | cancelled | no_show
    },

    cancellationReason: {
      type: String,
      default: '',
    },

    rescheduledAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

appointmentSchema.index({ companyId: 1, marketplaceListingId: 1, createdAt: -1 });
appointmentSchema.index({ companyId: 1, createdAt: -1 });
appointmentSchema.index({ companyId: 1, senderId: 1, createdAt: -1 });
appointmentSchema.index({ senderId: 1, createdAt: -1 });
appointmentSchema.index({ receiverId: 1, createdAt: -1 });
appointmentSchema.index({ status: 1, date: 1 });

module.exports = mongoose.model('Appointment', appointmentSchema);