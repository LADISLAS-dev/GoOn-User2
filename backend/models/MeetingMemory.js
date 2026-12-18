const mongoose = require('mongoose');

const meetingMemorySchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', default: null, index: true },
    kind: {
      type: String,
      enum: ['summary', 'decision', 'task', 'preference', 'important_info', 'relation', 'other'],
      default: 'summary',
      index: true,
    },
    title: { type: String, default: '', trim: true, maxlength: 160 },
    // Phase 3 — Enterprise Memory levels. Legacy rows without a level are treated as company scope.
    memoryLevel: { type: String, enum: ['personal', 'team', 'company', 'client'], default: 'company', index: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    teamId: { type: String, default: '', trim: true, maxlength: 80, index: true },
    sensitive: { type: Boolean, default: false, index: true },
    source: { type: String, enum: ['meeting', 'manual', 'automation', 'import'], default: 'meeting' },
    content: { type: String, required: true, trim: true, maxlength: 12000 },
    encrypted: { type: Boolean, default: false },
    encryptionVersion: { type: Number, default: null },
    status: { type: String, enum: ['active', 'resolved', 'stale', 'archived'], default: 'active', index: true },
    confidence: { type: Number, default: null, min: 0, max: 1 },
    importance: { type: Number, default: 0.5, min: 0, max: 1 },
    tags: { type: [{ type: String, trim: true, maxlength: 32 }], default: [] },
    sourceSegmentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'MeetingTranscriptSegment' }],
    contentHash: { type: String, default: '', maxlength: 64 },
    embedding: { type: [Number], default: undefined, select: false },
    embeddingModel: { type: String, default: '', trim: true, maxlength: 60 },
    validFrom: { type: Date, default: null },
    supersededBy: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingMemory', default: null },
    retentionExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingMemorySchema.index({ companyId: 1, customerId: 1, status: 1, createdAt: -1 });
meetingMemorySchema.index({ companyId: 1, kind: 1, status: 1 });
meetingMemorySchema.index({ companyId: 1, contentHash: 1 });
meetingMemorySchema.index({ companyId: 1, memoryLevel: 1, ownerId: 1, status: 1 });
meetingMemorySchema.index({ companyId: 1, memoryLevel: 1, teamId: 1, status: 1 });
meetingMemorySchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('MeetingMemory', meetingMemorySchema);
