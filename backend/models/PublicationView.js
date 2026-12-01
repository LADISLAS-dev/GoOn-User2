const mongoose = require('mongoose');

const publicationViewSchema = new mongoose.Schema({
  kind: { type: String, enum: ['promotion', 'banner'], required: true },
  publicationId: { type: mongoose.Schema.Types.ObjectId, required: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  viewedAt: { type: Date, default: Date.now, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

publicationViewSchema.index({ kind: 1, publicationId: 1, userId: 1 }, { unique: true });
publicationViewSchema.index({ kind: 1, companyId: 1, publicationId: 1 });
publicationViewSchema.index({ kind: 1, ownerId: 1, publicationId: 1 });

module.exports = mongoose.model('PublicationView', publicationViewSchema);