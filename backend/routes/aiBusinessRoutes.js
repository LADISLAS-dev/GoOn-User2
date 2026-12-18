const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { logAuditEvent } = require('../services/auditLogService');
const eventOutboxService = require('../services/eventOutboxService');
const meetingFeatureFlagService = require('../services/meetingFeatureFlagService');
const privacyPolicyService = require('../services/privacy/privacyPolicyService');
const privacyAccessService = require('../services/privacy/privacyAccessService');
const businessMemoryGraphService = require('../services/aiBusiness/businessMemoryGraphService');
const memoryRetrievalService = require('../services/aiBusiness/memoryRetrievalService');
const memoryQualityService = require('../services/aiBusiness/memoryQualityService');
const knowledgeIndexService = require('../services/aiBusiness/knowledgeIndexService');
const ragAnswerService = require('../services/aiBusiness/ragAnswerService');
const executiveCopilotService = require('../services/aiBusiness/executiveCopilotService');
const workflowConditionEngine = require('../services/aiBusiness/workflowConditionEngine');
const workflowScheduler = require('../services/aiBusiness/workflowScheduler');
const aiEvaluationService = require('../services/aiBusiness/aiEvaluationService');
const aiLearningService = require('../services/aiBusiness/aiLearningService');
const aiBusinessAnalyticsService = require('../services/aiBusiness/aiBusinessAnalyticsService');
const aiSecurityService = require('../services/aiBusiness/aiSecurityService');
const { asArray } = require('../services/aiBusiness/phase5Core');
const eventBusService = require('../services/eventBusService');

const router = express.Router();
router.use(authMiddleware);

const FAILURE_MESSAGES = {
  memory: 'Impossible de traiter la mémoire métier IA.',
  rag: 'Impossible de traiter la recherche IA.',
  copilot: 'Impossible de générer le copilot exécutif.',
  workflows: 'Impossible de traiter le workflow IA.',
  quality: 'Impossible de traiter la qualité IA.',
  security: 'Impossible de traiter le contrôle de sécurité IA.',
  analytics: 'Impossible de traiter les analyses IA.',
};

function sendError(res, error, fallback = 'Erreur interne.') {
  const status = Number(error?.status) || 500;
  const payload = { error: status < 500 ? error.message : fallback };
  if (error?.code) payload.code = error.code;
  return res.status(status).json(payload);
}

function isValidObjectId(value) {
  return mongoose.Types.ObjectId.isValid(String(value || ''));
}

function buildOutboxEvent({ eventType, aggregateId, aggregateType = 'business_company', companyId = null, actorId = null, data = {} }) {
  return {
    eventType,
    aggregateType,
    aggregateId: String(aggregateId),
    payload: {
      companyId: companyId ? String(companyId) : null,
      actorId: actorId ? String(actorId) : null,
      data: data && typeof data === 'object' ? data : {},
    },
  };
}

async function queueEvent(event) {
  if (!event || !eventBusService?.MEETING_EVENT_TYPES) return false;
  try {
    await eventOutboxService.createEvent(event);
    return true;
  } catch (_) {
    return false;
  }
}

async function logAudit(req, access, { action, entityType, entityId, changedFields = [], reason = '' }) {
  await logAuditEvent(req, {
    companyId: access.company._id,
    actorId: access.user._id,
    action,
    entityType,
    entityId: String(entityId || access.company._id).slice(0, 80),
    changedFields,
    ...(reason ? { reason: String(reason).slice(0, 500) } : {}),
  });
}

async function resolveAccess(req, res, companyId, permission) {
  if (!isValidObjectId(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const access = await resolveCompanyAccess({
    firebaseUid: req.user?.uid,
    companyId: String(companyId),
    permission,
  });
  if (access?.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  return access;
}

async function assertFeature(access, res, featureKey) {
  let features;
  try {
    features = await meetingFeatureFlagService.resolveMeetingFeatures({
      companyId: access.company._id,
      userId: access.user._id,
    });
  } catch (_) {
    res.status(503).json({ error: 'Les fonctionnalités IA sont temporairement indisponibles.', code: 'FEATURE_FLAGS_UNAVAILABLE' });
    return false;
  }
  const flag = features?.[featureKey];
  if (flag && flag.enabled === false) {
    res.status(403).json({
      error: 'Cette fonctionnalité IA est désactivée pour votre entreprise ou votre compte.',
      code: 'FEATURE_DISABLED',
      feature: featureKey,
    });
    return false;
  }
  return true;
}

async function authorizePrivacy(req, res, access, { resourceType = 'ai_business', resourceId = '', entityType = 'business_company', entityId = '', policy = null } = {}) {
  try {
    return await privacyAccessService.authorizePrivacyAccess({
      action: 'summary.read',
      companyId: access.company._id,
      access,
      req,
      policy: policy || undefined,
      resourceType,
      resourceId: resourceId || String(access.company._id),
      entityType,
      entityId: entityId || String(access.company._id),
      audit: true,
    });
  } catch (error) {
    sendError(res, error, 'Accès refusé par la politique de confidentialité.');
    return null;
  }
}

async function prepareContext(req, res, { companyId, permission, feature, resourceType = 'ai_business', entityType = 'business_company', entityId = '', resourceId = '' }) {
  const access = await resolveAccess(req, res, companyId, permission);
  if (!access) return null;
  if (feature && !await assertFeature(access, res, feature)) return null;
  let policy = null;
  try {
    policy = await privacyPolicyService.resolveRuntimePolicy({ companyId: access.company._id });
  } catch (_) {
    policy = null;
  }
  if (!await authorizePrivacy(req, res, access, {
    resourceType,
    entityType,
    entityId: entityId || access.company._id,
    resourceId: resourceId || access.company._id,
    policy,
  })) return null;
  return { access, policy };
}

// ---------------------------------------------------------------------------
// Business memory graph 2.0
// ---------------------------------------------------------------------------

router.get('/memory/graph', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:memory:read',
      feature: 'aiBusinessMemoryGraph',
      resourceType: 'ai_memory',
      entityType: 'business_memory_node',
    });
    if (!context) return;
    const { access } = context;
    const graph = await businessMemoryGraphService.getMemoryGraph({
      companyId: access.company._id,
      userId: access.user._id,
      roleKey: access.role?.key || '',
      isOwner: Boolean(access.isOwner),
      nodeTypes: req.query.nodeTypes ? String(req.query.nodeTypes).split(',').map((item) => item.trim()).filter(Boolean) : [],
      memoryTiers: req.query.memoryTiers ? String(req.query.memoryTiers).split(',').map((item) => item.trim()).filter(Boolean) : [],
      customerId: req.query.customerId || null,
      meetingId: req.query.meetingId || null,
      includeContent: req.query.includeContent === 'true',
      limit: req.query.limit,
    });
    await logAudit(req, access, {
      action: 'ai_memory.read',
      entityType: 'business_memory_node',
      entityId: String(access.company._id),
      changedFields: ['nodeType', 'memoryTier'],
    });
    return res.json({ success: true, data: graph });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.get('/memory/retrieve', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:memory:read',
      feature: 'aiBusinessMemoryGraph',
      resourceType: 'ai_memory',
      entityType: 'business_memory_node',
    });
    if (!context) return;
    const { access } = context;
    const result = await memoryRetrievalService.retrieveMemories({
      companyId: access.company._id,
      userId: access.user._id,
      roleKey: access.role?.key || '',
      isOwner: Boolean(access.isOwner),
      query: req.query.q || req.query.query || '',
      customerId: req.query.customerId || null,
      meetingId: req.query.meetingId || null,
      limit: req.query.limit,
      updateAccess: req.query.track === 'true',
    });
    await logAudit(req, access, {
      action: 'ai_memory.read',
      entityType: 'business_memory_node',
      entityId: String(access.company._id),
      changedFields: ['nodeType', 'memoryTier'],
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.post('/memory/nodes', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:memory:manage',
      feature: 'aiBusinessMemoryGraph',
      resourceType: 'ai_memory',
      entityType: 'business_memory_node',
    });
    if (!context) return;
    const { access } = context;
    const node = await businessMemoryGraphService.createMemoryNode({
      companyId: access.company._id,
      userId: access.user._id,
      nodeType: body.nodeType,
      memoryTier: body.memoryTier,
      memoryLevel: body.memoryLevel,
      title: body.title,
      summary: body.summary,
      content: body.content,
      sensitive: body.sensitive === true,
      policy: body.policy || null,
      privacyProfileKey: context.policy?.profileKey || body.privacyProfileKey || '',
      sourceType: body.sourceType || 'manual',
      sourceId: body.sourceId || '',
      customerId: body.customerId || null,
      meetingId: body.meetingId || null,
      taskId: body.taskId || null,
      documentId: body.documentId || null,
      actionId: body.actionId || null,
      outcomeId: body.outcomeId || '',
      importance: body.importance,
      confidence: body.confidence,
      tags: body.tags || [],
      expiresAt: body.expiresAt || null,
      metadata: body.metadata || {},
    });
    await logAudit(req, access, {
      action: 'ai_memory.node_create',
      entityType: 'business_memory_node',
      entityId: String(node?._id || access.company._id),
      changedFields: ['nodeType', 'memoryTier', 'sensitive', 'contentEncrypted'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.memory.node_created',
      aggregateType: 'business_memory_node',
      aggregateId: String(node?._id || access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.memory.node_create', nodeType: node?.nodeType, memoryTier: node?.memoryTier, sensitive: node?.sensitive === true, contentEncrypted: node?.contentEncrypted === true },
    }));
    return res.json({ success: true, data: node });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.post('/memory/relations', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:memory:manage',
      feature: 'aiBusinessMemoryGraph',
      resourceType: 'ai_memory',
      entityType: 'business_memory_relation',
    });
    if (!context) return;
    const { access } = context;
    const relation = await businessMemoryGraphService.createMemoryRelation({
      companyId: access.company._id,
      userId: access.user._id,
      fromNodeId: body.fromNodeId,
      toNodeId: body.toNodeId,
      relationType: body.relationType,
      weight: body.weight,
      confidence: body.confidence,
      evidence: body.evidence || '',
      metadata: body.metadata || {},
    });
    await logAudit(req, access, {
      action: 'ai_memory.node_create',
      entityType: 'business_memory_relation',
      entityId: String(relation?._id || access.company._id),
      changedFields: ['relationType', 'confidence'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.memory.node_created',
      aggregateType: 'business_memory_relation',
      aggregateId: String(relation?._id || access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.memory.relation_create', relationType: relation?.relationType, reused: relation?.reused === true },
    }));
    return res.json({ success: true, data: relation });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.post('/memory/nodes/:nodeId/archive', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.body?.companyId || req.query.companyId,
      permission: 'ai:memory:manage',
      feature: 'aiBusinessMemoryGraph',
      resourceType: 'ai_memory',
      entityType: 'business_memory_node',
      entityId: req.params.nodeId,
      resourceId: req.params.nodeId,
    });
    if (!context) return;
    const { access } = context;
    const node = await businessMemoryGraphService.archiveMemoryNode({
      companyId: access.company._id,
      userId: access.user._id,
      nodeId: req.params.nodeId,
      reason: req.body?.reason || '',
    });
    await logAudit(req, access, {
      action: 'ai_memory.node_archive',
      entityType: 'business_memory_node',
      entityId: String(node?._id || req.params.nodeId),
      changedFields: ['status'],
      reason: req.body?.reason || '',
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.memory.node_archived',
      aggregateType: 'business_memory_node',
      aggregateId: String(node?._id || req.params.nodeId),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.memory.node_archive', status: 'archived' },
    }));
    return res.json({ success: true, data: node });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.get('/memory/policies', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:memory:read',
      feature: 'aiBusinessMemoryGraph',
      resourceType: 'ai_memory',
      entityType: 'memory_access_policy',
    });
    if (!context) return;
    const policies = await businessMemoryGraphService.listAccessPolicies({ companyId: context.access.company._id });
    return res.json({ success: true, data: { policies, count: policies.length } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.post('/memory/policies', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:memory:manage',
      feature: 'aiBusinessMemoryGraph',
      resourceType: 'ai_memory',
      entityType: 'memory_access_policy',
    });
    if (!context) return;
    const { access } = context;
    const policy = await businessMemoryGraphService.createAccessPolicy({
      companyId: access.company._id,
      userId: access.user._id,
      name: body.name,
      scope: body.scope,
      roleKey: body.roleKey,
      targetUserId: body.targetUserId || body.userId || null,
      customerId: body.customerId || null,
      meetingId: body.meetingId || null,
      memoryTiers: body.memoryTiers || [],
      nodeTypes: body.nodeTypes || [],
      allowedRoles: body.allowedRoles || [],
      canRead: body.canRead !== false,
      canWrite: body.canWrite === true,
      canShare: body.canShare === true,
      canExport: body.canExport === true,
      retentionDays: body.retentionDays,
      privacyProfileKey: body.privacyProfileKey || 'standard',
    });
    await logAudit(req, access, {
      action: 'ai_memory.policy_create',
      entityType: 'memory_access_policy',
      entityId: String(policy?._id || access.company._id),
      changedFields: ['scope', 'privacyProfileKey', 'sensitive'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.memory.policy_created',
      aggregateType: 'memory_access_policy',
      aggregateId: String(policy?._id || access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.memory.policy_create', scope: policy?.scope, canRead: policy?.canRead === true },
    }));
    return res.json({ success: true, data: policy });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

router.get('/memory/quality', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:memory:read',
      feature: 'aiBusinessMemoryGraph',
      resourceType: 'ai_memory',
      entityType: 'business_memory_node',
    });
    if (!context) return;
    const { access } = context;
    const quality = await memoryQualityService.evaluateMemoryQuality({
      companyId: access.company._id,
      staleDays: req.query.staleDays,
    });
    await logAudit(req, access, {
      action: 'ai_memory.read',
      entityType: 'business_memory_node',
      entityId: String(access.company._id),
      changedFields: ['confidence', 'sensitive'],
    });
    return res.json({ success: true, data: quality });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.memory);
  }
});

// ---------------------------------------------------------------------------
// RAG enterprise search
// ---------------------------------------------------------------------------

router.post('/rag/query', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:rag:query',
      feature: 'aiRagEnterpriseSearch',
      resourceType: 'ai_rag',
      entityType: 'knowledge_document',
    });
    if (!context) return;
    const { access } = context;
    const result = await ragAnswerService.answerRagQuery({
      companyId: access.company._id,
      userId: access.user._id,
      question: body.question || body.query || '',
      topK: body.topK,
      mode: body.mode,
      sensitiveValues: Array.isArray(body.sensitiveValues) ? body.sensitiveValues : [],
      culture: body.culture || 'fr',
      includeMemory: body.includeMemory !== false,
    });
    try {
      await aiBusinessAnalyticsService.recordRagUsage({
        companyId: access.company._id,
        userId: access.user._id,
        result,
      });
    } catch (_) {
      // Usage metrics are best effort and must not fail the query.
    }
    await logAudit(req, access, {
      action: 'ai_rag.query',
      entityType: 'knowledge_document',
      entityId: String(result?.sources?.[0]?.documentId || access.company._id),
      changedFields: ['confidence', 'costUsd', 'riskLevel'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.rag.queried',
      aggregateType: 'knowledge_document',
      aggregateId: String(result?.sources?.[0]?.documentId || access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: {
        action: 'ai.rag.query',
        mode: result?.mode,
        fallbackUsed: result?.fallbackUsed === true,
        sourceCount: result?.sources?.length || 0,
        confidence: result?.confidence || 0,
        costUsd: result?.costUsd || 0,
      },
    }));
    if (result?.security?.inputRisk === 'high' || result?.security?.inputRisk === 'critical') {
      await queueEvent(buildOutboxEvent({
        eventType: 'ai.security.input_blocked',
        aggregateType: 'business_company',
        aggregateId: String(access.company._id),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.rag.query', riskLevel: result.security.inputRisk },
      }));
    }
    return res.json({ success: true, data: result });
  } catch (error) {
    if (error?.code === 'AI_SECURITY_INPUT_BLOCKED') {
      await queueEvent(buildOutboxEvent({
        eventType: 'ai.security.input_blocked',
        aggregateType: 'business_company',
        aggregateId: String(req.body?.companyId || req.query.companyId || 'unknown'),
        companyId: req.body?.companyId || req.query.companyId || null,
        actorId: null,
        data: { action: 'ai.rag.query', code: error.code, findings: (error.findings || []).map((item) => item.id) },
      }));
    }
    return sendError(res, error, FAILURE_MESSAGES.rag);
  }
});

router.post('/rag/index', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:knowledge:index',
      feature: 'aiRagEnterpriseSearch',
      resourceType: 'ai_rag',
      entityType: 'knowledge_document',
    });
    if (!context) return;
    const { access } = context;
    const indexed = await knowledgeIndexService.indexDocument({
      companyId: access.company._id,
      userId: access.user._id,
      title: body.title,
      sourceType: body.sourceType,
      sourceId: body.sourceId,
      content: body.content,
      summary: body.summary,
      language: body.language,
      tags: body.tags || [],
      sensitivity: body.sensitivity,
      privacyProfileKey: context.policy?.profileKey || body.privacyProfileKey || 'standard',
      metadata: body.metadata || {},
      chunkSize: body.chunkSize,
      chunkOverlap: body.chunkOverlap,
    });
    await logAudit(req, access, {
      action: 'ai_knowledge.index',
      entityType: 'knowledge_document',
      entityId: String(indexed?.document?._id || access.company._id),
      changedFields: ['chunkCount', 'sensitivity', 'sourceType'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.knowledge.indexed',
      aggregateType: 'knowledge_document',
      aggregateId: String(indexed?.document?._id || access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: {
        action: 'ai.knowledge.index',
        sourceType: indexed?.document?.sourceType,
        chunksCount: indexed?.chunksCount || 0,
        reused: indexed?.reused === true,
        embedded: indexed?.embedded === true,
      },
    }));
    return res.json({ success: true, data: indexed });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.rag);
  }
});

router.get('/rag/documents', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:rag:query',
      feature: 'aiRagEnterpriseSearch',
      resourceType: 'ai_rag',
      entityType: 'knowledge_document',
    });
    if (!context) return;
    const { access } = context;
    const documents = await knowledgeIndexService.listKnowledgeDocuments({
      companyId: access.company._id,
      sourceType: req.query.sourceType || '',
      limit: req.query.limit,
    });
    await logAudit(req, access, {
      action: 'ai_knowledge.list',
      entityType: 'knowledge_document',
      entityId: String(access.company._id),
      changedFields: ['sourceType', 'sensitivity'],
    });
    return res.json({ success: true, data: { documents, count: documents.length } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.rag);
  }
});

// ---------------------------------------------------------------------------
// Executive copilot & Daily CEO Brief
// ---------------------------------------------------------------------------

router.get('/executive/copilot', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:executive:copilot:read',
      feature: 'aiExecutiveCopilot',
      resourceType: 'ai_copilot',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const copilot = await executiveCopilotService.buildExecutiveCopilot({
      companyId: access.company._id,
      userId: access.user._id,
      roleKey: access.role?.key || '',
      isOwner: Boolean(access.isOwner),
      isManager: Boolean(access.isOwner || access.role?.key === 'manager'),
      periodDays: req.query.periodDays,
      question: req.query.q || req.query.question || '',
      includeBrief: req.query.brief !== 'false',
    });
    try {
      await aiBusinessAnalyticsService.recordUsage({
        companyId: access.company._id,
        userId: access.user._id,
        feature: 'copilot',
        requests: 1,
        timeSavedMinutes: 10,
      });
    } catch (_) {
      // Usage tracking is best effort.
    }
    await logAudit(req, access, {
      action: 'ai_copilot.read',
      entityType: 'business_company',
      entityId: String(access.company._id),
      changedFields: ['periodDays', 'status'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.copilot.viewed',
      aggregateType: 'business_company',
      aggregateId: String(access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.executive.copilot', periodDays: copilot?.period?.days || 30 },
    }));
    return res.json({ success: true, data: copilot });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.copilot);
  }
});

// ---------------------------------------------------------------------------
// Autonomous workflows 2.0
// ---------------------------------------------------------------------------

router.post('/workflows/:workflowId/schedule', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:workflows:schedule',
      feature: 'aiAutonomousWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
      entityId: req.params.workflowId,
      resourceId: req.params.workflowId,
    });
    if (!context) return;
    const { access } = context;
    const scheduled = await workflowScheduler.setWorkflowSchedule({
      companyId: access.company._id,
      workflowId: req.params.workflowId,
      schedule: body.schedule || {},
      conditions: body.conditions === undefined ? null : body.conditions,
    });
    await logAudit(req, access, {
      action: 'ai_workflow.schedule',
      entityType: 'ai_workflow',
      entityId: String(scheduled?.workflow?._id || req.params.workflowId),
      changedFields: ['schedule', 'nextRunAt', 'triggerEvent'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.workflow.scheduled',
      aggregateType: 'ai_workflow',
      aggregateId: String(scheduled?.workflow?._id || req.params.workflowId),
      companyId: access.company._id,
      actorId: access.user._id,
      data: {
        action: 'ai.workflow.schedule',
        triggerEvent: scheduled?.workflow?.triggerEvent || 'time.scheduled',
        nextRunAt: scheduled?.nextRunAt ? new Date(scheduled.nextRunAt).toISOString() : null,
      },
    }));
    return res.json({ success: true, data: scheduled });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

router.post('/workflows/conditions/evaluate', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:workflows:manage',
      feature: 'aiAutonomousWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
    });
    if (!context) return;
    const { access } = context;
    const evaluation = workflowConditionEngine.evaluateConditions(body.conditions || {}, body.context || {});
    let triggered = null;
    const triggerEvent = String(body.triggerEvent || '');
    if (evaluation.matched && ['condition.met', 'anomaly.detected'].includes(triggerEvent)) {
      triggered = await workflowScheduler.evaluateConditionTriggeredWorkflows({
        eventType: triggerEvent,
        companyId: access.company._id,
        context: body.context || {},
        aggregateId: body.aggregateId || '',
      });
    }
    await logAudit(req, access, {
      action: 'ai_workflow.condition_evaluate',
      entityType: 'ai_workflow',
      entityId: String(body.aggregateId || access.company._id),
      changedFields: ['conditionMet', 'triggerEvent', 'status'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.workflow.condition_evaluated',
      aggregateType: 'ai_workflow',
      aggregateId: String(body.aggregateId || access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: {
        action: 'ai.workflow.condition_evaluate',
        matched: evaluation.matched === true,
        evaluated: evaluation.evaluated || 0,
        triggeredWorkflows: triggered?.triggered || 0,
      },
    }));
    for (const item of asArray(triggered?.results).filter((entry) => entry.status === 'triggered' && entry.run?._id)) {
      await queueEvent(buildOutboxEvent({
        eventType: 'ai.workflow.triggered',
        aggregateType: 'ai_workflow_run',
        aggregateId: String(item.run._id),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.workflow.condition_evaluate', triggerEvent, actionsCreated: item.actions?.length || 0 },
      }));
    }
    return res.json({ success: true, data: { evaluation, triggered } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

router.post('/workflows/anomalies/detect', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:workflows:manage',
      feature: 'aiAutonomousWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
    });
    if (!context) return;
    const { access } = context;
    const anomaly = workflowConditionEngine.evaluateAnomaly({
      types: Array.isArray(body.types) ? body.types : (body.type ? [body.type] : []),
      context: body.context || {},
    });
    let triggered = null;
    if (anomaly.detected && body.triggerWorkflows !== false) {
      triggered = await workflowScheduler.evaluateConditionTriggeredWorkflows({
        eventType: 'anomaly.detected',
        companyId: access.company._id,
        context: body.context || {},
        aggregateId: body.aggregateId || '',
      });
    }
    await logAudit(req, access, {
      action: 'ai_workflow.condition_evaluate',
      entityType: 'ai_workflow',
      entityId: String(body.aggregateId || access.company._id),
      changedFields: ['conditionMet', 'triggerEvent', 'status'],
    });
    if (anomaly.detected) {
      await queueEvent(buildOutboxEvent({
        eventType: 'ai.workflow.condition_evaluated',
        aggregateType: 'ai_workflow',
        aggregateId: String(body.aggregateId || access.company._id),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.workflow.anomaly_detect', severity: anomaly.severity, detected: anomaly.detected === true },
      }));
      for (const item of asArray(triggered?.results).filter((entry) => entry.status === 'triggered' && entry.run?._id)) {
        await queueEvent(buildOutboxEvent({
          eventType: 'ai.workflow.triggered',
          aggregateType: 'ai_workflow_run',
          aggregateId: String(item.run._id),
          companyId: access.company._id,
          actorId: access.user._id,
          data: { action: 'ai.workflow.anomaly_detect', triggerEvent: 'anomaly.detected', actionsCreated: item.actions?.length || 0 },
        }));
      }
    }
    return res.json({ success: true, data: { anomaly, triggered } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

router.get('/workflows/scheduler/status', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:workflows:read',
      feature: 'aiAutonomousWorkflows',
      resourceType: 'ai_workflow',
      entityType: 'ai_workflow',
    });
    if (!context) return;
    const due = await workflowScheduler.findDueWorkflows({ companyId: context.access.company._id });
    return res.json({
      success: true,
      data: {
        dueCount: due.length,
        due: due.map((workflow) => ({
          workflowId: String(workflow._id),
          name: workflow.name,
          triggerEvent: workflow.triggerEvent,
          nextRunAt: workflow.settings?.nextRunAt || null,
        })),
        notice: 'Le planificateur propose des actions ; toute action reste soumise à validation humaine et aucun envoi externe n’est automatique.',
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.workflows);
  }
});

// ---------------------------------------------------------------------------
// Quality, feedback & learning
// ---------------------------------------------------------------------------

router.post('/feedback', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:quality:write',
      feature: 'aiQualityLearning',
      resourceType: 'ai_quality',
      entityType: 'ai_feedback',
    });
    if (!context) return;
    const { access } = context;
    const result = await aiLearningService.recordFeedbackAndLearn({
      companyId: access.company._id,
      userId: access.user._id,
      entityType: body.entityType,
      entityId: body.entityId || '',
      actionType: body.actionType || '',
      verdict: body.verdict,
      rating: body.rating,
      reason: body.reason || '',
      correction: body.correction || '',
      signals: body.signals || {},
      metadata: body.metadata || {},
    });
    await logAudit(req, access, {
      action: 'ai_feedback.record',
      entityType: 'ai_feedback',
      entityId: String(result?.feedback?._id || access.company._id),
      changedFields: ['verdict', 'rating', 'confidence'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.feedback.recorded',
      aggregateType: 'ai_feedback',
      aggregateId: String(result?.feedback?._id || access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.feedback.record', verdict: result?.feedback?.verdict, kind: result?.learning?.kind, learned: result?.learning?.learned === true },
    }));
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.quality);
  }
});

router.get('/quality', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:quality:read',
      feature: 'aiQualityLearning',
      resourceType: 'ai_quality',
      entityType: 'ai_quality_score',
    });
    if (!context) return;
    const { access } = context;
    const [evaluation, scores, insights, feedback] = await Promise.all([
      aiEvaluationService.evaluateAIQuality({
        companyId: access.company._id,
        periodDays: req.query.periodDays,
        persist: false,
      }),
      aiEvaluationService.getQualityScores({ companyId: access.company._id, limit: req.query.limit }),
      aiLearningService.getLearningInsights({ companyId: access.company._id }),
      aiEvaluationService.listFeedback({ companyId: access.company._id, verdict: req.query.verdict || '', limit: 20 }),
    ]);
    await logAudit(req, access, {
      action: 'ai_quality.read',
      entityType: 'ai_quality_score',
      entityId: String(access.company._id),
      changedFields: ['overallScore', 'grade', 'periodDays'],
    });
    return res.json({
      success: true,
      data: {
        evaluation,
        scores,
        learning: insights,
        feedback,
        notice: 'La qualité IA mesure la précision des résumés, la qualité des actions, les erreurs, refus et corrections humaines.',
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.quality);
  }
});

router.post('/quality/evaluate', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:quality:read',
      feature: 'aiQualityLearning',
      resourceType: 'ai_quality',
      entityType: 'ai_quality_score',
    });
    if (!context) return;
    const { access } = context;
    const evaluation = await aiEvaluationService.evaluateAIQuality({
      companyId: access.company._id,
      userId: access.user._id,
      periodDays: body.periodDays,
      persist: true,
    });
    await logAudit(req, access, {
      action: 'ai_quality.evaluate',
      entityType: 'ai_quality_score',
      entityId: String(evaluation?.scoreId || access.company._id),
      changedFields: ['overallScore', 'grade', 'periodDays'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.quality.evaluated',
      aggregateType: 'ai_quality_score',
      aggregateId: String(evaluation?.scoreId || access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.quality.evaluate', overallScore: evaluation?.overallScore, grade: evaluation?.grade, sampleSize: evaluation?.sampleSize },
    }));
    return res.json({ success: true, data: evaluation });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.quality);
  }
});

router.post('/learning/process', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:quality:write',
      feature: 'aiQualityLearning',
      resourceType: 'ai_quality',
      entityType: 'ai_feedback',
    });
    if (!context) return;
    const { access } = context;
    const result = await aiLearningService.processUnlearnedFeedback({
      companyId: access.company._id,
      userId: access.user._id,
      limit: body.limit,
    });
    await logAudit(req, access, {
      action: 'ai_learning.apply',
      entityType: 'ai_feedback',
      entityId: String(access.company._id),
      changedFields: ['verdict', 'confidence'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.learning.applied',
      aggregateType: 'ai_feedback',
      aggregateId: String(access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.learning.process', processed: result?.processed || 0, learned: result?.learned || 0 },
    }));
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.quality);
  }
});

router.get('/learning', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:quality:read',
      feature: 'aiQualityLearning',
      resourceType: 'ai_quality',
      entityType: 'ai_feedback',
    });
    if (!context) return;
    const insights = await aiLearningService.getLearningInsights({ companyId: context.access.company._id, limit: req.query.limit });
    await logAudit(req, context.access, {
      action: 'ai_learning.read',
      entityType: 'ai_feedback',
      entityId: String(context.access.company._id),
      changedFields: ['verdict', 'confidence'],
    });
    return res.json({ success: true, data: insights });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.quality);
  }
});

// ---------------------------------------------------------------------------
// AI security gateway
// ---------------------------------------------------------------------------

router.post('/security/scan', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:security:scan',
      feature: 'aiSecurityGateway',
      resourceType: 'ai_security',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const direction = String(body.direction || 'input').toLowerCase();
    const scan = direction === 'output'
      ? aiSecurityService.scanOutput(body.text || body.output || '', {
        sensitiveValues: Array.isArray(body.sensitiveValues) ? body.sensitiveValues : [],
        allowPii: body.allowPii === true,
      })
      : aiSecurityService.scanInput(body.text || body.input || '', { source: body.source || 'api' });
    await logAudit(req, access, {
      action: 'ai_security.scan',
      entityType: 'business_company',
      entityId: String(access.company._id),
      changedFields: ['direction', 'riskLevel', 'blocked', 'redacted'],
    });
    if (scan.blocked || scan.riskLevel === 'high' || scan.riskLevel === 'critical') {
      await queueEvent(buildOutboxEvent({
        eventType: 'ai.security.input_blocked',
        aggregateType: 'business_company',
        aggregateId: String(access.company._id),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.security.scan', direction, riskLevel: scan.riskLevel, blocked: scan.blocked === true, findings: (scan.findings || []).map((item) => item.id) },
      }));
    } else if (scan.redacted && scan.redacted !== (body.text || body.output || '')) {
      await queueEvent(buildOutboxEvent({
        eventType: 'ai.security.output_redacted',
        aggregateType: 'business_company',
        aggregateId: String(access.company._id),
        companyId: access.company._id,
        actorId: access.user._id,
        data: { action: 'ai.security.scan', direction, riskLevel: scan.riskLevel, redacted: true },
      }));
    }
    return res.json({ success: true, data: scan });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.security);
  }
});

router.post('/security/enforce', async (req, res) => {
  try {
    const body = req.body || {};
    const context = await prepareContext(req, res, {
      companyId: body.companyId || req.query.companyId,
      permission: 'ai:security:scan',
      feature: 'aiSecurityGateway',
      resourceType: 'ai_security',
      entityType: 'business_company',
    });
    if (!context) return;
    const { access } = context;
    const result = aiSecurityService.enforcePolicy({
      input: body.input || '',
      output: body.output || '',
      privacyPolicy: context.policy || null,
      sensitiveValues: Array.isArray(body.sensitiveValues) ? body.sensitiveValues : [],
      allowPii: body.allowPii === true,
      maxLength: body.maxLength,
      context: { source: body.source || 'api' },
    });
    await logAudit(req, access, {
      action: 'ai_security.policy',
      entityType: 'business_company',
      entityId: String(access.company._id),
      changedFields: ['riskLevel', 'blocked', 'redacted'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: result.allowed === false ? 'ai.security.input_blocked' : 'ai.security.policy_enforced',
      aggregateType: 'business_company',
      aggregateId: String(access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.security.enforce', allowed: result.allowed !== false, blocked: result.blocked === true, riskLevel: result.riskLevel },
    }));
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.security);
  }
});

// ---------------------------------------------------------------------------
// Business analytics, ROI & insights
// ---------------------------------------------------------------------------

router.get('/business/analytics', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:business:analytics:read',
      feature: 'aiBusinessAnalytics',
      resourceType: 'ai_analytics',
      entityType: 'ai_usage_analytics',
    });
    if (!context) return;
    const { access } = context;
    const analytics = await aiBusinessAnalyticsService.buildBusinessAnalytics({
      companyId: access.company._id,
      periodDays: req.query.periodDays,
      period: req.query.period,
      hourlyRateUsd: req.query.hourlyRateUsd,
    });
    await logAudit(req, access, {
      action: 'ai_business_analytics.read',
      entityType: 'ai_usage_analytics',
      entityId: String(access.company._id),
      changedFields: ['timeSavedMinutes', 'requests', 'costUsd'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.analytics.business_viewed',
      aggregateType: 'business_company',
      aggregateId: String(access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: {
        action: 'ai.business.analytics',
        periodDays: analytics?.period?.days || 30,
        timeSavedMinutes: analytics?.timeSavedMinutes || 0,
        costUsd: analytics?.costs?.totalUsd || 0,
      },
    }));
    return res.json({ success: true, data: analytics });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.analytics);
  }
});

router.get('/business/insights', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:business:analytics:read',
      feature: 'aiBusinessAnalytics',
      resourceType: 'ai_analytics',
      entityType: 'business_insight',
    });
    if (!context) return;
    const { access } = context;
    const insights = await aiBusinessAnalyticsService.listInsights({
      companyId: access.company._id,
      status: req.query.status || '',
      category: req.query.category || '',
      limit: req.query.limit,
    });
    await logAudit(req, access, {
      action: 'ai_insight.read',
      entityType: 'business_insight',
      entityId: String(access.company._id),
      changedFields: ['category', 'severity'],
    });
    return res.json({ success: true, data: { insights, count: insights.length } });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.analytics);
  }
});

router.get('/business/analytics/overview', async (req, res) => {
  try {
    const context = await prepareContext(req, res, {
      companyId: req.query.companyId,
      permission: 'ai:business:analytics:read',
      feature: 'aiBusinessAnalytics',
      resourceType: 'ai_analytics',
      entityType: 'ai_usage_analytics',
    });
    if (!context) return;
    const { access } = context;
    const [analytics, copilot] = await Promise.all([
      aiBusinessAnalyticsService.buildBusinessAnalytics({
        companyId: access.company._id,
        periodDays: req.query.periodDays,
        period: req.query.period,
        persist: false,
      }),
      executiveCopilotService.buildExecutiveCopilot({
        companyId: access.company._id,
        userId: access.user._id,
        isOwner: Boolean(access.isOwner),
        isManager: true,
        periodDays: req.query.periodDays,
        includeBrief: true,
        includeAnalytics: false,
      }),
    ]);
    await logAudit(req, access, {
      action: 'ai_business_analytics.read',
      entityType: 'ai_usage_analytics',
      entityId: String(access.company._id),
      changedFields: ['timeSavedMinutes', 'requests', 'costUsd'],
    });
    await queueEvent(buildOutboxEvent({
      eventType: 'ai.analytics.business_viewed',
      aggregateType: 'business_company',
      aggregateId: String(access.company._id),
      companyId: access.company._id,
      actorId: access.user._id,
      data: { action: 'ai.business.analytics.overview', periodDays: analytics?.period?.days || 30 },
    }));
    return res.json({
      success: true,
      data: {
        analytics,
        brief: copilot?.dailyCeoBrief || null,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    return sendError(res, error, FAILURE_MESSAGES.analytics);
  }
});

module.exports = router;
