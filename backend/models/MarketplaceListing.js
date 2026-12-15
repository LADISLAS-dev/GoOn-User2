const mongoose = require('mongoose');

const marketplaceListingSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 4000 },
    category: { type: String, required: true, trim: true, maxlength: 80 },
    listingType: { type: String, enum: ['property', 'vehicle', 'job', 'service', 'item', 'other'], default: 'other' },
    propertyTransaction: { type: String, enum: ['', 'sale', 'rent'], default: '' },
    vehicleTransaction: { type: String, enum: ['', 'sale', 'rent'], default: '' },
    rentalPeriod: { type: String, enum: ['', 'day', 'month', 'year'], default: '' },
    jobType: { type: String, enum: ['', 'full_time', 'part_time', 'contract', 'internship'], default: '' },
    workMode: { type: String, enum: ['', 'onsite', 'hybrid', 'remote'], default: '' },
    salaryPeriod: { type: String, enum: ['', 'hour', 'month', 'year'], default: '' },
    priceMinor: { type: Number, min: 0, default: null },
    currency: { type: String, uppercase: true, minlength: 3, maxlength: 3, default: 'USD' },
    location: { type: String, default: '', trim: true, maxlength: 160 },
    coordinates: {
      latitude: { type: Number, min: -90, max: 90 },
      longitude: { type: Number, min: -180, max: 180 },
    },
    images: { type: [String], default: [] },
    status: { type: String, enum: ['draft', 'active', 'archived'], default: 'draft', index: true },
    likedBy: { type: [String], default: [], select: false },
    likesCount: { type: Number, default: 0, min: 0 },
    publishedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null, index: true },
    expiryReminderSentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

marketplaceListingSchema.index({ status: 1, category: 1, createdAt: -1 });
marketplaceListingSchema.index({ companyId: 1, status: 1, updatedAt: -1 });
marketplaceListingSchema.index({ status: 1, expiresAt: 1 });

module.exports = mongoose.model('MarketplaceListing', marketplaceListingSchema);