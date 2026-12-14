const mongoose = require('mongoose');

const feedbackEntrySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  audience: { type: String, enum: ['user', 'merchant', 'admin'], default: 'user', index: true },
  type: {
    type: String,
    enum: ['rating', 'review', 'suggestion', 'bug', 'nps', 'satisfaction', 'feature_vote'],
    required: true,
    index: true,
  },
  score: { type: Number, default: null, min: 0, max: 10 },
  title: { type: String, default: '', trim: true, maxlength: 160 },
  message: { type: String, default: '', trim: true, maxlength: 4000 },
  status: { type: String, enum: ['new', 'reviewing', 'planned', 'resolved', 'closed'], default: 'new', index: true },
  featureKey: { type: String, default: '', trim: true, maxlength: 80, index: true },
  votes: { type: Number, default: 0, min: 0 },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

feedbackEntrySchema.index({ type: 1, status: 1, createdAt: -1 });
feedbackEntrySchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('FeedbackEntry', feedbackEntrySchema);
