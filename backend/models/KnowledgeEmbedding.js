const mongoose = require('mongoose');

const knowledgeEmbeddingSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'KnowledgeDocument', required: true, index: true },
    chunkId: { type: mongoose.Schema.Types.ObjectId, ref: 'KnowledgeChunk', required: true, index: true },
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

knowledgeEmbeddingSchema.index({ companyId: 1, chunkId: 1 }, { unique: true });
knowledgeEmbeddingSchema.index({ companyId: 1, documentId: 1, status: 1 });

const KnowledgeEmbedding = mongoose.model('KnowledgeEmbedding', knowledgeEmbeddingSchema);
module.exports = KnowledgeEmbedding;
