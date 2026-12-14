const mongoose = require('mongoose');

const betaTesterSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 254, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  status: { type: String, enum: ['invited', 'active', 'removed'], default: 'invited', index: true },
  cohort: { type: String, default: 'launch', trim: true, maxlength: 40 },
  notes: { type: String, default: '', trim: true, maxlength: 1000 },
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  activatedAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('BetaTester', betaTesterSchema);
