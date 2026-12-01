const mongoose = require('mongoose');

const businessFollowerSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    notificationsEnabled: { type: Boolean, default: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

businessFollowerSchema.index({ companyId: 1, userId: 1 }, { unique: true });
businessFollowerSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('BusinessFollower', businessFollowerSchema);