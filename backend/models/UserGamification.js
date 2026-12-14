const mongoose = require('mongoose');

const historyEntrySchema = new mongoose.Schema({
  type: { type: String, enum: ['level', 'badge', 'mission', 'streak', 'challenge', 'bonus'], required: true },
  title: { type: String, required: true, maxlength: 160 },
  key: { type: String, default: '', maxlength: 80 },
  points: { type: Number, default: 0, min: 0 },
  at: { type: Date, default: Date.now },
}, { _id: false });

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  lifetimePoints: { type: Number, default: 0, min: 0 },
  levelKey: { type: String, default: 'explorer', maxlength: 40, index: true },
  levelSince: { type: Date, default: Date.now },
  streak: {
    current: { type: Number, default: 0, min: 0 },
    best: { type: Number, default: 0, min: 0 },
    lastActiveDay: { type: String, default: '' },
    milestones: { type: [Number], default: [] },
  },
  badges: {
    type: [{ key: { type: String, required: true }, earnedAt: { type: Date, default: Date.now } }],
    default: [],
  },
  claimedMissions: {
    type: [{
      key: { type: String, required: true },
      periodKey: { type: String, required: true },
      claimedAt: { type: Date, default: Date.now },
      points: { type: Number, default: 0, min: 0 },
    }],
    default: [],
  },
  challenges: {
    type: [{
      key: { type: String, required: true },
      joinedAt: { type: Date, default: Date.now },
      completedAt: { type: Date, default: null },
      claimedAt: { type: Date, default: null },
    }],
    default: [],
  },
  history: { type: [historyEntrySchema], default: [] },
  stats: {
    orders: { type: Number, default: 0 },
    reviews: { type: Number, default: 0 },
    visits: { type: Number, default: 0 },
    rewardsUsed: { type: Number, default: 0 },
    follows: { type: Number, default: 0 },
    categories: { type: Number, default: 0 },
    referrals: { type: Number, default: 0 },
    missions: { type: Number, default: 0 },
    pointsSpent: { type: Number, default: 0 },
    profileComplete: { type: Boolean, default: false },
  },
  computedAt: { type: Date, default: null },
}, { timestamps: true });

schema.index({ levelKey: 1, updatedAt: -1 });
schema.index({ 'badges.key': 1 });
schema.index({ updatedAt: -1 });

module.exports = mongoose.model('UserGamification', schema);
