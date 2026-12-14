'use strict';

const express = require('express');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const { logAuditEvent } = require('../services/auditLogService');
const { gamificationAdminService } = require('../services/gamificationAdminService');

const router = express.Router();
router.use(superAdminMiddleware);

const RESOURCES = {
  levels: 'level',
  badges: 'badge',
  missions: 'mission',
  challenges: 'challenge',
  bonuses: 'bonus',
  seasons: 'season',
};

function sendError(res, error, fallback) {
  const status = Number(error?.status) || 500;
  return res.status(status).json({ error: status < 500 ? error.message : fallback });
}

async function audit(req, kind, verb, document) {
  return logAuditEvent(req, {
    scope: 'platform',
    action: `gamification.${kind}.${verb}`,
    entityType: `gamification_${kind}`,
    entityId: String(document?._id || ''),
    changedFields: [],
  });
}

router.get('/overview', async (req, res) => {
  try {
    return res.json({ data: await gamificationAdminService.getOverview() });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la configuration.');
  }
});

router.post('/seed-defaults', async (req, res) => {
  try {
    await gamificationAdminService.ensureDefaults();
    await audit(req, 'level', 'seed', { _id: 'defaults' });
    return res.json({ data: await gamificationAdminService.listAll() });
  } catch (error) {
    return sendError(res, error, 'Impossible de créer la configuration par défaut.');
  }
});

for (const [plural, kind] of Object.entries(RESOURCES)) {
  router.get(`/${plural}`, async (req, res) => {
    try {
      const all = await gamificationAdminService.listAll();
      return res.json({ data: all[plural] });
    } catch (error) {
      return sendError(res, error, 'Impossible de charger la configuration.');
    }
  });

  router.post(`/${plural}`, async (req, res) => {
    try {
      const document = await gamificationAdminService.create(kind, req.body);
      await audit(req, kind, 'create', document);
      return res.status(201).json({ data: document });
    } catch (error) {
      return sendError(res, error, 'Impossible de créer cette configuration.');
    }
  });

  router.patch(`/${plural}/:id`, async (req, res) => {
    try {
      const document = await gamificationAdminService.update(kind, req.params.id, req.body);
      await audit(req, kind, 'update', document);
      return res.json({ data: document });
    } catch (error) {
      return sendError(res, error, 'Impossible de modifier cette configuration.');
    }
  });

  router.delete(`/${plural}/:id`, async (req, res) => {
    try {
      const removed = await gamificationAdminService.remove(kind, req.params.id);
      await audit(req, kind, 'delete', removed);
      return res.json({ data: removed });
    } catch (error) {
      return sendError(res, error, 'Impossible de supprimer cette configuration.');
    }
  });
}

module.exports = router;
