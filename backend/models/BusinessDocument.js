const mongoose = require('mongoose');

const businessDocumentSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, enum: ['policy', 'procedure', 'template', 'note'], default: 'note', index: true },
    content: { type: String, required: true, trim: true, maxlength: 20000 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    attachments: {
      type: [{
        name: { type: String, required: true, trim: true, maxlength: 180 },
        mimeType: { type: String, required: true, enum: ['application/pdf', 'text/plain'] },
        format: { type: String, required: true, enum: ['pdf', 'txt'] },
        sizeBytes: { type: Number, required: true, min: 1, max: 20 * 1024 * 1024 },
        publicId: { type: String, required: true, trim: true, select: false },
        uploadedAt: { type: Date, default: Date.now },
      }],
      default: [],
    },
    archivedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

businessDocumentSchema.index({ companyId: 1, archivedAt: 1, updatedAt: -1 });

module.exports = mongoose.model('BusinessDocument', businessDocumentSchema);