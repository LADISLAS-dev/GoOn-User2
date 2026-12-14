const express = require('express');
const mongoose = require('mongoose');
const Company = require('../models/company');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const LoyaltyTransaction = require('../models/LoyaltyTransaction');
const User = require('../models/User');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { getCompanyModuleKeys } = require('../services/businessModuleService');

const router = express.Router();
router.use(authMiddleware);

function moduleEnabled(company) {
  return getCompanyModuleKeys(company).includes('loyalty');
}

router.get('/company/:companyId/me', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const company = await Company.findById(req.params.companyId)
      .select('categoryId categoryIds businessTypeId platformConfig enabledModules setupStatus profileValidatedAt')
      .lean();
    if (!company || !(company.setupStatus === 'ready' || company.profileValidatedAt)) {
      return res.status(404).json({ error: 'Entreprise introuvable.' });
    }
    if (!moduleEnabled(company)) return res.status(404).json({ error: 'Le programme fidélité n’est pas activé.' });
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id');
    if (!user) return res.status(401).json({ error: 'Utilisateur authentifié introuvable.' });
    const [accounts, transactions] = await Promise.all([
      LoyaltyAccount.find({ companyId: company._id, userId: user._id })
        .select('currency pointsBalance lifetimeEarnedPoints')
        .lean(),
      LoyaltyTransaction.find({ companyId: company._id, userId: user._id })
        .select('currency points createdAt')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
    ]);
    return res.json({ success: true, data: { accounts, transactions } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les points fidélité.' });
  }
});

router.get('/company/:companyId/summary', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'loyalty:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!moduleEnabled(access.company)) return res.status(404).json({ error: 'Le programme fidélité n’est pas activé.' });
    const [accounts, recentTransactions, companyOrders, companyAppointments] = await Promise.all([
      LoyaltyAccount.find({ companyId: access.company._id }).select('userId pointsBalance currency').lean(),
      LoyaltyTransaction.find({ companyId: access.company._id })
        .populate('userId', 'name email')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      SalesOrder.find({ companyId: access.company._id, paymentStatus: 'paid' }).select('_id orderNumber createdBy currency totalMinor paidMinor createdAt').lean(),
      Appointment.find({ companyId: access.company._id, paymentStatus: 'paid' }).select('_id date').lean(),
    ]);
    const orderIds = companyOrders.map((order) => String(order._id));
    const appointmentIds = companyAppointments.map((appointment) => String(appointment._id));
    const sources = [
      ...(orderIds.length ? [{ sourceType: 'paid_order', sourceId: { $in: orderIds } }] : []),
      ...(appointmentIds.length ? [{ sourceType: 'paid_appointment', sourceId: { $in: appointmentIds } }] : []),
    ];
    const globalTransactions = sources.length ? await GoOnRewardsTransaction.find({ type: 'earn', $or: sources })
      .populate('userId', 'name email').sort({ createdAt: -1 }).limit(100).lean() : [];
    const globalEarnedPoints = globalTransactions.reduce((sum, tx) => sum + Number(tx.points || 0), 0);
    const orderMap = new Map(companyOrders.map((order) => [String(order._id), order]));
    const appointmentMap = new Map(companyAppointments.map((appointment) => [String(appointment._id), appointment]));
    const globalEarners = new Map();
    for (const tx of globalTransactions) {
      const key = String(tx.userId?._id || tx.userId || 'unknown');
      const current = globalEarners.get(key) || { user: tx.userId && typeof tx.userId === 'object' ? { _id: tx.userId._id, name: tx.userId.name, email: tx.userId.email } : null, earnedPoints: 0, orderCount: 0 };
      current.earnedPoints += Number(tx.points || 0);
      current.orderCount += 1;
      globalEarners.set(key, current);
    }
    return res.json({
      success: true,
      data: {
        memberCount: accounts.length,
        pointsOutstanding: accounts.reduce((sum, account) => sum + Number(account.pointsBalance || 0), 0),
        recentTransactions,
        goOnRewards: {
          earnedPoints: globalEarnedPoints,
          earnerCount: globalEarners.size,
          recentEarners: [...globalEarners.values()].sort((a, b) => b.earnedPoints - a.earnedPoints).slice(0, 20),
          recentTransactions: globalTransactions.slice(0, 20).map((tx) => ({
            _id: tx._id, points: tx.points, balanceAfter: tx.balanceAfter, createdAt: tx.createdAt,
            user: tx.userId && typeof tx.userId === 'object' ? { _id: tx.userId._id, name: tx.userId.name, email: tx.userId.email } : null,
            order: tx.sourceType === 'paid_order' && orderMap.has(String(tx.sourceId)) ? { _id: orderMap.get(String(tx.sourceId))._id, orderNumber: orderMap.get(String(tx.sourceId)).orderNumber } : null,
            appointment: tx.sourceType === 'paid_appointment' && appointmentMap.has(String(tx.sourceId)) ? { _id: tx.sourceId, date: appointmentMap.get(String(tx.sourceId)).date } : null,
          })),
        },
      },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger le bilan fidélité.' });
  }
});

module.exports = router;