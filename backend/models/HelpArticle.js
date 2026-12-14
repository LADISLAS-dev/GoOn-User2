const mongoose = require('mongoose');

const helpArticleSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true, trim: true, maxlength: 120 },
  category: { type: String, required: true, trim: true, maxlength: 40, index: true },
  audience: { type: String, enum: ['all', 'user', 'merchant', 'admin'], default: 'all', index: true },
  locale: { type: String, enum: ['fr', 'en'], default: 'fr', index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  summary: { type: String, default: '', trim: true, maxlength: 320 },
  body: { type: String, default: '', trim: true, maxlength: 8000 },
  steps: { type: [String], default: [] },
  videoUrl: { type: String, default: '', trim: true, maxlength: 2048 },
  published: { type: Boolean, default: true, index: true },
  sortOrder: { type: Number, default: 0 },
}, { timestamps: true });

helpArticleSchema.index({ published: 1, category: 1, sortOrder: 1 });
helpArticleSchema.index({ title: 'text', summary: 'text', body: 'text' });

module.exports = mongoose.model('HelpArticle', helpArticleSchema);
