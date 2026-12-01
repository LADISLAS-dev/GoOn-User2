const mongoose = require('mongoose');

const marketplaceListingViewSchema = new mongoose.Schema({
  listingId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketplaceListing', required: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  viewedAt: { type: Date, default: Date.now, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

marketplaceListingViewSchema.index({ listingId: 1, userId: 1 }, { unique: true });
marketplaceListingViewSchema.index({ companyId: 1, listingId: 1 });

module.exports = mongoose.model('MarketplaceListingView', marketplaceListingViewSchema);