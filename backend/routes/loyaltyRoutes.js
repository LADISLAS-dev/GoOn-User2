const express = require('express');
const mongoose = require('mongoose');
const Company = require('../models/company');
const LoyaltyAccount = require('../models/LoyaltyAccount');
const LoyaltyTransaction = require('../models/LoyaltyTransaction');
const User = require('../models/User');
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
    const [accounts, recentTransactions] = await Promise.all([
      LoyaltyAccount.find({ companyId: access.company._id }).select('userId pointsBalance currency').lean(),
      LoyaltyTransaction.find({ companyId: access.company._id })
        .populate('userId', 'name email')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
    ]);
    return res.json({
      success: true,
      data: {
        memberCount: accounts.length,
        pointsOutstanding: accounts.reduce((sum, account) => sum + Number(account.pointsBalance || 0), 0),
        recentTransactions,
      },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger le bilan fidélité.' });
  }
});

module.exports = router;