const MarketplaceApplication = require('../models/MarketplaceApplication');
const User = require('../models/User');
const mediaStorage = require('./mediaStorage');
const { notificationEngine } = require('./notificationEngine');
const rbacService = require('./rbacService');

function normalizeMarketplaceApplication(input = {}) {
  const name = String(input.name || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const phone = String(input.phone || '').trim();
  const message = String(input.message || '').trim();
  if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254
    || !phone || phone.length > 40 || message.length > 2000) {
    const error = new Error('Vérifiez votre nom, votre email, votre téléphone et votre message.');
    error.status = 400;
    throw error;
  }
  return { name, email, phone, message };
}

async function removeMarketplaceApplications({ applicantUid, companyIds = [] }) {
  const filters = [];
  if (applicantUid) filters.push({ applicantUid });
  if (companyIds.length) filters.push({ companyId: { $in: companyIds } });
  if (!filters.length) return 0;
  const applications = await MarketplaceApplication.find({ $or: filters }).select('+resumePublicId').lean();
  for (const application of applications) {
    await mediaStorage.removePrivateDocument(application.resumePublicId);
    await MarketplaceApplication.deleteOne({ _id: application._id });
  }
  return applications.length;
}

async function notifyMarketplaceApplication({ application, listing, company }) {
  const recipientIds = [...new Set([company.ownerId, listing.createdBy].filter(Boolean).map(String))];
  const recipients = await User.find({ _id: { $in: recipientIds } });
  for (const recipient of recipients) {
    try {
      if (String(recipient._id) !== String(company.ownerId)) {
        const access = await rbacService.resolveCompanyAccess({ firebaseUid: recipient.firebaseUid, companyId: company._id, permission: 'marketplace:manage' });
        if (access.error) continue;
      }
      const french = String(recipient.language || '').toLowerCase().startsWith('fr');
      await notificationEngine.notify({
        receiver: recipient,
        notification: {
          companyId: company._id,
          senderType: 'system',
          title: french ? 'Nouvelle candidature' : 'New job application',
          message: french ? `Une candidature a été reçue pour « ${listing.title} ».` : `A new application was received for "${listing.title}".`,
          type: 'job_application',
          idempotencyKey: `marketplace-application:${application._id}`,
        },
        data: { companyId: String(company._id), listingId: String(listing._id) },
      });
    } catch (error) {
      console.error('Marketplace application notification failed:', error?.message || error);
    }
  }
}

module.exports = { normalizeMarketplaceApplication, removeMarketplaceApplications, notifyMarketplaceApplication };