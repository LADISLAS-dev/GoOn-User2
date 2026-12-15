const express = require('express');
const { getActiveBusinessTypes, getCompanyCountsByCategory } = require('../services/businessTypeService');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const businessTypes = await getActiveBusinessTypes();
    let counts = new Map();
    try {
      counts = await getCompanyCountsByCategory();
    } catch (countError) {
      // A count failure must not hide the category list.
      console.warn('Unable to count companies by category:', countError.message);
    }
    return res.json({
      success: true,
      data: businessTypes.map(({ key, labels, icon, moduleKeys, sortOrder }) => ({
        key,
        labels,
        icon,
        moduleKeys: moduleKeys || [],
        sortOrder,
        companyCount: counts.get(String(key)) || 0,
      })),
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les domaines d’activité.' });
  }
});

module.exports = router;
