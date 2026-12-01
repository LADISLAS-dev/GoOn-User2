const mongoose = require('mongoose');
const { resolveCompanyAccess } = require('../services/rbacService');
const { createNotificationAnalyticsService } = require('../services/notificationAnalyticsService');

const notificationAnalyticsService = createNotificationAnalyticsService();

async function getCompanyNotificationAnalytics(req, res) {
  const { companyId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
  }
  try {
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId,
      permission: 'analytics:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    const days = Number(req.query.days) || 30;
    if (!Number.isSafeInteger(days) || days < 1 || days > 365) {
      return res.status(400).json({ error: 'La période doit être comprise entre 1 et 365 jours.' });
    }
    const data = await notificationAnalyticsService.getCompanyAnalytics(access.company._id, { days });
    return res.json({ success: true, data });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger les statistiques de notifications.' });
  }
}

module.exports = { getCompanyNotificationAnalytics };