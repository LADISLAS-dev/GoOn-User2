const mongoose = require('mongoose');

const intelligenceActionSchema = new mongoose.Schema(
  {
    actionId: { type: String, required: true, trim: true, maxlength: 80 },
    task: { type: String, required: true, trim: true, maxlength: 300 },
    owner: { type: String, default: '', trim: true, maxlength: 120 },
    deadline: { type: String, default: '', trim: true, maxlength: 120 },
    dueAt: { type: Date, default: null },
    priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
    status: { type: String, enum: ['todo', 'in_progress', 'blocked', 'done', 'cancelled'], default: 'todo' },
    confidence: { type: Number, min: 0, max: 1, default: 0.5 },
    evidence: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { _id: false }
);

const intelligenceDecisionSchema = new mongoose.Schema(
  {
    decisionId: { type: String, required: true, trim: true, maxlength: 80 },
    decision: { type: String, required: true, trim: true, maxlength: 400 },
    date: { type: Date, default: null },
    confidence: { type: Number, min: 0, max: 1, default: 0.5 },
    participants: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
    evidence: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { _id: false }
);

const intelligenceRiskSchema = new mongoose.Schema(
  {
    riskId: { type: String, required: true, trim: true, maxlength: 80 },
    category: {
      type: String,
      enum: ['budget', 'retard', 'conflit', 'juridique', 'insatisfaction_client', 'blocage_technique', 'dependance', 'risque_financier', 'autre'],
      default: 'autre',
    },
    description: { type: String, required: true, trim: true, maxlength: 400 },
    severity: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
    impact: { type: String, default: '', trim: true, maxlength: 300 },
    confidence: { type: Number, min: 0, max: 1, default: 0.5 },
    evidence: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { _id: false }
);

const intelligenceOpportunitySchema = new mongoose.Schema(
  {
    opportunityId: { type: String, required: true, trim: true, maxlength: 80 },
    type: {
      type: String,
      enum: ['vente', 'upsell', 'partenariat', 'nouveau_projet', 'fidelisation', 'recommandation', 'expansion', 'autre'],
      default: 'autre',
    },
    description: { type: String, required: true, trim: true, maxlength: 400 },
    potentialValue: { type: String, default: '', trim: true, maxlength: 160 },
    confidence: { type: Number, min: 0, max: 1, default: 0.5 },
    evidence: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { _id: false }
);

const meetingIntelligenceSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingSession', required: true, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    sourceTranscriptId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingTranscript', default: null },
    sourceRecordingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetingRecording', default: null },
    status: { type: String, enum: ['pending', 'processing', 'ready', 'failed'], default: 'pending', index: true },
    language: { type: String, default: 'fr', trim: true, maxlength: 8 },
    preprocessing: { type: mongoose.Schema.Types.Mixed, default: {} },
    understanding: { type: mongoose.Schema.Types.Mixed, default: {} },
    summaries: { type: mongoose.Schema.Types.Mixed, default: {} },
    actions: { type: [intelligenceActionSchema], default: [] },
    decisions: { type: [intelligenceDecisionSchema], default: [] },
    risks: { type: [intelligenceRiskSchema], default: [] },
    opportunities: { type: [intelligenceOpportunitySchema], default: [] },
    followUps: { type: mongoose.Schema.Types.Mixed, default: {} },
    crm: { type: mongoose.Schema.Types.Mixed, default: {} },
    coach: { type: mongoose.Schema.Types.Mixed, default: {} },
    insights: { type: mongoose.Schema.Types.Mixed, default: {} },
    privacy: { type: mongoose.Schema.Types.Mixed, default: {} },
    memoryIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'MeetingMemory' }], default: [] },
    stages: { type: mongoose.Schema.Types.Mixed, default: {} },
    eventsSent: { type: [String], default: [] },
    provider: { type: String, default: '', trim: true, maxlength: 60 },
    model: { type: String, default: '', trim: true, maxlength: 80 },
    confidence: { type: Number, default: null, min: 0, max: 1 },
    errorMessage: { type: String, default: '', maxlength: 500 },
    generatedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

meetingIntelligenceSchema.index({ companyId: 1, meetingId: 1 }, { unique: true });
meetingIntelligenceSchema.index({ companyId: 1, status: 1, updatedAt: -1 });
meetingIntelligenceSchema.index({ companyId: 1, customerId: 1, createdAt: -1 });

module.exports = mongoose.model('MeetingIntelligence', meetingIntelligenceSchema);
