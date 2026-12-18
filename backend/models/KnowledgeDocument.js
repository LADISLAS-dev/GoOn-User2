const mongoose = require('mongoose');

const SOURCE_TYPES = ['meeting', 'document', 'customer', 'task', 'email', 'appointment', 'action', 'memory', 'manual'];

const knowledgeDocumentSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    title: { type: String, required: true, trim: true, maxlength: 220 },
    sourceType: { type: String, enum: SOURCE_TYPES, required: true, index: true },
    sourceId: { type: String, default: '', trim: true, maxlength: 120, index: true },
    content: { type: String, default: '', maxlength: 200000 },
    summary: { type: String, default: '', trim: true, maxlength: 2000 },
    language: { type: String, default: 'fr', trim: true, maxlength: 10 },
    tags: { type: [String], default: [] },
    sensitivity: { type: String, enum: ['public', 'internal', 'confidential', 'restricted'], default: 'internal', index: true },
    privacyProfileKey: { type: String, default: 'standard', trim: true, maxlength: 30 },
    status: { type: String, enum: ['pending', 'indexed', 'failed', 'archived'], default: 'pending', index: true },
    chunkCount: { type: Number, default: 0, min: 0 },
    contentHash: { type: String, default: '', trim: true, maxlength: 80, index: true },
    indexedAt: { type: Date, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true }
);

knowledgeDocumentSchema.index({ companyId: 1, sourceType: 1, sourceId: 1 });
knowledgeDocumentSchema.index({ companyId: 1, status: 1, updatedAt: -1 });

const KnowledgeDocument = mongoose.model('KnowledgeDocument', knowledgeDocumentSchema);
module.exports = KnowledgeDocument;
module.exports.SOURCE_TYPES = SOURCE_TYPES;
