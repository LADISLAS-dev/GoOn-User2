const mongoose = require('mongoose');

const systemChangeSchema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  area: { type: String, required: true, trim: true, maxlength: 60, index: true },
  action: { type: String, required: true, trim: true, maxlength: 80, index: true },
  target: { type: String, default: '', trim: true, maxlength: 160 },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
  reason: { type: String, default: '', trim: true, maxlength: 500 },
}, { timestamps: true });

systemChangeSchema.index({ createdAt: -1 });

module.exports = mongoose.model('SystemChange', systemChangeSchema);
