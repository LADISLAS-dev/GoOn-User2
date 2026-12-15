const mongoose = require('mongoose');

const headerDecorationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    imageUrl: { type: String, required: true, trim: true, maxlength: 2048 },
    mediaType: { type: String, enum: ['image', 'gif'], default: 'image' },
    // cover = the image fills the whole header. custom = size, position and rotation are set by the admin.
    displayMode: { type: String, enum: ['cover', 'custom'], default: 'cover' },
    fit: { type: String, enum: ['cover', 'contain', 'stretch'], default: 'cover' },
    widthPercent: { type: Number, min: 5, max: 200, default: 100 },
    heightPercent: { type: Number, min: 5, max: 300, default: 100 },
    offsetXPercent: { type: Number, min: -100, max: 100, default: 0 },
    offsetYPercent: { type: Number, min: -100, max: 100, default: 0 },
    opacity: { type: Number, min: 0.05, max: 1, default: 1 },
    rotateDeg: { type: Number, min: -180, max: 180, default: 0 },
    startAt: { type: Date, default: null },
    endAt: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, min: 0, max: 10000, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

headerDecorationSchema.index({ isActive: 1, startAt: 1, endAt: 1, sortOrder: 1 });

module.exports = mongoose.model('HeaderDecoration', headerDecorationSchema);
