const mongoose = require('mongoose');

const RELATION_TYPES = [
  'client_meeting',
  'meeting_decision',
  'decision_task',
  'meeting_task',
  'meeting_document',
  'task_document',
  'meeting_action',
  'action_outcome',
  'customer_action',
  'references',
  'follows',
  'blocks',
  'mentions',
];

const businessMemoryRelationSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    fromNodeId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessMemoryNode', required: true, index: true },
    toNodeId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessMemoryNode', required: true, index: true },
    relationType: { type: String, enum: RELATION_TYPES, required: true, index: true },
    weight: { type: Number, min: 0, max: 1, default: 0.7 },
    confidence: { type: Number, min: 0, max: 1, default: 0.75 },
    evidence: { type: String, default: '', trim: true, maxlength: 1200 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

businessMemoryRelationSchema.index({ companyId: 1, fromNodeId: 1, toNodeId: 1, relationType: 1 }, { unique: true });
businessMemoryRelationSchema.index({ companyId: 1, relationType: 1 });

const BusinessMemoryRelation = mongoose.model('BusinessMemoryRelation', businessMemoryRelationSchema);
module.exports = BusinessMemoryRelation;
module.exports.RELATION_TYPES = RELATION_TYPES;
