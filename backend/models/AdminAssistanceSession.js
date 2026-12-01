const mongoose = require('mongoose');

const adminAssistanceSessionSchema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  targetType: { type: String, enum: ['company', 'user'], default: 'company', required: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  reason: { type: String, required: true, trim: true, minlength: 8, maxlength: 500 },
  expiresAt: { type: Date, required: true },
  endedAt: { type: Date, default: null },
}, {
  timestamps: true,
  validateBeforeSave: true,
});

adminAssistanceSessionSchema.pre('validate', function validateTarget(next) {
  const hasCompany = Boolean(this.companyId);
  const hasUser = Boolean(this.userId);
  if (hasCompany === hasUser || (this.targetType === 'company') !== hasCompany) {
    this.invalidate('targetType', 'Une session doit cibler exactement un compte ou une boutique.');
  }
  next();
});

module.exports = mongoose.model('AdminAssistanceSession', adminAssistanceSessionSchema);