const mongoose = require('mongoose');

const dailyBriefSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    dateKey: { type: String, required: true, trim: true, maxlength: 10, index: true },
    timezoneOffsetMinutes: { type: Number, default: 0, min: -840, max: 840 },
    status: { type: String, enum: ['ready', 'partial', 'failed'], default: 'ready', index: true },
    trigger: { type: String, enum: ['manual', 'scheduled', 'api'], default: 'api' },
    idempotencyKey: { type: String, default: '', trim: true, maxlength: 180 },
    summary: { type: String, default: '', trim: true, maxlength: 2000 },
    sections: {
      agenda: { type: [mongoose.Schema.Types.Mixed], default: [] },
      meetings: { type: [mongoose.Schema.Types.Mixed], default: [] },
      clientsToContact: { type: [mongoose.Schema.Types.Mixed], default: [] },
      criticalTasks: { type: [mongoose.Schema.Types.Mixed], default: [] },
      followUps: { type: [mongoose.Schema.Types.Mixed], default: [] },
      opportunities: { type: [mongoose.Schema.Types.Mixed], default: [] },
      risks: { type: [mongoose.Schema.Types.Mixed], default: [] },
      usefulDocuments: { type: [mongoose.Schema.Types.Mixed], default: [] },
      recommendations: { type: [mongoose.Schema.Types.Mixed], default: [] },
    },
    metrics: { type: mongoose.Schema.Types.Mixed, default: {} },
    productivityScore: { type: Number, min: 0, max: 100, default: 0 },
    completeness: { type: mongoose.Schema.Types.Mixed, default: {} },
    generatedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

dailyBriefSchema.index({ companyId: 1, userId: 1, dateKey: 1 }, { unique: true });
dailyBriefSchema.index({ companyId: 1, userId: 1, createdAt: -1 });
dailyBriefSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('DailyBrief', dailyBriefSchema);
