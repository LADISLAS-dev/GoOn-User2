const mongoose = require('mongoose');

const platformAnnouncementSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 160 },
  body: { type: String, required: true, trim: true, maxlength: 5000 },
  audience: { type: String, enum: ['all', 'users', 'professionals', 'admins'], default: 'all', index: true },
  severity: { type: String, enum: ['info', 'success', 'warning', 'critical'], default: 'info', index: true },
  startsAt: { type: Date, default: Date.now, index: true },
  endsAt: { type: Date, default: null, index: true },
  published: { type: Boolean, default: false, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

platformAnnouncementSchema.index({ published: 1, startsAt: -1 });

module.exports = mongoose.model('PlatformAnnouncement', platformAnnouncementSchema);
