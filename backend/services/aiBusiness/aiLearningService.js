const businessMemoryGraphService = require('./businessMemoryGraphService');
const {
  hashText, invalidInput, isValidObjectId, normalizeNow, requireObjectId,
  resolveModels, round, safeFindLean, safeFindOneLean, truncate, updateRecord,
} = require('./phase5Core');

const LEARNING_SOURCE = 'ai_feedback';

function extractLearningSignal(feedback = {}) {
  const verdict = String(feedback.verdict || 'neutral');
  const correction = String(feedback.correction || '').trim();
  const reason = String(feedback.reason || '').trim();
  const actionType = String(feedback.actionType || '').trim();
  const entityType = String(feedback.entityType || 'feedback');
  const hasCorrection = Boolean(correction);
  const positive = verdict === 'accepted' || verdict === 'helpful';
  const negative = verdict === 'rejected' || verdict === 'not_helpful';
  let kind = 'neutral';
  if (verdict === 'corrected' || hasCorrection) kind = 'correction';
  else if (positive) kind = 'positive';
  else if (negative) kind = 'negative';
  const preference = kind === 'correction'
    ? truncate(correction || reason || 'Préférence corrigée par un utilisateur.', 900)
    : truncate(reason || `${entityType} ${verdict}`, 500);
  const titlePrefix = kind === 'correction' ? 'Correction' : kind === 'negative' ? 'Préférence à éviter' : 'Préférence validée';
  const title = truncate(`${titlePrefix} — ${actionType || entityType}`, 180);
  const confidence = kind === 'correction' ? 0.85 : kind === 'positive' ? 0.75 : kind === 'negative' ? 0.7 : 0.5;
  const tags = ['learning', kind, entityType, actionType].filter(Boolean);
  const fingerprint = hashText(`${feedback.companyId || ''}:${entityType}:${actionType}:${kind}:${preference}`).slice(0, 32);
  return {
    kind,
    verdict,
    entityType,
    actionType,
    correction: truncate(correction, 4000),
    reason: truncate(reason, 500),
    preference,
    title,
    confidence,
    tags,
    fingerprint,
    shouldStoreMemory: kind === 'correction' || (negative && Boolean(reason)),
  };
}

async function applyFeedbackLearning({
  companyId, userId = null, feedback = null, feedbackId = '',
  models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  let record = feedback;
  if (!record && feedbackId) {
    const id = String(feedbackId).trim();
    if (!isValidObjectId(id)) throw invalidInput('Identifiant de feedback invalide.', 'INVALID_FEEDBACK_ID');
    record = await safeFindOneLean(M.AIFeedback, { _id: id, companyId: normalizedCompanyId });
    if (!record || String(record.companyId) !== normalizedCompanyId) {
      const error = new Error('Feedback IA introuvable.');
      error.status = 404;
      error.code = 'AI_FEEDBACK_NOT_FOUND';
      throw error;
    }
  }
  if (!record) throw invalidInput('Le feedback est obligatoire.', 'FEEDBACK_REQUIRED');
  const signal = extractLearningSignal(record);
  let memoryNode = null;
  let memoryCreated = false;
  if (signal.shouldStoreMemory) {
    try {
      const existing = await businessMemoryGraphService.findNodeBySource({
        companyId: normalizedCompanyId,
        nodeType: 'preference',
        sourceType: LEARNING_SOURCE,
        sourceId: truncate(`${signal.fingerprint}`, 120),
        models: M,
      });
      if (existing && String(existing.companyId) === normalizedCompanyId) {
        memoryNode = businessMemoryGraphService.serializeNode(existing, { includeContent: false });
      } else {
        memoryNode = await businessMemoryGraphService.createMemoryNode({
          companyId: normalizedCompanyId,
          userId: userId || record.userId || null,
          nodeType: 'preference',
          memoryTier: 'long_term',
          memoryLevel: 'company',
          title: signal.title,
          summary: truncate(signal.preference, 400),
          content: signal.preference,
          sourceType: LEARNING_SOURCE,
          sourceId: signal.fingerprint,
          importance: signal.kind === 'correction' ? 0.8 : 0.65,
          confidence: signal.confidence,
          tags: signal.tags,
          metadata: {
            verdict: signal.verdict,
            entityType: signal.entityType,
            entityId: truncate(record.entityId || '', 120),
            actionType: signal.actionType,
            feedbackId: record._id ? String(record._id) : null,
          },
          models: M,
          now: at,
        });
        memoryCreated = memoryNode?._id !== null && memoryNode?._id !== undefined;
      }
    } catch (_) {
      memoryNode = null;
      memoryCreated = false;
    }
  }
  let feedbackUpdated = false;
  if (M.AIFeedback && (record._id || feedbackId)) {
    try {
      const target = record._id
        ? record
        : { ...record, _id: String(feedbackId), companyId: normalizedCompanyId };
      const updated = await updateRecord(M.AIFeedback, target, {
        set: {
          learned: true,
          signals: {
            ...(record.signals && typeof record.signals === 'object' && !Array.isArray(record.signals) ? record.signals : {}),
            learningKind: signal.kind,
            learningFingerprint: signal.fingerprint,
            learnedAt: at.toISOString(),
            memoryNodeId: memoryNode?._id ? String(memoryNode._id) : null,
          },
        },
      });
      feedbackUpdated = Boolean(updated);
    } catch (_) {
      feedbackUpdated = false;
    }
  }
  const storedNode = Boolean(memoryNode) || signal.kind === 'neutral' || (signal.kind === 'positive' && !signal.shouldStoreMemory);
  return {
    companyId: normalizedCompanyId,
    learned: storedNode || feedbackUpdated,
    kind: signal.kind,
    signal,
    memoryNode,
    memoryCreated,
    feedbackUpdated,
    learnedAt: at.toISOString(),
  };
}

async function processUnlearnedFeedback({
  companyId, userId = null, limit = 50, models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const rows = await safeFindLean(M.AIFeedback, { companyId: normalizedCompanyId, learned: false }, { sort: { createdAt: 1 }, limit: Math.min(Math.max(Number(limit) || 50, 1), 200) });
  const pending = rows.filter((row) => String(row.companyId) === normalizedCompanyId && row.learned !== true);
  const results = [];
  for (const row of pending) {
    try {
      const result = await applyFeedbackLearning({
        companyId: normalizedCompanyId,
        userId: userId || row.userId || null,
        feedback: row,
        models: M,
        now: at,
      });
      results.push({ feedbackId: row._id ? String(row._id) : null, learned: result.learned, kind: result.kind, memoryNodeId: result.memoryNode?._id || null });
    } catch (error) {
      results.push({ feedbackId: row._id ? String(row._id) : null, learned: false, error: truncate(error?.message || 'LEARNING_FAILED', 200) });
    }
  }
  return {
    companyId: normalizedCompanyId,
    processed: results.length,
    learned: results.filter((item) => item.learned).length,
    results,
    generatedAt: at.toISOString(),
  };
}

async function getLearningInsights({ companyId, limit = 20, models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const feedback = await safeFindLean(M.AIFeedback, { companyId: normalizedCompanyId }, { sort: { createdAt: -1 }, limit: 500 });
  const filtered = feedback.filter((row) => String(row.companyId) === normalizedCompanyId);
  const verdicts = { accepted: 0, rejected: 0, corrected: 0, helpful: 0, not_helpful: 0, neutral: 0 };
  const corrections = [];
  let learnedCount = 0;
  for (const row of filtered) {
    const verdict = String(row.verdict || 'neutral');
    if (verdicts[verdict] !== undefined) verdicts[verdict] += 1;
    if (row.learned === true) learnedCount += 1;
    if ((verdict === 'corrected' || row.correction) && corrections.length < limit) {
      corrections.push({
        feedbackId: row._id ? String(row._id) : null,
        entityType: row.entityType || 'feedback',
        entityId: row.entityId || '',
        actionType: row.actionType || '',
        correction: truncate(row.correction || row.reason || '', 300),
        createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
      });
    }
  }
  const preferenceNodes = await safeFindLean(M.BusinessMemoryNode, { companyId: normalizedCompanyId, nodeType: 'preference', status: 'active', sourceType: LEARNING_SOURCE }, { limit: 100 });
  const preferences = preferenceNodes
    .filter((node) => String(node.companyId) === normalizedCompanyId)
    .slice(0, limit)
    .map((node) => ({
      nodeId: node._id ? String(node._id) : null,
      title: node.title || '',
      summary: node.summary || '',
      confidence: Number(node.confidence || 0),
      updatedAt: node.updatedAt ? new Date(node.updatedAt).toISOString() : null,
    }));
  const total = filtered.length;
  const positive = verdicts.accepted + verdicts.helpful;
  const negative = verdicts.rejected + verdicts.not_helpful;
  const satisfactionRate = total ? round((positive / total) * 100, 1) : 0;
  const suggestions = [];
  if (verdicts.corrected > 0) suggestions.push(`Consolider les ${verdicts.corrected} correction(s) humaine(s) dans les préférences de l’entreprise.`);
  if (negative > positive && total > 0) suggestions.push('Revoir les consignes des réponses refusées ou peu utiles.');
  if (total > 0 && learnedCount < total) suggestions.push(`${total - learnedCount} feedback(s) restent à apprendre.`);
  if (!suggestions.length) suggestions.push('Continuer à collecter les retours humains pour améliorer les réponses IA.');
  return {
    companyId: normalizedCompanyId,
    totalFeedback: total,
    learnedCount,
    verdicts,
    positive,
    negative,
    satisfactionRate,
    corrections,
    preferences,
    preferenceCount: preferences.length,
    suggestions: suggestions.slice(0, 4),
    generatedAt: new Date().toISOString(),
  };
}

async function recordFeedbackAndLearn({
  companyId, userId = null, entityType = 'feedback', entityId = '', actionType = '',
  verdict = 'neutral', rating = null, reason = '', correction = '', signals = {}, metadata = {},
  models = {}, now = new Date(),
} = {}) {
  const aiEvaluationService = require('./aiEvaluationService');
  const feedback = await aiEvaluationService.recordFeedback({
    companyId, userId, entityType, entityId, actionType, verdict, rating, reason, correction, signals, metadata, models, now,
  });
  const learning = await applyFeedbackLearning({
    companyId, userId, feedback, models, now,
  });
  return { feedback, learning };
}

module.exports = {
  LEARNING_SOURCE,
  applyFeedbackLearning,
  extractLearningSignal,
  getLearningInsights,
  processUnlearnedFeedback,
  recordFeedbackAndLearn,
};
