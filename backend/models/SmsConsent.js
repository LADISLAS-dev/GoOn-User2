const mongoose = require('mongoose');

const smsConsentSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    phone: { type: String, required: true, trim: true, maxlength: 32, index: true },
    optedIn: { type: Boolean, default: false, index: true },
    source: { type: String, default: 'merchant', maxlength: 80 },
    consentAt: { type: Date, default: null },
    optOutAt: { type: Date, default: null },
    reason: { type: String, default: '', maxlength: 300 },
  },
  { timestamps: true }
);

smsConsentSchema.index({ companyId: 1, phone: 1 }, { unique: true });
smsConsentSchema.index({ phone: 1, optedIn: 1 });

module.exports = mongoose.model('SmsConsent', smsConsentSchema);
