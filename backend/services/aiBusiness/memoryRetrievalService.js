const {
  asArray, clamp, cosineSimilarity, isNodeAllowed, isValidObjectId, lexicalScore, localEmbedding,
  normalizeNow, policyMatchesNode, requireObjectId, resolveModels, round, safeFindLean, updateRecord,
} = require('./phase5Core');
const {
  listAccessPolicies, normalizeNodeType, normalizeTier, serializeNode: serializeMemoryNode,
} = require('./businessMemoryGraphService');

function serializeRetrievedNode(node, score, extra = {}) {
  const plain = node && typeof node === 'object' && node.nodeType ? serializeMemoryNode(node, { includeContent: true }) : node;
  const content = plain?.content || '';
  const snippet = String(content || plain?.summary || plain?.title || '').replace(/\s+/g, ' ').trim().slice(0, 320);
  return {
    node: plain,
    nodeId: plain?._id ? String(plain._id) : null,
    type: plain?.nodeType,
    tier: plain?.memoryTier,
    title: plain?.title || '',
    snippet: snippet || plain?.summary || '',
    score: round(score, 4),
    reasons: extra.reasons || ['lexical'],
    matchedTerms: extra.matchedTerms || [],
  };
}

async function retrieveMemories({
  companyId, userId = null, roleKey = '', isOwner = false, query = '', nodeTypes = [], memoryTiers = [],
  customerId = null, meetingId = null, limit = 10, useSemantic = true, updateAccess = true,
  models = {}, now = new Date(), embedder = null,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedQuery = String(query || '').trim().slice(0, 1000);
  const M = resolveModels(models);
  const policies = await listAccessPolicies({ companyId: normalizedCompanyId, models: M });
  const filter = { companyId: normalizedCompanyId, status: 'active' };
  if (customerId && isValidObjectId(customerId)) filter.customerId = String(customerId);
  if (meetingId && isValidObjectId(meetingId)) filter.meetingId = String(meetingId);
  if (asArray(nodeTypes).length) filter.nodeType = { $in: asArray(nodeTypes).map(normalizeNodeType) };
  if (asArray(memoryTiers).length) filter.memoryTier = { $in: asArray(memoryTiers).map(normalizeTier) };
  const rawRows = await safeFindLean(M.BusinessMemoryNode, filter, { sort: { importance: -1, updatedAt: -1 }, limit: 400 });
  const nodes = rawRows.filter((node) => {
    if (String(node.companyId) !== normalizedCompanyId) return false;
    if (node.status !== 'active') return false;
    if (node.expiresAt && new Date(node.expiresAt).getTime() < normalizeNow(now).getTime()) return false;
    if (customerId && String(node.customerId || '') !== String(customerId)) return false;
    if (meetingId && String(node.meetingId || '') !== String(meetingId)) return false;
    if (asArray(nodeTypes).length && !asArray(nodeTypes).includes(node.nodeType)) return false;
    if (asArray(memoryTiers).length && !asArray(memoryTiers).includes(node.memoryTier)) return false;
    return isNodeAllowed(node, policies, { roleKey, userId: userId || '', isOwner });
  });
  if (!nodes.length) {
    return { companyId: normalizedCompanyId, query: normalizedQuery, items: [], memories: [], count: 0, mode: 'none', fallbackUsed: false, policiesApplied: policies.length, generatedAt: normalizeNow(now).toISOString() };
  }

  let queryVector = null;
  let semanticAvailable = false;
  const embeddingsByNode = new Map();
  if (useSemantic && normalizedQuery) {
    if (M.MemoryEmbedding) {
      const embeddings = await safeFindLean(M.MemoryEmbedding, { companyId: normalizedCompanyId, status: 'active' }, { limit: 1000 });
      for (const row of embeddings) {
        if (String(row.companyId) === normalizedCompanyId && asArray(row.vector).length) embeddingsByNode.set(String(row.nodeId), row.vector);
      }
    }
    try {
      if (typeof embedder === 'function') {
        const embedded = await embedder({ text: normalizedQuery, inputType: 'query' });
        queryVector = Array.isArray(embedded) ? embedded : embedded?.vector || embedded?.embedding || null;
      } else if (embeddingsByNode.size) {
        const firstVector = embeddingsByNode.values().next().value;
        const dimensions = asArray(firstVector).length;
        if (dimensions >= 8 && dimensions <= 512) {
          queryVector = localEmbedding(normalizedQuery, dimensions);
        }
      }
      semanticAvailable = asArray(queryVector).length > 0 && embeddingsByNode.size > 0;
    } catch (_) {
      semanticAvailable = false;
    }
  }

  const scored = [];
  for (const node of nodes) {
    const plainNode = serializeMemoryNode(node, { includeContent: true });
    const searchable = `${plainNode.title || ''} ${plainNode.summary || ''} ${plainNode.content || ''} ${asArray(plainNode.tags).join(' ')}`;
    const lexical = normalizedQuery ? lexicalScore(normalizedQuery, searchable) : { score: 0, matched: [] };
    let semantic = 0;
    if (semanticAvailable && embeddingsByNode.has(String(plainNode._id))) {
      const storedVector = embeddingsByNode.get(String(plainNode._id));
      if (asArray(queryVector).length === asArray(storedVector).length) {
        semantic = Math.max(0, cosineSimilarity(queryVector, storedVector));
      }
    }
    if (normalizedQuery && lexical.score <= 0 && semantic <= 0.05) continue;
    const freshnessMs = normalizeNow(now).getTime() - new Date(plainNode.updatedAt || plainNode.createdAt || now).getTime();
    const freshnessBoost = Math.max(0, 1 - freshnessMs / (180 * 86400000)) * 0.05;
    const score = normalizedQuery
      ? clamp(lexical.score * 0.65 + semantic * 0.3 + Number(plainNode.importance || 0) * 0.05 + freshnessBoost, 0, 1, 0)
      : clamp(Number(plainNode.importance || 0) * 0.7 + freshnessBoost, 0, 1, 0);
    const reasons = [];
    if (lexical.score > 0) reasons.push('lexical');
    if (semantic > 0.05) reasons.push('semantic');
    reasons.push('importance');
    scored.push(serializeRetrievedNode(plainNode, score, { reasons, matchedTerms: lexical.matched }));
  }
  scored.sort((a, b) => b.score - a.score || String(b.node?.updatedAt || '').localeCompare(String(a.node?.updatedAt || '')));
  const items = scored.slice(0, Math.min(Math.max(Number(limit) || 10, 1), 50));

  if (updateAccess && items.length) {
    const rawNodesById = new Map(nodes.map((node) => [String(node._id), node]));
    for (const item of items) {
      const rawNode = rawNodesById.get(item.nodeId);
      if (!rawNode) continue;
      try {
        await updateRecord(M.BusinessMemoryNode, rawNode, { set: { lastAccessedAt: normalizeNow(now) }, inc: { accessCount: 1 } });
      } catch (_) {
        // Access tracking is best-effort and must not fail retrieval.
      }
    }
  }

  return {
    companyId: normalizedCompanyId,
    query: normalizedQuery,
    items,
    memories: items,
    count: items.length,
    mode: semanticAvailable ? 'hybrid' : 'lexical',
    fallbackUsed: !semanticAvailable && Boolean(normalizedQuery),
    policiesApplied: policies.length,
    generatedAt: normalizeNow(now).toISOString(),
  };
}

async function getMemoryContext({
  companyId, userId = null, roleKey = '', isOwner = false, query = '', customerId = null, limit = 6,
  models = {}, now = new Date(),
} = {}) {
  const result = await retrieveMemories({ companyId, userId, roleKey, isOwner, query, customerId, limit, models, now, updateAccess: false });
  return {
    items: result.items,
    memories: result.items,
    contextText: result.items.map((item, index) => `[${index + 1}] ${item.title} (${item.type}) : ${item.snippet}`).join('\n'),
    count: result.count,
    mode: result.mode,
  };
}

module.exports = {
  getMemoryContext,
  isNodeAllowed,
  policyMatchesNode,
  retrieveMemories,
  serializeRetrievedNode,
};
