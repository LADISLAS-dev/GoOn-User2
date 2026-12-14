const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const User = require('../models/User');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const GoOnRewardRedemption = require('../models/GoOnRewardRedemption');
const { resolveCompanyAccess } = require('../services/rbacService');
const { getCompanyModuleKeys } = require('../services/businessModuleService');
const { logAuditEvent } = require('../services/auditLogService');
const rewardsNotifications = require('../services/rewardsNotificationService');
const rewardsClaims = require('../services/rewardsPointClaimService');
const { notifyNewRewardPublished } = require('../services/rewardsOfferAudienceService');
const { normalizeOffer, isOfferAvailable, releaseExpiredRewardRedemptions, reserveReward, confirmRewardRedemption, cancelRewardRedemption } = require('../services/goOnRewardOfferService');

const router = express.Router();
router.use(authMiddleware);

router.get('/me', async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    await releaseExpiredRewardRedemptions(user._id);
    const account = await GoOnRewardsAccount.findOne({ userId: user._id }).lean();
    const earnedThisWeek = account ? await GoOnRewardsTransaction.aggregate([
      { $match: { userId: user._id, type: 'earn', createdAt: { $gte: new Date(Date.now() - 7 * 86400000) } } },
      { $group: { _id: null, points: { $sum: '$points' } } },
    ]) : [];
    const expiredPoints = account ? await GoOnRewardsTransaction.aggregate([
      { $match: { userId: user._id, type: 'expire' } },
      { $group: { _id: null, points: { $sum: '$points' } } },
    ]) : [];
    const transactions = account ? await GoOnRewardsTransaction.find({ userId: user._id })
      .select('type direction points balanceAfter sourceType sourceId description expiresAt createdAt')
      .sort({ createdAt: -1, _id: -1 }).limit(20).lean() : [];
    const activeRedemptions = await GoOnRewardRedemption.find({ userId: user._id, status: 'reserved', expiresAt: { $gt: new Date() } })
      .select('offerId companyId pointsSpent expiresAt redemptionCode')
      .select('+redemptionCode')
      .populate('offerId', 'title')
      .populate('companyId', 'name')
      .sort({ expiresAt: 1 }).limit(10).lean();
    return res.json({ success: true, data: {
      availablePoints: Number(account?.availablePoints || 0),
      lifetimeEarnedPoints: Number(account?.lifetimeEarnedPoints || 0),
      lifetimeSpentPoints: Number(account?.lifetimeSpentPoints || 0),
      lifetimeExpiredPoints: Number(expiredPoints[0]?.points || 0),
      earnedThisWeek: Number(earnedThisWeek[0]?.points || 0),
      transactions,
      activeRedemptions: activeRedemptions.map((row) => ({
        _id: row._id,
        offerId: row.offerId?._id || row.offerId || null,
        offerTitle: row.offerId?.title || '',
        companyName: row.companyId?.name || '',
        pointsSpent: row.pointsSpent,
        expiresAt: row.expiresAt,
        redemptionCode: row.redemptionCode || null,
      })),
    } });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger GoOn Rewards.' }); }
});

async function getManagedLoyaltyCompany(req, res, companyId, permission = 'loyalty:manage') {
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const access = await resolveCompanyAccess({ firebaseUid: req.user.uid, companyId, permission });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  if (!getCompanyModuleKeys(access.company).includes('loyalty')) {
    res.status(404).json({ error: 'Activez le module fidélité avant de gérer ses récompenses.' });
    return null;
  }
  return access;
}

router.get('/offers', async (_req, res) => {
  try {
    const now = new Date();
    const offers = await GoOnRewardOffer.find({
      status: 'active',
      $and: [
        { $or: [{ startsAt: null }, { startsAt: { $exists: false } }, { startsAt: { $lte: now } }] },
        { $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
      ],
    }).populate('companyId', 'name logo categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt').sort({ createdAt: -1 }).limit(100).lean();
    const data = offers.filter((offer) => offer.companyId
      && (offer.companyId.setupStatus === 'ready' || offer.companyId.profileValidatedAt)
      && getCompanyModuleKeys(offer.companyId).includes('loyalty')
      && isOfferAvailable(offer))
      .map((offer) => ({
        _id: offer._id,
        company: { _id: offer.companyId._id, name: offer.companyId.name, logo: offer.companyId.logo || '' },
        title: offer.title,
        description: offer.description,
        pointsCost: offer.pointsCost,
        quantityRemaining: offer.quantityLimit == null ? null : Math.max(0, offer.quantityLimit - Number(offer.redeemedQuantity || 0) - Number(offer.reservedQuantity || 0)),
        startsAt: offer.startsAt,
        expiresAt: offer.expiresAt,
        conditions: offer.conditions,
      }));
    return res.json({ success: true, data });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les récompenses disponibles.' }); }
});

router.get('/company/:companyId/offers', async (req, res) => {
  try {
    const access = await getManagedLoyaltyCompany(req, res, req.params.companyId, 'loyalty:read');
    if (!access) return;
    const offers = await GoOnRewardOffer.find({ companyId: access.company._id }).sort({ createdAt: -1 }).limit(100).lean();
    return res.json({ success: true, data: offers });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les récompenses du commerce.' }); }
});

router.post('/company/:companyId/offers', async (req, res) => {
  try {
    const access = await getManagedLoyaltyCompany(req, res, req.params.companyId);
    if (!access) return;
    const fields = normalizeOffer(req.body);
    const offer = new GoOnRewardOffer({ ...fields, companyId: access.company._id, createdBy: access.user._id, updatedBy: access.user._id });
    const audit = { companyId: access.company._id, actorId: access.user._id, action: 'loyalty.reward_offer.create', entityType: 'loyalty_reward_offer', entityId: String(offer._id), changedFields: Object.keys(fields) };
    if (!await logAuditEvent(req, { ...audit, action: 'loyalty.reward_offer.create_attempt' })) return res.status(503).json({ error: 'Création refusée : journal d’audit indisponible.' });
    await offer.save();
    if (offer.status === 'active') void notifyNewRewardPublished({ offer, companyName: access.company.name }).catch(() => {});
    if (!await logAuditEvent(req, audit)) return res.status(500).json({ error: 'Récompense créée, mais son journal de résultat a échoué.' });
    return res.status(201).json({ success: true, data: offer });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de créer la récompense.' }); }
});

router.patch('/company/:companyId/offers/:offerId', async (req, res) => {
  try {
    const access = await getManagedLoyaltyCompany(req, res, req.params.companyId);
    if (!access) return;
    if (!mongoose.Types.ObjectId.isValid(req.params.offerId)) return res.status(400).json({ error: 'Identifiant de récompense invalide.' });
    const fields = normalizeOffer(req.body, { allowPartial: true });
    const offer = await GoOnRewardOffer.findOne({ _id: req.params.offerId, companyId: access.company._id });
    if (!offer) return res.status(404).json({ error: 'Récompense introuvable.' });
    const audit = { companyId: access.company._id, actorId: access.user._id, action: 'loyalty.reward_offer.update', entityType: 'loyalty_reward_offer', entityId: String(offer._id), changedFields: Object.keys(fields) };
    if (!await logAuditEvent(req, { ...audit, action: 'loyalty.reward_offer.update_attempt' })) return res.status(503).json({ error: 'Modification refusée : journal d’audit indisponible.' });
    const previousStatus = offer.status;
    Object.assign(offer, fields, { updatedBy: access.user._id });
    await offer.save();
    if (offer.status === 'active' && previousStatus !== 'active') void notifyNewRewardPublished({ offer, companyName: access.company.name }).catch(() => {});
    if (!await logAuditEvent(req, audit)) return res.status(500).json({ error: 'Récompense modifiée, mais son journal de résultat a échoué.' });
    return res.json({ success: true, data: offer });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de modifier la récompense.' }); }
});

router.delete('/company/:companyId/offers/:offerId', async (req, res) => {
  try {
    const access = await getManagedLoyaltyCompany(req, res, req.params.companyId);
    if (!access) return;
    if (!mongoose.Types.ObjectId.isValid(req.params.offerId)) return res.status(400).json({ error: 'Identifiant de récompense invalide.' });
    const offer = await GoOnRewardOffer.findOne({ _id: req.params.offerId, companyId: access.company._id });
    if (!offer) return res.status(404).json({ error: 'Récompense introuvable.' });
    if (offer.reservedQuantity > 0) return res.status(409).json({ error: 'Cette récompense a des réservations en cours; archivez-la après leur expiration.' });
    const audit = { companyId: access.company._id, actorId: access.user._id, action: 'loyalty.reward_offer.archive', entityType: 'loyalty_reward_offer', entityId: String(offer._id), changedFields: ['status'] };
    if (!await logAuditEvent(req, { ...audit, action: 'loyalty.reward_offer.archive_attempt' })) return res.status(503).json({ error: 'Archivage refusé : journal d’audit indisponible.' });
    offer.status = 'archived';
    offer.updatedBy = access.user._id;
    await offer.save();
    if (!await logAuditEvent(req, audit)) return res.status(500).json({ error: 'Récompense archivée, mais son journal de résultat a échoué.' });
    return res.json({ success: true, data: offer });
  } catch (_) { return res.status(500).json({ error: 'Impossible d’archiver la récompense.' }); }
});

router.get('/offers/:offerId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.offerId)) return res.status(400).json({ error: 'Identifiant de récompense invalide.' });
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    const offer = await GoOnRewardOffer.findOne({ _id: req.params.offerId, status: 'active' })
      .populate('companyId', 'name logo categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt openingHours address city latitude longitude')
      .lean();
    if (!offer || !offer.companyId
      || !(offer.companyId.setupStatus === 'ready' || offer.companyId.profileValidatedAt)
      || !getCompanyModuleKeys(offer.companyId).includes('loyalty')
      || !isOfferAvailable(offer)) return res.status(404).json({ error: 'Cette récompense n’est plus disponible.' });
    const [account, reservation, similar] = await Promise.all([
      GoOnRewardsAccount.findOne({ userId: user._id }).select('availablePoints').lean(),
      GoOnRewardRedemption.findOne({ offerId: offer._id, userId: user._id, status: 'reserved', expiresAt: { $gt: new Date() } })
        .select('+redemptionCode').lean(),
      GoOnRewardOffer.find({ companyId: offer.companyId._id, status: 'active', _id: { $ne: offer._id } }).limit(5).lean(),
    ]);
    return res.json({ success: true, data: {
      _id: offer._id,
      availablePoints: Number(account?.availablePoints || 0),
      title: offer.title,
      description: offer.description,
      conditions: offer.conditions,
      pointsCost: offer.pointsCost,
      quantityRemaining: offer.quantityLimit == null ? null : Math.max(0, offer.quantityLimit - Number(offer.redeemedQuantity || 0) - Number(offer.reservedQuantity || 0)),
      startsAt: offer.startsAt,
      expiresAt: offer.expiresAt,
      company: {
        _id: offer.companyId._id,
        name: offer.companyId.name,
        logo: offer.companyId.logo || '',
        categoryId: offer.companyId.categoryId || '',
        categoryIds: offer.companyId.categoryIds || [],
        openingHours: offer.companyId.openingHours || '',
        address: offer.companyId.address || '',
        city: offer.companyId.city || '',
        latitude: offer.companyId.latitude ?? null,
        longitude: offer.companyId.longitude ?? null,
      },
      reservation: reservation ? {
        _id: reservation._id,
        pointsSpent: reservation.pointsSpent,
        expiresAt: reservation.expiresAt,
        redemptionCode: reservation.redemptionCode || null,
      } : null,
      similar: similar.filter((row) => isOfferAvailable(row)).map((row) => ({
        _id: row._id,
        title: row.title,
        pointsCost: row.pointsCost,
        quantityRemaining: row.quantityLimit == null ? null : Math.max(0, row.quantityLimit - Number(row.redeemedQuantity || 0) - Number(row.reservedQuantity || 0)),
      })),
    } });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger cette récompense.' }); }
});

router.post('/redemptions/:redemptionId/cancel', async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    const result = await cancelRewardRedemption({ userId: user._id, redemptionId: req.params.redemptionId });
    return res.json({ success: true, data: result });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible d’annuler cette réservation.' }); }
});

router.post('/offers/:offerId/redeem', async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    const offer = await GoOnRewardOffer.findOne({ _id: req.params.offerId, status: 'active' }).populate('companyId', 'name logo categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt').lean();
    if (!offer || !offer.companyId || !(offer.companyId.setupStatus === 'ready' || offer.companyId.profileValidatedAt) || !getCompanyModuleKeys(offer.companyId).includes('loyalty') || !isOfferAvailable(offer)) return res.status(404).json({ error: 'Cette récompense n’est plus disponible.' });
    const redemption = await reserveReward({ offerId: offer._id, userId: user._id, idempotencyKey: req.get('Idempotency-Key') || req.body?.requestId });
    return res.status(201).json({ success: true, data: { ...redemption, offerTitle: offer.title, companyName: offer.companyId.name } });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de réserver cette récompense.' }); }
});

router.post('/company/:companyId/redemptions/confirm', async (req, res) => {
  try {
    const access = await getManagedLoyaltyCompany(req, res, req.params.companyId);
    if (!access) return;
    const result = await confirmRewardRedemption({ companyId: access.company._id, firebaseUid: req.user.uid, redemptionCode: req.body?.redemptionCode });
    const auditRecorded = await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'loyalty.reward_redemption.confirm',
      entityType: 'loyalty_reward_redemption',
      entityId: result.redemptionId,
      changedFields: ['status', 'confirmedAt'],
    });
    if (!auditRecorded) return res.status(500).json({ error: 'Récompense validée, mais son journal de résultat a échoué.' });
    return res.json({ success: true, data: result });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de valider cette récompense.' }); }
});

router.get('/history', async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    const cursor = String(req.query.before || '');
    if (cursor && !mongoose.Types.ObjectId.isValid(cursor)) return res.status(400).json({ error: 'Curseur Rewards invalide.' });
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const filter = { userId: user._id, ...(cursor ? { _id: { $lt: cursor } } : {}) };
    const rows = await GoOnRewardsTransaction.find(filter)
      .select('type direction points balanceAfter sourceType sourceId description expiresAt createdAt')
      .sort({ _id: -1 }).limit(limit + 1).lean();
    const hasMore = rows.length > limit;
    const transactions = hasMore ? rows.slice(0, limit) : rows;
    return res.json({ success: true, data: transactions, nextCursor: hasMore ? String(transactions.at(-1)._id) : null });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger l’historique Rewards.' }); }
});

async function authenticatedUser(req, res) {
  const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean();
  if (!user) { res.status(404).json({ error: 'Utilisateur introuvable.' }); return null; }
  return user;
}

router.get('/notifications', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    const result = await rewardsNotifications.listRewardsNotifications({
      userId: user._id,
      category: req.query?.category,
      unread: req.query?.unread === '1' || req.query?.unread === 'true',
      search: req.query?.q,
      page: req.query?.page,
      limit: req.query?.limit,
    });
    return res.json({ success: true, data: result });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les notifications Rewards.' }); }
});

router.patch('/notifications/:notificationId/read', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    const result = await rewardsNotifications.markRewardsNotificationRead({
      userId: user._id, notificationId: req.params.notificationId, read: req.body?.read !== false,
    });
    return res.json({ success: true, data: result });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de modifier cette notification.' }); }
});

router.post('/notifications/read-all', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await rewardsNotifications.markAllRewardsNotificationsRead(user._id) });
  } catch (_) { return res.status(500).json({ error: 'Impossible de marquer les notifications comme lues.' }); }
});

router.delete('/notifications/:notificationId', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    const result = await rewardsNotifications.deleteRewardsNotification({ userId: user._id, notificationId: req.params.notificationId });
    return res.json({ success: true, data: result });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de supprimer cette notification.' }); }
});

router.post('/notifications/delete', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    const result = await rewardsNotifications.deleteRewardsNotifications({ userId: user._id, ids: req.body?.ids });
    return res.json({ success: true, data: result });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de supprimer ces notifications.' }); }
});

router.get('/notification-preferences', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await rewardsNotifications.getRewardsPreferences(user._id) });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les préférences.' }); }
});

router.patch('/notification-preferences', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await rewardsNotifications.updateRewardsPreferences(user._id, req.body) });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible d’enregistrer les préférences.' }); }
});

// Declared before /points-claims/:claimId so "sources" is not read as an id.
router.get('/points-claims/sources', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await rewardsClaims.listClaimSources({ userId: user._id }) });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger tes opérations.' }); }
});

router.post('/points-claims', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    const result = await rewardsClaims.createPointClaim({
      userId: user._id,
      sourceType: req.body?.sourceType,
      sourceId: req.body?.sourceId,
      comment: req.body?.comment,
    });
    return res.status(result.created ? 201 : 200).json({ success: true, data: result });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible d’envoyer la demande.' }); }
});

router.get('/points-claims', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await rewardsClaims.listPointClaims({ userId: user._id, page: req.query?.page, limit: req.query?.limit }) });
  } catch (_) { return res.status(500).json({ error: 'Impossible de charger les demandes.' }); }
});

router.get('/points-claims/:claimId', async (req, res) => {
  try {
    const user = await authenticatedUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await rewardsClaims.getPointClaim({ userId: user._id, claimId: req.params.claimId }) });
  } catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Impossible de charger cette demande.' }); }
});

module.exports = router;
