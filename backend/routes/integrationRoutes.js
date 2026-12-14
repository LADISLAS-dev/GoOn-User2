'use strict';

const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const User = require('../models/User');
const ConnectorInstallation = require('../models/ConnectorInstallation');
const IntegrationApplication = require('../models/IntegrationApplication');
const { resolveCompanyAccess } = require('../services/rbacService');
const {
  createApplication,
  getApplication,
  listApplications,
  revokeApplication,
  updateApplication,
} = require('../services/integrationAppService');
const { createApiKey, listApiKeys, revokeApiKey, rotateApiKey } = require('../services/apiKeyService');
const { webhookService } = require('../services/webhookService');
const {
  installConnector,
  listCompanyConnectors,
  listSyncRuns,
  removeConnector,
  syncConnector,
  testConnector,
  updateConnector,
} = require('../services/integrationConnectorService');
const {
  checkSmsConsent,
  getMessageStats,
  listMessages,
  recordBounce,
  sendEmail,
  sendSms,
  setSmsConsent,
} = require('../services/integrationMessagingService');
const { getIntegrationErrors, getIntegrationOverview } = require('../services/integrationObservabilityService');
const { listIntegrationLogs, logIntegration } = require('../services/integrationLogService');
const { EVENT_TYPES, SCOPES, listConnectors } = require('../services/integrationRegistry');
const WebhookDelivery = require('../models/WebhookDelivery');
const WebhookEndpoint = require('../models/WebhookEndpoint');
const IntegrationMessage = require('../models/IntegrationMessage');

const router = express.Router();

function fail(res, error, fallback = 'Opération impossible.') {
  const status = Number(error?.status) || 500;
  return res.status(status).json({ error: status >= 500 ? fallback : error.message });
}

function validId(value) {
  return mongoose.Types.ObjectId.isValid(String(value || ''));
}

async function currentUser(req, res) {
  const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id name email').lean();
  if (!user) {
    res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    return null;
  }
  return user;
}

async function resolveMerchant(req, res, companyId, permission) {
  if (!validId(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId, permission });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  const user = await currentUser(req, res);
  return user ? { access, user } : null;
}

router.use(authMiddleware);

router.get('/catalog', async (req, res) => {
  try {
    return res.json({
      success: true,
      data: {
        connectors: listConnectors(req.query.category),
        events: EVENT_TYPES,
        scopes: SCOPES,
      },
    });
  } catch (error) {
    return fail(res, error, 'Impossible de charger le catalogue.');
  }
});

/* ---------------- merchant connectors and messaging ---------------- */

router.get('/companies/:companyId/connectors', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:read');
    if (!resolved) return;
    return res.json({ success: true, data: await listCompanyConnectors(resolved.access.company._id, { category: req.query.category }) });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les connecteurs.');
  }
});

router.post('/companies/:companyId/connectors', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await installConnector({
      companyId: resolved.access.company._id,
      connectorKey: req.body?.connectorKey,
      config: req.body?.config || {},
      enabled: req.body?.enabled !== false,
      actorId: resolved.user._id,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return fail(res, error, 'Impossible d’installer le connecteur.');
  }
});

router.patch('/companies/:companyId/connectors/:connectorKey', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await updateConnector({
      companyId: resolved.access.company._id,
      connectorKey: req.params.connectorKey,
      input: req.body || {},
      actorId: resolved.user._id,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return fail(res, error, 'Impossible de modifier le connecteur.');
  }
});

router.delete('/companies/:companyId/connectors/:connectorKey', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    return res.json({
      success: true,
      data: await removeConnector({
        companyId: resolved.access.company._id,
        connectorKey: req.params.connectorKey,
        actorId: resolved.user._id,
      }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de désinstaller le connecteur.');
  }
});

router.post('/companies/:companyId/connectors/:connectorKey/test', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    return res.json({
      success: true,
      data: await testConnector({
        companyId: resolved.access.company._id,
        connectorKey: req.params.connectorKey,
        actorId: resolved.user._id,
      }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de tester le connecteur.');
  }
});

router.post('/companies/:companyId/connectors/:connectorKey/sync', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    return res.json({
      success: true,
      data: await syncConnector({
        companyId: resolved.access.company._id,
        connectorKey: req.params.connectorKey,
        direction: req.body?.direction,
        actorId: resolved.user._id,
      }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de synchroniser le connecteur.');
  }
});

router.get('/companies/:companyId/connectors/:connectorKey/sync-runs', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:read');
    if (!resolved) return;
    return res.json({
      success: true,
      data: await listSyncRuns(resolved.access.company._id, { connectorKey: req.params.connectorKey, limit: req.query.limit }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les synchronisations.');
  }
});

router.get('/companies/:companyId/messages', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:read');
    if (!resolved) return;
    return res.json({
      success: true,
      data: await listMessages({
        companyId: resolved.access.company._id,
        channel: req.query.channel,
        status: req.query.status,
        limit: req.query.limit,
      }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les messages.');
  }
});

router.post('/companies/:companyId/messages/email', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await sendEmail({
      companyId: resolved.access.company._id,
      provider: req.body?.provider,
      to: req.body?.to,
      subject: req.body?.subject,
      template: req.body?.template,
      data: req.body?.data || {},
      html: req.body?.html,
      text: req.body?.text,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return fail(res, error, 'Impossible d’envoyer l’e-mail.');
  }
});

router.get('/companies/:companyId/sms/consent', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:read');
    if (!resolved) return;
    return res.json({ success: true, data: await checkSmsConsent({ companyId: resolved.access.company._id, phone: req.query.phone }) });
  } catch (error) {
    return fail(res, error, 'Impossible de vérifier l’accord SMS.');
  }
});

router.post('/companies/:companyId/sms/consent', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await setSmsConsent({
      companyId: resolved.access.company._id,
      userId: resolved.user._id,
      phone: req.body?.phone,
      optedIn: req.body?.optedIn !== false,
      source: req.body?.source,
      reason: req.body?.reason,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return fail(res, error, 'Impossible d’enregistrer l’accord SMS.');
  }
});

router.post('/companies/:companyId/messages/sms', async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'modules:manage');
    if (!resolved) return;
    const data = await sendSms({
      companyId: resolved.access.company._id,
      provider: req.body?.provider,
      to: req.body?.to,
      body: req.body?.body,
      template: req.body?.template,
      data: req.body?.data || {},
      consentRequired: req.body?.consentRequired !== false,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return fail(res, error, 'Impossible d’envoyer le SMS.');
  }
});

/* ---------------- admin integrations ---------------- */

router.use('/admin', superAdminMiddleware);

router.get('/admin/overview', async (req, res) => {
  try {
    return res.json({ success: true, data: await getIntegrationOverview({ days: req.query.days }) });
  } catch (error) {
    return fail(res, error, 'Impossible de charger l’observabilité des intégrations.');
  }
});

router.get('/admin/errors', async (req, res) => {
  try {
    return res.json({ success: true, data: await getIntegrationErrors({ limit: req.query.limit }) });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les erreurs.');
  }
});

router.get('/admin/applications', async (req, res) => {
  try {
    return res.json({ success: true, data: await listApplications({ companyId: req.query.companyId, status: req.query.status, limit: req.query.limit }) });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les applications.');
  }
});

router.post('/admin/applications', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const companyId = req.body?.companyId;
    if (!validId(companyId)) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    const data = await createApplication({
      ownerId: req.body?.ownerId && validId(req.body.ownerId) ? req.body.ownerId : user._id,
      companyId,
      input: req.body || {},
      actorId: user._id,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return fail(res, error, 'Impossible de créer l’application.');
  }
});

router.get('/admin/applications/:id', async (req, res) => {
  try {
    const [data, keys, webhooks] = await Promise.all([
      getApplication(req.params.id),
      listApiKeys(req.params.id),
      webhookService.listEndpoints({ applicationId: req.params.id }),
    ]);
    return res.json({ success: true, data: { application: data, keys, webhooks } });
  } catch (error) {
    return fail(res, error, 'Impossible de charger l’application.');
  }
});

router.patch('/admin/applications/:id', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    return res.json({ success: true, data: await updateApplication({ applicationId: req.params.id, input: req.body || {}, actorId: user._id }) });
  } catch (error) {
    return fail(res, error, 'Impossible de modifier l’application.');
  }
});

router.post('/admin/applications/:id/revoke', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    return res.json({
      success: true,
      data: await revokeApplication({ applicationId: req.params.id, actorId: user._id, reason: req.body?.reason }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de révoquer l’application.');
  }
});

router.get('/admin/applications/:id/keys', async (req, res) => {
  try {
    return res.json({ success: true, data: await listApiKeys(req.params.id) });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les clés.');
  }
});

router.post('/admin/applications/:id/keys', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const data = await createApiKey({
      applicationId: req.params.id,
      name: req.body?.name,
      scopes: req.body?.scopes,
      expiresAt: req.body?.expiresAt,
      environment: req.body?.environment,
      actorId: user._id,
    });
    return res.status(201).json({ success: true, data, warning: 'La clé complète ne sera plus affichée.' });
  } catch (error) {
    return fail(res, error, 'Impossible de créer la clé.');
  }
});

router.post('/admin/applications/:id/keys/:keyId/rotate', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const data = await rotateApiKey({ applicationId: req.params.id, keyId: req.params.keyId, actorId: user._id });
    return res.status(201).json({ success: true, data, warning: 'L’ancienne clé est révoquée. La nouvelle clé ne sera plus affichée.' });
  } catch (error) {
    return fail(res, error, 'Impossible de renouveler la clé.');
  }
});

router.post('/admin/applications/:id/keys/:keyId/revoke', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    return res.json({
      success: true,
      data: await revokeApiKey({ applicationId: req.params.id, keyId: req.params.keyId, actorId: user._id }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de révoquer la clé.');
  }
});

router.get('/admin/applications/:id/webhooks', async (req, res) => {
  try {
    return res.json({ success: true, data: await webhookService.listEndpoints({ applicationId: req.params.id }) });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les webhooks.');
  }
});

router.post('/admin/applications/:id/webhooks', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const data = await webhookService.createEndpoint({
      applicationId: req.params.id,
      url: req.body?.url,
      description: req.body?.description,
      eventTypes: req.body?.eventTypes || req.body?.events,
      actorId: user._id,
    });
    return res.status(201).json({ success: true, data, warning: 'Le secret de signature ne sera plus affiché.' });
  } catch (error) {
    return fail(res, error, 'Impossible de créer le webhook.');
  }
});

router.patch('/admin/webhooks/:webhookId', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    return res.json({
      success: true,
      data: await webhookService.updateEndpoint({ endpointId: req.params.webhookId, input: req.body || {}, actorId: user._id }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de modifier le webhook.');
  }
});

router.post('/admin/webhooks/:webhookId/rotate', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const data = await webhookService.rotateEndpointSecret({ endpointId: req.params.webhookId, actorId: user._id });
    return res.json({ success: true, data, warning: 'Le nouveau secret ne sera plus affiché.' });
  } catch (error) {
    return fail(res, error, 'Impossible de renouveler le secret.');
  }
});

router.get('/admin/deliveries', async (req, res) => {
  try {
    return res.json({
      success: true,
      data: await webhookService.listDeliveries({
        applicationId: req.query.applicationId,
        endpointId: req.query.endpointId,
        status: req.query.status,
        limit: req.query.limit,
      }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les livraisons.');
  }
});

router.post('/admin/deliveries/:deliveryId/replay', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    return res.status(201).json({
      success: true,
      data: await webhookService.replayDelivery({ deliveryId: req.params.deliveryId, actorId: user._id }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de rejouer la livraison.');
  }
});

router.get('/admin/connectors', async (req, res) => {
  try {
    const [installs, runs] = await Promise.all([
      ConnectorInstallation.find({}).sort({ updatedAt: -1 }).limit(500).lean(),
      require('../models/ConnectorSyncRun').find({}).sort({ createdAt: -1 }).limit(100).lean(),
    ]);
    return res.json({ success: true, data: { installations: installs, syncs: runs } });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les connecteurs.');
  }
});

router.get('/admin/logs', async (req, res) => {
  try {
    return res.json({
      success: true,
      data: await listIntegrationLogs({
        companyId: req.query.companyId,
        applicationId: req.query.applicationId,
        level: req.query.level,
        action: req.query.action,
        limit: req.query.limit,
      }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les journaux.');
  }
});

router.get('/admin/messages', async (req, res) => {
  try {
    return res.json({
      success: true,
      data: await listMessages({ channel: req.query.channel, status: req.query.status, companyId: req.query.companyId, limit: req.query.limit }),
    });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les messages.');
  }
});

router.get('/admin/messages/stats', async (req, res) => {
  try {
    return res.json({ success: true, data: await getMessageStats({ companyId: req.query.companyId, days: req.query.days }) });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les statistiques des messages.');
  }
});

router.post('/admin/email/bounces', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const data = await recordBounce({
      providerMessageId: req.body?.providerMessageId,
      recipient: req.body?.recipient,
      reason: req.body?.reason,
    });
    if (!data) return res.status(404).json({ error: 'Message introuvable.' });
    return res.json({ success: true, data });
  } catch (error) {
    return fail(res, error, 'Impossible d’enregistrer le bounce.');
  }
});

router.get('/admin/applications/:id/usage', async (req, res) => {
  try {
    const application = await IntegrationApplication.findById(req.params.id).lean();
    if (!application) return res.status(404).json({ error: 'Application introuvable.' });
    const [deliveries, messages] = await Promise.all([
      WebhookDelivery.countDocuments({ applicationId: application._id }),
      IntegrationMessage.countDocuments({ companyId: application.companyId }),
    ]);
    return res.json({
      success: true,
      data: {
        application: {
          requestCount: application.requestCount,
          rateLimitPerMinute: application.rateLimitPerMinute,
          monthlyQuota: application.monthlyQuota,
        },
        webhookDeliveries: deliveries,
        messages,
      },
    });
  } catch (error) {
    return fail(res, error, 'Impossible de charger l’usage.');
  }
});

router.get('/admin/webhooks', async (req, res) => {
  try {
    return res.json({ success: true, data: await WebhookEndpoint.find({}).sort({ createdAt: -1 }).limit(500).lean() });
  } catch (error) {
    return fail(res, error, 'Impossible de charger les webhooks.');
  }
});

router.post('/admin/logs', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    await logIntegration('admin.note', { actorId: user._id, message: req.body?.message, level: 'info' });
    return res.status(201).json({ success: true });
  } catch (error) {
    return fail(res, error, 'Impossible d’ajouter la note.');
  }
});

module.exports = router;
