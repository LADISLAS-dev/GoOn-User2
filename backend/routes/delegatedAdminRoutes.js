const express = require('express');
const mongoose = require('mongoose');
const Company = require('../models/company');
const SalesOrder = require('../models/SalesOrder');
const authMiddleware = require('../middleware/authMiddleware');
const { findActiveDelegation, hasAssignedCompany, hasDelegatedPermission } = require('../services/platformDelegationService');

const router = express.Router();

router.use(authMiddleware);
router.use(async (req, res, next) => {
  try {
    const delegation = await findActiveDelegation(req.user?.uid, req.user?.email);
    if (!delegation) return res.status(403).json({ error: 'Accès délégué inactif.' });
    req.platformDelegation = delegation;
    return next();
  } catch (error) {
    console.error('Delegated access lookup failed:', error.message);
    return res.status(500).json({ error: 'Impossible de vérifier l’accès délégué.' });
  }
});

router.get('/companies', async (req, res) => {
  try {
    const companies = await Company.find({
      _id: { $in: req.platformDelegation.companyIds },
      'archive.archivedAt': null,
    })
      .select('name businessTypeId setupStatus isVerified location')
      .sort({ name: 1 })
      .lean();
    return res.json({ success: true, data: companies });
  } catch (error) {
    console.error('Delegated company list failed:', error.message);
    return res.status(500).json({ error: 'Impossible de charger les entreprises attribuées.' });
  }
});

router.get('/companies/:companyId/orders', async (req, res) => {
  const { companyId } = req.params;
  const delegation = req.platformDelegation;
  if (!mongoose.Types.ObjectId.isValid(companyId) || !hasAssignedCompany(delegation, companyId)) {
    return res.status(404).json({ error: 'Entreprise introuvable.' });
  }
  const activeCompany = await Company.findOne({ _id: companyId, 'archive.archivedAt': null }).select('_id').lean();
  if (!activeCompany) return res.status(404).json({ error: 'Entreprise introuvable.' });
  if (!hasDelegatedPermission(delegation, 'orders:read')) {
    return res.status(403).json({ error: 'Votre rôle ne permet pas de consulter les commandes.' });
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
  const filter = { companyId };
  try {
    const [orders, total] = await Promise.all([
      SalesOrder.find(filter)
        .select('orderNumber status channel fulfillmentType paymentStatus currency totalMinor createdAt customer.name')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SalesOrder.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: orders,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    console.error('Delegated order list failed:', error.message);
    return res.status(500).json({ error: 'Impossible de charger les commandes de cette entreprise.' });
  }
});

module.exports = router;