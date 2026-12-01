const mongoose = require('mongoose');

const userCategoryInterestSignalSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    categoryId: { type: String, required: true, trim: true, maxlength: 36 },
    sourceEventId: { type: String, required: true, maxlength: 128 },
    delta: { type: Number, required: true, min: -100, max: 100 },
    occurredAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

userCategoryInterestSignalSchema.index({ userId: 1, categoryId: 1, sourceEventId: 1 }, { unique: true });
userCategoryInterestSignalSchema.index({ userId: 1, categoryId: 1, occurredAt: -1 });

module.exports = mongoose.model('UserCategoryInterestSignal', userCategoryInterestSignalSchema);