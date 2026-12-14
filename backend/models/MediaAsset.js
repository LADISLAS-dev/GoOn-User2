const mongoose = require('mongoose');

const mediaVariantSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 40 },
  bucket: { type: String, required: true, trim: true },
  objectKey: { type: String, required: true, trim: true },
  mimeType: { type: String, required: true, trim: true, maxlength: 120 },
  sizeBytes: { type: Number, required: true, min: 1 },
  width: { type: Number, min: 1, default: null },
  height: { type: Number, min: 1, default: null },
}, { _id: false });

const mediaAssetSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  purpose: {
    type: String,
    enum: ['avatar', 'company_logo', 'company_media', 'marketplace_listing', 'product', 'banner', 'message_attachment', 'support_attachment', 'document'],
    required: true,
  },
  visibility: { type: String, enum: ['public', 'private'], required: true, default: 'private' },
  provider: { type: String, enum: ['s3', 'cloudinary', 'local'], required: true },
  bucket: { type: String, trim: true, default: '' },
  objectKey: { type: String, trim: true, required: true },
  sourceObjectKey: { type: String, trim: true, default: '' },
  providerAssetId: { type: String, trim: true, default: '' },
  originalName: { type: String, trim: true, maxlength: 240, default: '' },
  extension: { type: String, trim: true, lowercase: true, maxlength: 16, default: '' },
  mimeType: { type: String, required: true, trim: true, maxlength: 120 },
  sizeBytes: { type: Number, required: true, min: 1 },
  checksumSha256: { type: String, trim: true, lowercase: true, match: /^[a-f0-9]{64}$/, default: '' },
  width: { type: Number, min: 1, default: null },
  height: { type: Number, min: 1, default: null },
  durationSeconds: { type: Number, min: 0, default: null },
  status: {
    type: String,
    enum: ['UPLOADING', 'UPLOADED', 'SCANNING', 'PROCESSING', 'READY', 'FAILED', 'DELETE_PENDING', 'DELETED'],
    required: true,
    default: 'UPLOADING',
    index: true,
  },
  scanStatus: { type: String, enum: ['PENDING', 'CLEAN', 'INFECTED', 'ERROR'], default: 'PENDING', index: true },
  processingStatus: { type: String, enum: ['PENDING', 'PROCESSING', 'COMPLETE', 'ERROR'], default: 'PENDING' },
  variants: { type: [mediaVariantSchema], default: [] },
  failureCode: { type: String, trim: true, maxlength: 100, default: '' },
  processingQueuedAt: { type: Date, default: null },
  uploadedAt: { type: Date, default: null },
  readyAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null, index: true },
  purgeAfter: { type: Date, default: null },
}, { timestamps: true, minimize: false });

mediaAssetSchema.index({ ownerId: 1, createdAt: -1 });
mediaAssetSchema.index({ companyId: 1, createdAt: -1 }, { partialFilterExpression: { companyId: { $type: 'objectId' } } });
mediaAssetSchema.index({ provider: 1, bucket: 1, objectKey: 1 }, { unique: true });
mediaAssetSchema.index({ status: 1, scanStatus: 1, updatedAt: 1 });

module.exports = mongoose.models.MediaAsset || mongoose.model('MediaAsset', mediaAssetSchema);
