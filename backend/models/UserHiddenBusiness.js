const mongoose = require('mongoose');

const userHiddenBusinessSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    hiddenAt: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

userHiddenBusinessSchema.index({ userId: 1, companyId: 1 }, { unique: true });
userHiddenBusinessSchema.index({ userId: 1, hiddenAt: -1 });

module.exports = mongoose.model('UserHiddenBusiness', userHiddenBusinessSchema);