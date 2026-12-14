const mongoose = require('mongoose');

const merchantNotificationStateSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    notificationKey: { type: String, required: true, maxlength: 140 },
    readAt: { type: Date, default: null },
    dismissedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

merchantNotificationStateSchema.index({ companyId: 1, notificationKey: 1 }, { unique: true });

module.exports = mongoose.model('MerchantNotificationState', merchantNotificationStateSchema);
