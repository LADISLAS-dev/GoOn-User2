const mongoose = require('mongoose');

const memoryEmbeddingSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    nodeId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessMemoryNode', required: true, index: true },
    nodeType: { type: String, default: '', trim: true, maxlength: 40 },
    memoryTier: { type: String, default: 'long_term', trim: true, maxlength: 30 },
    provider: { type: String, default: 'local', trim: true, maxlength: 40 },
    model: { type: String, default: 'hash-embedding-v1', trim: true, maxlength: 80 },
    dimensions: { type: Number, default: 64, min: 1 },
    vector: { type: [Number], default: [] },
    contentHash: { type: String, default: '', trim: true, maxlength: 80 },
    status: { type: String, enum: ['active', 'stale'], default: 'active', index: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true }
);

memoryEmbeddingSchema.index({ companyId: 1, nodeId: 1 }, { unique: true });
memoryEmbeddingSchema.index({ companyId: 1, status: 1 });

const MemoryEmbedding = mongoose.model('MemoryEmbedding', memoryEmbeddingSchema);
module.exports = MemoryEmbedding;
