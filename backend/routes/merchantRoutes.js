const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const User = require('../models/User');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const { resolveCompanyAccess } = require('../services/rbacService');
const { getCompanyModuleKeys } = require('../services/businessModuleService');
const { logAuditEvent } = require('../services/auditLogService');
const { merchantDashboardService } = require('../services/merchantDashboardService');
const { merchantAnalyticsService } = require('../services/merchantAnalyticsService');
const { merchantCrmService } = require('../services/merchantCrmService');
const { merchantReviewService } = require('../services/merchantReviewService');
const { merchantCampaignService } = require('../services/merchantCampaignService');
const { merchantNotificationService } = require('../services/merchantNotificationService');
const { merchantRewardService } = require('../services/merchantRewardService');
const { merchantInsightsService } = require('../services/merchantInsightsService');
const { salesPredictionService } = require('../services/salesPredictionService');
const { customerSegmentationService } = require('../services/customerSegmentationService');
const { campaignSuggestionService } = require('../services/campaignSuggestionService');
const { merchantGamificationService } = require('../services/merchantGamificationService');

const router = express.Router();
router.use(authMiddleware);

const MEMBER_PERMISSIONS = ['analytics:read', 'orders:read', 'appointments:read', 'customers:read'];

function sendError(res, error, fallback) {
  const status = Number(error?.status) || 500;
  return res.status(status).json({ error: status < 500 ? error.message : fallback });
}

async function resolveMerchantAccess(req, res, companyId, permission) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const permissions = Array.isArray(permission) ? permission : [permission];
  let lastError = null;
  for (const key of permissions) {
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId, permission: key });
    if (!access.error) return access;
    lastError = access.error;
    if (access.error.status !== 403) break;
  }
  res.status(lastError?.status || 403).json({ error: lastError?.message || 'Accès refusé.' });
  return null;
}

async function audit(req, access, event) {
  return logAuditEvent(req, {
    companyId: access.company._id,
    actorId: access.user._id,
    ...event,
  });
}

/* ---------------- companies ---------------- */

router.get('/companies', async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean();
    if (!user) return res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    const [owned, memberships] = await Promise.all([
      Company.find({ ownerId: user._id, 'archive.archivedAt': null })
        .select('name logo categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus')
        .sort({ createdAt: 1 })
        .lean(),
      Employee.find({ userId: user._id, status: 'active' })
        .select('companyId roleId')
        .populate('roleId', 'key name')
        .lean(),
    ]);
    const memberCompanyIds = (Array.isArray(memberships) ? memberships : [])
      .map((row) => row.companyId)
      .filter(Boolean);
    const memberCompanies = memberCompanyIds.length
      ? await Company.find({ _id: { $in: memberCompanyIds }, 'archive.archivedAt': null })
        .select('name logo categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus')
        .sort({ createdAt: 1 })
        .lean()
      : [];
    const roleByCompany = new Map((Array.isArray(memberships) ? memberships : []).map((row) => [
      String(row.companyId),
      row.roleId?.name || row.roleId?.key || 'Équipe',
    ]));
    const data = [
      ...(Array.isArray(owned) ? owned : []).map((company) => ({
        ...company,
        role: 'Propriétaire',
        isOwner: true,
        modules: getCompanyModuleKeys(company),
        currency: 'USD',
      })),
      ...(Array.isArray(memberCompanies) ? memberCompanies : []).map((company) => ({
        ...company,
        role: roleByCompany.get(String(company._id)) || 'Équipe',
        isOwner: false,
        modules: getCompanyModuleKeys(company),
        currency: 'USD',
      })),
    ];
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger vos entreprises.');
  }
});

/* ---------------- dashboard & analytics ---------------- */

router.get('/companies/:companyId/dashboard', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!access) return;
    const data = await merchantDashboardService.getDashboard({
      companyId: access.company._id,
      period: req.query.period,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger le tableau de bord.');
  }
});

router.get('/companies/:companyId/analytics', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!access) return;
    const data = await merchantAnalyticsService.getAnalytics({
      companyId: access.company._id,
      days: req.query.days,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les statistiques.');
  }
});

/* ---------------- customers ---------------- */

router.get('/companies/:companyId/customers/export', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'customers:read');
    if (!access) return;
    const file = await merchantCrmService.exportCustomersCsv({ companyId: access.company._id });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    return res.send(file.body);
  } catch (error) {
    return sendError(res, error, 'Impossible d’exporter les clients.');
  }
});

router.get('/companies/:companyId/customers', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'customers:read');
    if (!access) return;
    const result = await merchantCrmService.listCustomers({
      companyId: access.company._id,
      q: req.query.q,
      status: req.query.status,
      favorite: req.query.favorite,
      sort: req.query.sort,
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les clients.');
  }
});

router.get('/companies/:companyId/customers/:customerId', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'customers:read');
    if (!access) return;
    const data = await merchantCrmService.getCustomer({
      companyId: access.company._id,
      customerId: req.params.customerId,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger ce client.');
  }
});

router.patch('/companies/:companyId/customers/:customerId/favorite', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'customers:update');
    if (!access) return;
    const data = await merchantCrmService.setFavorite({
      companyId: access.company._id,
      customerId: req.params.customerId,
      favorite: req.body?.favorite,
    });
    await audit(req, access, {
      action: 'customer.update',
      entityType: 'customer',
      entityId: String(req.params.customerId),
      changedFields: ['status'],
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier ce client.');
  }
});

/* ---------------- rewards ---------------- */

router.get('/companies/:companyId/reward-offers', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'loyalty:read');
    if (!access) return;
    const result = await merchantRewardService.listOffers({
      companyId: access.company._id,
      status: req.query.status,
      q: req.query.q,
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.json({ success: true, data: result.data, pagination: result.pagination });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les récompenses.');
  }
});

router.get('/companies/:companyId/reward-offers/:offerId/stats', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'loyalty:read');
    if (!access) return;
    const data = await merchantRewardService.getOfferStats({
      companyId: access.company._id,
      offerId: req.params.offerId,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les statistiques de cette récompense.');
  }
});

router.post('/companies/:companyId/reward-offers/:offerId/duplicate', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'loyalty:manage');
    if (!access) return;
    const data = await merchantRewardService.duplicateOffer({
      companyId: access.company._id,
      offerId: req.params.offerId,
      actorId: access.user._id,
    });
    await audit(req, access, {
      action: 'merchant.reward.duplicate',
      entityType: 'loyalty_reward_offer',
      entityId: String(data._id),
      changedFields: ['title', 'pointsCost', 'quantityLimit', 'status'],
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de dupliquer cette récompense.');
  }
});

router.post('/companies/:companyId/reward-offers/:offerId/suspend', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'loyalty:manage');
    if (!access) return;
    const data = await merchantRewardService.suspendOffer({
      companyId: access.company._id,
      offerId: req.params.offerId,
      actorId: access.user._id,
    });
    await audit(req, access, {
      action: 'loyalty.reward_offer.archive',
      entityType: 'loyalty_reward_offer',
      entityId: String(req.params.offerId),
      changedFields: ['status'],
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de suspendre cette récompense.');
  }
});

/* ---------------- campaigns ---------------- */

router.get('/companies/:companyId/campaigns', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'promotions:manage');
    if (!access) return;
    const result = await merchantCampaignService.listCampaigns({
      companyId: access.company._id,
      status: req.query.status,
      q: req.query.q,
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.json({ success: true, data: result.data, pagination: result.pagination });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les campagnes.');
  }
});

router.post('/companies/:companyId/campaigns/preview', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'promotions:manage');
    if (!access) return;
    const data = await merchantCampaignService.previewCampaign({
      companyId: access.company._id,
      audience: req.body?.audience,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer cette audience.');
  }
});

router.post('/companies/:companyId/campaigns', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'promotions:manage');
    if (!access) return;
    const data = await merchantCampaignService.createCampaign({
      companyId: access.company._id,
      actorId: access.user._id,
      input: req.body,
    });
    await audit(req, access, {
      action: 'merchant.campaign.create',
      entityType: 'merchant_campaign',
      entityId: String(data._id),
      changedFields: ['name', 'audience', 'messageTitle', 'messageBody', 'budgetMinor', 'durationDays', 'status'],
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de créer la campagne.');
  }
});

router.patch('/companies/:companyId/campaigns/:campaignId', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'promotions:manage');
    if (!access) return;
    const data = await merchantCampaignService.updateCampaign({
      companyId: access.company._id,
      campaignId: req.params.campaignId,
      input: req.body,
      actorId: access.user._id,
    });
    await audit(req, access, {
      action: 'merchant.campaign.update',
      entityType: 'merchant_campaign',
      entityId: String(req.params.campaignId),
      changedFields: Object.keys(req.body || {}).filter((key) => ['name', 'audience', 'messageTitle', 'messageBody', 'budgetMinor', 'durationDays', 'status'].includes(key)),
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier la campagne.');
  }
});

router.post('/companies/:companyId/campaigns/:campaignId/send', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'promotions:manage');
    if (!access) return;
    const result = await merchantCampaignService.sendCampaign({
      companyId: access.company._id,
      campaignId: req.params.campaignId,
      actorId: access.user._id,
    });
    await audit(req, access, {
      action: 'merchant.campaign.send',
      entityType: 'merchant_campaign',
      entityId: String(req.params.campaignId),
      changedFields: ['status'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible d’envoyer la campagne.');
  }
});

router.delete('/companies/:companyId/campaigns/:campaignId', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'promotions:manage');
    if (!access) return;
    const data = await merchantCampaignService.cancelCampaign({
      companyId: access.company._id,
      campaignId: req.params.campaignId,
      actorId: access.user._id,
    });
    await audit(req, access, {
      action: 'merchant.campaign.cancel',
      entityType: 'merchant_campaign',
      entityId: String(req.params.campaignId),
      changedFields: ['status'],
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible d’annuler la campagne.');
  }
});

/* ---------------- notifications ---------------- */

router.get('/companies/:companyId/notifications', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, MEMBER_PERMISSIONS);
    if (!access) return;
    const result = await merchantNotificationService.listNotifications({
      companyId: access.company._id,
      category: req.query.category,
      unread: req.query.unread === '1' || req.query.unread === 'true',
      q: req.query.q,
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.json({
      success: true,
      data: result.data,
      counts: result.counts,
      unreadCount: result.unreadCount,
      pagination: result.pagination,
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les notifications.');
  }
});

router.post('/companies/:companyId/notifications/read', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, MEMBER_PERMISSIONS);
    if (!access) return;
    const data = await merchantNotificationService.markRead({
      companyId: access.company._id,
      keys: req.body?.keys,
      read: req.body?.read !== false,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier ces notifications.');
  }
});

router.post('/companies/:companyId/notifications/read-all', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, MEMBER_PERMISSIONS);
    if (!access) return;
    const data = await merchantNotificationService.markAllRead({ companyId: access.company._id });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de marquer les notifications comme lues.');
  }
});

router.delete('/companies/:companyId/notifications', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, MEMBER_PERMISSIONS);
    if (!access) return;
    const data = await merchantNotificationService.dismiss({
      companyId: access.company._id,
      keys: req.body?.keys,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de supprimer ces notifications.');
  }
});

/* ---------------- reviews ---------------- */

router.get('/companies/:companyId/reviews', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'appointments:read');
    if (!access) return;
    const [list, summary] = await Promise.all([
      merchantReviewService.listReviews({
        companyId: access.company._id,
        rating: req.query.rating,
        replied: req.query.replied,
        hidden: req.query.hidden,
        q: req.query.q,
        page: req.query.page,
        limit: req.query.limit,
      }),
      merchantReviewService.getSummary({ companyId: access.company._id }),
    ]);
    return res.json({ success: true, data: list.data, summary, pagination: list.pagination });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les avis.');
  }
});

router.post('/companies/:companyId/reviews/:reviewId/reply', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'appointments:manage');
    if (!access) return;
    const data = await merchantReviewService.reply({
      companyId: access.company._id,
      reviewId: req.params.reviewId,
      responderId: access.user._id,
      response: req.body?.response,
    });
    await audit(req, access, {
      action: 'merchant.review.reply',
      entityType: 'appointment_appreciation',
      entityId: String(req.params.reviewId),
      changedFields: ['response'],
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer cette réponse.');
  }
});

router.post('/companies/:companyId/reviews/:reviewId/report', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'appointments:manage');
    if (!access) return;
    const data = await merchantReviewService.report({
      companyId: access.company._id,
      reviewId: req.params.reviewId,
      reporterId: access.user._id,
      reason: req.body?.reason,
    });
    await audit(req, access, {
      action: 'merchant.review.report',
      entityType: 'appointment_appreciation',
      entityId: String(req.params.reviewId),
      changedFields: ['reason', 'status'],
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de signaler cet avis.');
  }
});

router.patch('/companies/:companyId/reviews/:reviewId/visibility', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'appointments:manage');
    if (!access) return;
    const data = await merchantReviewService.setVisibility({
      companyId: access.company._id,
      reviewId: req.params.reviewId,
      hidden: req.body?.hidden,
      actorId: access.user._id,
    });
    await audit(req, access, {
      action: 'merchant.review.hide',
      entityType: 'appointment_appreciation',
      entityId: String(req.params.reviewId),
      changedFields: ['hidden'],
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier la visibilité de cet avis.');
  }
});

/* ---------------- prepared AI insights ---------------- */

router.get('/companies/:companyId/insights', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!access) return;
    const data = await merchantInsightsService.getInsights({ companyId: access.company._id });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer les recommandations.');
  }
});

router.get('/companies/:companyId/insights/sales-forecast', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!access) return;
    const data = await salesPredictionService.getForecast({
      companyId: access.company._id,
      days: req.query.days,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer la prévision.');
  }
});

router.get('/companies/:companyId/insights/segments', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!access) return;
    const data = await customerSegmentationService.getSegments({ companyId: access.company._id });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer la segmentation.');
  }
});

router.get('/companies/:companyId/insights/campaign-suggestions', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, 'analytics:read');
    if (!access) return;
    const data = await campaignSuggestionService.getSuggestions({ companyId: access.company._id });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer les suggestions.');
  }
});

router.get('/companies/:companyId/gamification', async (req, res) => {
  try {
    const access = await resolveMerchantAccess(req, res, req.params.companyId, ['customers:read', 'analytics:read']);
    if (!access) return;
    const data = await merchantGamificationService.getSummary(access.company._id, { days: req.query.days });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les données de gamification.');
  }
});

module.exports = router;
