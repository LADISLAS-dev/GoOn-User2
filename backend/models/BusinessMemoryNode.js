const mongoose = require('mongoose');

const NODE_TYPES = [
  'client',
  'meeting',
  'decision',
  'task',
  'document',
  'action',
  'outcome',
  'process',
  'preference',
  'insight',
];

const MEMORY_TIERS = ['short_term', 'long_term', 'strategic', 'operational', 'client'];

const businessMemoryNodeSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    nodeType: { type: String, enum: NODE_TYPES, required: true, index: true },
    memoryTier: { type: String, enum: MEMORY_TIERS, default: 'long_term', index: true },
    memoryLevel: { type: String, default: 'company', trim: true, maxlength: 30 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    summary: { type: String, default: '', trim: true, maxlength: 2000 },
    content: { type: String, default: '', maxlength: 60000 },
    contentEncrypted: { type: Boolean, default: false },
    sensitive: { type: Boolean, default: false },
    sourceType: { type: String, default: 'manual', trim: true, maxlength: 60, index: true },
    sourceId: { type: String, default: '', trim: true, maxlength: 120, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null, index: true },
    taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessTask', default: null },
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessDocument', default: null },
    actionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AIAgentAction', default: null },
    outcomeId: { type: String, default: '', trim: true, maxlength: 120 },
    importance: { type: Number, min: 0, max: 1, default: 0.6 },
    confidence: { type: Number, min: 0, max: 1, default: 0.75 },
    tags: { type: [String], default: [] },
    status: { type: String, enum: ['active', 'archived'], default: 'active', index: true },
    encryptionKeyId: { type: String, default: '' },
    lastAccessedAt: { type: Date, default: null },
    accessCount: { type: Number, default: 0, min: 0 },
    validFrom: { type: Date, default: Date.now },
    expiresAt: { type: Date, default: null, index: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

businessMemoryNodeSchema.index({ companyId: 1, nodeType: 1, status: 1 });
businessMemoryNodeSchema.index({ companyId: 1, customerId: 1, status: 1 });
businessMemoryNodeSchema.index({ companyId: 1, memoryTier: 1, status: 1 });
businessMemoryNodeSchema.index({ companyId: 1, sourceType: 1, sourceId: 1, nodeType: 1 });

const BusinessMemoryNode = mongoose.model('BusinessMemoryNode', businessMemoryNodeSchema);
module.exports = BusinessMemoryNode;
module.exports.NODE_TYPES = NODE_TYPES;
module.exports.MEMORY_TIERS = MEMORY_TIERS;
