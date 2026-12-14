const mongoose = require('mongoose');

const appointmentAppreciationSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
      index: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    reviewerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    reviewedUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    liked: {
      type: Boolean,
      required: true,
    },
    rating: {
      type: Number,
      min: 1,
      max: 5,
      default: null,
    },
    comment: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    businessResponse: { type: String, default: '', trim: true, maxlength: 500 },
    businessRespondedAt: { type: Date, default: null },
    businessResponderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    hiddenAt: { type: Date, default: null },
    hiddenBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reportedAt: { type: Date, default: null },
    reportReason: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

appointmentAppreciationSchema.index(
  { appointmentId: 1, reviewerId: 1 },
  { unique: true }
);
appointmentAppreciationSchema.index({ companyId: 1, createdAt: -1 });
appointmentAppreciationSchema.index({ companyId: 1, rating: 1 });

module.exports = mongoose.model('AppointmentAppreciation', appointmentAppreciationSchema);
