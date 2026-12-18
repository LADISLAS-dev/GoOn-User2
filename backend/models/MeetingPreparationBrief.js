const mongoose = require('mongoose');

const meetingPreparationBriefSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    appointmentId: { type: String, default: '', trim: true, maxlength: 120, index: true },
    referenceKey: { type: String, default: '', trim: true, maxlength: 160 },
    meetingSessionId: { type: String, default: '', trim: true, maxlength: 120 },
    title: { type: String, default: 'Rendez-vous', trim: true, maxlength: 200 },
    personName: { type: String, default: '', trim: true, maxlength: 160 },
    personSummary: { type: String, default: '', trim: true, maxlength: 2000 },
    exchangeHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
    previousAppointments: { type: [mongoose.Schema.Types.Mixed], default: [] },
    lastDecisions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    keyPoints: { type: [mongoose.Schema.Types.Mixed], default: [] },
    objectives: { type: [mongoose.Schema.Types.Mixed], default: [] },
    recommendedQuestions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    risks: { type: [mongoose.Schema.Types.Mixed], default: [] },
    opportunities: { type: [mongoose.Schema.Types.Mixed], default: [] },
    completeness: { type: mongoose.Schema.Types.Mixed, default: () => ({ complete: true }) },
    generatedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

meetingPreparationBriefSchema.index({ userId: 1, referenceKey: 1 }, { unique: true });
meetingPreparationBriefSchema.index({ userId: 1, appointmentId: 1, generatedAt: -1 });

module.exports = mongoose.model('MeetingPreparationBrief', meetingPreparationBriefSchema);
