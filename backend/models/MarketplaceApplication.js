const mongoose = require('mongoose');

const marketplaceApplicationSchema = new mongoose.Schema({
  listingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketplaceListing', required: true, index: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  applicantUid: { type: String, required: true },
  name: { type: String, required: true, maxlength: 120 },
  email: { type: String, required: true, maxlength: 254 },
  phone: { type: String, required: true, maxlength: 40 },
  message: { type: String, default: '', maxlength: 2000 },
  resumeName: { type: String, required: true, maxlength: 180 },
  resumePublicId: { type: String, required: true, select: false },
  resumeFormat: { type: String, required: true },
  status: { type: String, enum: ['received', 'reviewing', 'accepted', 'declined'], default: 'received' },
}, { timestamps: true });

marketplaceApplicationSchema.index({ listingId: 1, applicantUid: 1 }, { unique: true });

module.exports = mongoose.model('MarketplaceApplication', marketplaceApplicationSchema);