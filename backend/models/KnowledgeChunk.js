const mongoose = require('mongoose');

const knowledgeChunkSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'KnowledgeDocument', required: true, index: true },
    chunkIndex: { type: Number, required: true, min: 0 },
    content: { type: String, required: true, maxlength: 20000 },
    contentHash: { type: String, default: '', trim: true, maxlength: 80 },
    charCount: { type: Number, default: 0, min: 0 },
    keywords: { type: [String], default: [] },
    embeddingStatus: { type: String, enum: ['pending', 'indexed', 'failed'], default: 'pending' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true }
);

knowledgeChunkSchema.index({ companyId: 1, documentId: 1, chunkIndex: 1 }, { unique: true });
knowledgeChunkSchema.index({ companyId: 1, documentId: 1 });

const KnowledgeChunk = mongoose.model('KnowledgeChunk', knowledgeChunkSchema);
module.exports = KnowledgeChunk;
