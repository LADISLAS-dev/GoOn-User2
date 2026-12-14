'use strict';

const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const User = require('../models/User');
const AIRecommendation = require('../models/AIRecommendation');
const { resolveCompanyAccess } = require('../services/rbacService');
const aiEngine = require('../services/ai/aiEngine');
const aiCache = require('../services/ai/aiCache');
const { recordAIHistory } = require('../services/ai/aiHistory');
const { emitAIEvent } = require('../services/ai/aiEvents');
const { getAdminDashboard, setModuleEnabled, recompute } = require('../services/ai/aiAdminService');
const {
  hideRecommendation,
  markRecommendation,
} = require('../services/ai/aiUserRecommendationService');
require('../services/ai/aiModules');

const router = express.Router();

function sendError(res, error, fallback) {
  const status = Number(error?.status) || 500;
  return res.status(status).json({ error: status < 500 ? error.message : fallback });
}

function languageFrom(req, user) {
  const requested = String(req.query.language || req.body?.language || user?.language || 'fr').toLowerCase();
  return requested.startsWith('en') ? 'en' : 'fr';
}

async function currentUser(req, res) {
  const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id language').lean();
  if (!user) {
    res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    return null;
  }
  return user;
}

async function resolveMerchant(req, res, companyId, permission) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const permissions = Array.isArray(permission) ? permission : [permission];
  let lastError = null;
  for (const key of permissions) {
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId, permission: key });
    if (!access.error) {
      const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id language').lean();
      if (!user) {
        res.status(401).json({ error: 'Compte utilisateur introuvable.' });
        return null;
      }
      return { access, user };
    }
    lastError = access.error;
    if (access.error.status !== 403) break;
  }
  res.status(lastError?.status || 403).json({ error: lastError?.message || 'Accès refusé.' });
  return null;
}

router.get('/health', async (req, res) => {
  try {
    const modules = await aiEngine.getModuleConfigs();
    return res.json({
      success: true,
      data: {
        enabled: modules.some((module) => module.enabled),
        modules,
        engine: 'deterministic-local-v1',
      },
    });
  } catch {
    return res.status(503).json({ error: 'Moteur IA indisponible.' });
  }
});

router.get('/for-you', authMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const language = languageFrom(req, user);
    const result = await aiEngine.runModule('user_recommendations', {
      userId: user._id,
      firebaseUid: req.user.uid,
      language,
      actorType: 'user',
      actorId: user._id,
      cacheKey: `ai:user_recommendations:${user._id}:${language}`,
    });
    return res.json({
      success: true,
      enabled: result.enabled,
      cached: Boolean(result.cached),
      degraded: Boolean(result.degraded),
      data: result.data || { items: [], generatedAt: new Date(), privacy: 'Aucune donnée sensible utilisée.' },
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger vos recommandations.');
  }
});

router.post('/for-you/:recommendationId/hide', authMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const row = await hideRecommendation({ userId: user._id, recommendationId: req.params.recommendationId });
    await aiCache.clear(`ai:user_recommendations:${user._id}:`);
    await recordAIHistory({
      moduleKey: 'user_recommendations',
      action: 'recommendation.hide',
      actorType: 'user',
      actorId: user._id,
      userId: user._id,
      outputSummary: String(row._id),
    });
    emitAIEvent('ai.recommendation.hidden', { moduleKey: 'user_recommendations', userId: user._id, payload: { recommendationId: String(row._id) } });
    return res.json({ success: true, data: { hidden: true } });
  } catch (error) {
    return sendError(res, error, 'Impossible de masquer cette recommandation.');
  }
});

router.post('/for-you/:recommendationId/:action(click|accept)', authMiddleware, async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const action = req.params.action === 'accept' ? 'accept' : 'click';
    const row = await markRecommendation({ userId: user._id, recommendationId: req.params.recommendationId, action });
    await recordAIHistory({
      moduleKey: 'user_recommendations',
      action: `recommendation.${action}`,
      actorType: 'user',
      actorId: user._id,
      userId: user._id,
      outputSummary: String(row._id),
    });
    emitAIEvent(`ai.recommendation.${action}`, { moduleKey: 'user_recommendations', userId: user._id, payload: { recommendationId: String(row._id) } });
    return res.json({ success: true, data: { action } });
  } catch (error) {
    return sendError(res, error, 'Impossible d’enregistrer cette action.');
  }
});

router.get('/merchant/:companyId/assistant', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const language = languageFrom(req, resolved.user);
    const result = await aiEngine.runModule('merchant_assistant', {
      companyId: resolved.access.company._id,
      language,
      actorType: 'merchant',
      actorId: resolved.user._id,
      cacheKey: `ai:merchant_assistant:${resolved.access.company._id}:${language}`,
    });
    return res.json({
      success: true,
      enabled: result.enabled,
      cached: Boolean(result.cached),
      degraded: Boolean(result.degraded),
      data: result.data,
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer l’assistant commerçant.');
  }
});

router.post('/merchant/:companyId/campaigns/generate', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'promotions:manage');
    if (!resolved) return;
    const type = String(req.body?.type || 'inactive').toLowerCase();
    const language = languageFrom(req, resolved.user);
    const result = await aiEngine.runModule('campaign_generator', {
      companyId: resolved.access.company._id,
      type,
      language,
      actorType: 'merchant',
      actorId: resolved.user._id,
      cacheKey: `ai:campaign_generator:${resolved.access.company._id}:${type}:${language}`,
    });
    if (result.data) {
      await recordAIHistory({
        moduleKey: 'campaign_generator',
        action: 'campaign.generated',
        actorType: 'merchant',
        actorId: resolved.user._id,
        companyId: resolved.access.company._id,
        inputSummary: `type=${type}`,
        outputSummary: result.data.name,
      });
      emitAIEvent('ai.campaign.generated', {
        moduleKey: 'campaign_generator',
        companyId: resolved.access.company._id,
        payload: { type, name: result.data.name, requiresApproval: true },
      });
    }
    return res.json({
      success: true,
      enabled: result.enabled,
      cached: Boolean(result.cached),
      degraded: Boolean(result.degraded),
      data: result.data,
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de générer cette campagne.');
  }
});

router.get('/merchant/:companyId/forecasts', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, 'analytics:read');
    if (!resolved) return;
    const result = await aiEngine.runModule('analytics_forecast', {
      companyId: resolved.access.company._id,
      actorType: 'merchant',
      actorId: resolved.user._id,
      cacheKey: `ai:analytics_forecast:${resolved.access.company._id}`,
    });
    return res.json({
      success: true,
      enabled: result.enabled,
      cached: Boolean(result.cached),
      degraded: Boolean(result.degraded),
      data: result.data,
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer les prévisions.');
  }
});

router.get('/merchant/:companyId/gamification-suggestions', authMiddleware, async (req, res) => {
  try {
    const resolved = await resolveMerchant(req, res, req.params.companyId, ['customers:read', 'analytics:read']);
    if (!resolved) return;
    const result = await aiEngine.runModule('gamification_suggestions', {
      companyId: resolved.access.company._id,
      actorType: 'merchant',
      actorId: resolved.user._id,
      cacheKey: `ai:gamification_suggestions:${resolved.access.company._id}`,
    });
    return res.json({
      success: true,
      enabled: result.enabled,
      cached: Boolean(result.cached),
      degraded: Boolean(result.degraded),
      data: result.data,
    });
  } catch (error) {
    return sendError(res, error, 'Impossible de préparer les suggestions de gamification.');
  }
});

router.get('/admin/dashboard', superAdminMiddleware, async (req, res) => {
  try {
    const data = await getAdminDashboard();
    return res.json({ success: true, data });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger le tableau de bord IA.' });
  }
});

router.patch('/admin/modules/:key', superAdminMiddleware, async (req, res) => {
  try {
    if (typeof req.body?.enabled !== 'boolean') {
      return res.status(400).json({ error: 'Le champ enabled doit être un booléen.' });
    }
    const actor = await User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean();
    const row = await setModuleEnabled(req.params.key, req.body.enabled, actor?._id || null);
    return res.json({ success: true, data: row });
  } catch (error) {
    return sendError(res, error, 'Impossible de modifier ce module IA.');
  }
});

router.post('/admin/recompute', superAdminMiddleware, async (req, res) => {
  try {
    const data = await recompute({
      moduleKey: String(req.body?.moduleKey || ''),
      companyId: String(req.body?.companyId || ''),
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, 'Impossible de relancer le calcul IA.');
  }
});

module.exports = router;
