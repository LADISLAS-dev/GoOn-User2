const mongoose = require('mongoose');

const phoneVerificationSchema = new mongoose.Schema(
  {
    phoneNumber: { type: String, required: true, index: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PhoneVerification', phoneVerificationSchema);
