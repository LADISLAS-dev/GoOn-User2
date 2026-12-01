const MarketplaceListingView = require('../models/MarketplaceListingView');
const BusinessPublicEventView = require('../models/BusinessPublicEventView');
const PublicationView = require('../models/PublicationView');

async function removePublicationViews({ userId, companyIds = [] } = {}) {
  const filters = [];
  if (userId) filters.push({ userId });
  if (companyIds.length) filters.push({ companyId: { $in: companyIds } });
  if (!filters.length) return;
  await Promise.all([
    MarketplaceListingView.deleteMany({ $or: filters }),
    BusinessPublicEventView.deleteMany({ $or: filters }),
    PublicationView.deleteMany({ $or: [...filters, ...(userId ? [{ ownerId: userId }] : [])] }),
  ]);
}

module.exports = { removePublicationViews };