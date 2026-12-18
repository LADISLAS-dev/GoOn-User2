const mongoose = require('mongoose');

const MEMORY_LEVELS = ['short_term', 'working', 'long_term'];

const personalMemorySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    level: { type: String, enum: MEMORY_LEVELS, default: 'short_term', index: true },
    category: { type: String, default: 'general', trim: true, maxlength: 60 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    content: { type: String, required: true, trim: true, maxlength: 4000 },
    sourceType: { type: String, default: 'manual', trim: true, maxlength: 60 },
    sourceId: { type: String, default: '', trim: true, maxlength: 120 },
    importance: { type: Number, min: 0, max: 1, default: 0.5 },
    confidence: { type: Number, min: 0, max: 1, default: 0.75 },
    tags: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
    sensitive: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null, index: true },
    lastAccessedAt: { type: Date, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true }
);

personalMemorySchema.index({ userId: 1, level: 1, updatedAt: -1 });
personalMemorySchema.index({ userId: 1, sourceType: 1, sourceId: 1 });

module.exports = mongoose.model('PersonalMemory', personalMemorySchema);
module.exports.MEMORY_LEVELS = MEMORY_LEVELS;
