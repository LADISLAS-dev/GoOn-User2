const {
  asArray, clamp, normalizeNow, normalizeText, requireObjectId, resolveModels, round, safeFindLean, updateRecord,
} = require('./phase5Core');

function computeNodeQuality(node, now = new Date()) {
  const at = normalizeNow(now);
  let completeness = 0;
  if (node?.title) completeness += 0.25;
  if (node?.summary) completeness += 0.2;
  if (node?.content || node?.summary) completeness += 0.2;
  if (asArray(node?.tags).length) completeness += 0.1;
  if (node?.sourceId || node?.sourceType) completeness += 0.15;
  if (node?.customerId || node?.meetingId || node?.actionId) completeness += 0.1;
  const updatedAt = new Date(node?.updatedAt || node?.createdAt || at).getTime();
  const ageDays = Math.max(0, (at.getTime() - updatedAt) / 86400000);
  const freshness = clamp(1 - ageDays / 180, 0, 1, 0);
  const confidence = clamp(node?.confidence, 0, 1, 0.5);
  const importance = clamp(node?.importance, 0, 1, 0.5);
  const score = round((completeness * 45 + freshness * 20 + confidence * 20 + importance * 15), 2);
  return {
    score,
    completeness: round(completeness * 100, 1),
    freshness: round(freshness * 100, 1),
    confidence: round(confidence * 100, 1),
    importance: round(importance * 100, 1),
    ageDays: Math.round(ageDays),
  };
}

function gradeFor(score) {
  if (score >= 85) return 'excellent';
  if (score >= 70) return 'good';
  if (score >= 50) return 'medium';
  return 'poor';
}

async function evaluateMemoryQuality({ companyId, models = {}, now = new Date(), staleDays = 90, limit = 500 } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const rows = await safeFindLean(M.BusinessMemoryNode, { companyId: normalizedCompanyId, status: 'active' }, { limit });
  const nodes = rows.filter((node) => String(node.companyId) === normalizedCompanyId && node.status === 'active');
  const scored = nodes.map((node) => ({ node, quality: computeNodeQuality(node, at) }));
  const average = scored.length ? round(scored.reduce((sum, item) => sum + item.quality.score, 0) / scored.length, 2) : 0;
  const weakNodes = scored.filter((item) => item.quality.score < 55)
    .sort((a, b) => a.quality.score - b.quality.score)
    .slice(0, 10)
    .map((item) => ({ _id: String(item.node._id), title: item.node.title, nodeType: item.node.nodeType, score: item.quality.score }));
  const staleNodes = scored.filter((item) => item.quality.ageDays > staleDays)
    .slice(0, 20)
    .map((item) => ({ _id: String(item.node._id), title: item.node.title, ageDays: item.quality.ageDays }));
  const seen = new Map();
  const duplicates = [];
  for (const node of nodes) {
    const key = `${node.nodeType}:${normalizeText(node.title)}`;
    if (seen.has(key)) duplicates.push({ title: node.title, nodeType: node.nodeType, keep: String(seen.get(key)), duplicate: String(node._id) });
    else seen.set(key, node._id);
  }
  const byType = {};
  for (const item of scored) {
    const type = item.node.nodeType || 'unknown';
    if (!byType[type]) byType[type] = { count: 0, averageScore: 0 };
    byType[type].count += 1;
    byType[type].averageScore += item.quality.score;
  }
  for (const key of Object.keys(byType)) byType[key].averageScore = round(byType[key].averageScore / byType[key].count, 2);
  return {
    companyId: normalizedCompanyId,
    score: average,
    grade: gradeFor(average),
    totalNodes: nodes.length,
    averageQuality: average,
    weakNodes,
    staleNodes,
    duplicates,
    byType,
    staleDays,
    generatedAt: at.toISOString(),
  };
}

async function pruneExpiredMemoryNodes({ companyId, models = {}, now = new Date(), minScore = 20 } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const rows = await safeFindLean(M.BusinessMemoryNode, { companyId: normalizedCompanyId, status: 'active' }, { limit: 500 });
  const archivedIds = [];
  for (const node of rows) {
    if (String(node.companyId) !== normalizedCompanyId || node.status !== 'active') continue;
    const expired = node.expiresAt && new Date(node.expiresAt).getTime() < at.getTime();
    const quality = computeNodeQuality(node, at);
    if (expired || quality.score < minScore) {
      await updateRecord(M.BusinessMemoryNode, node, { set: { status: 'archived' } });
      archivedIds.push(String(node._id));
    }
  }
  return { companyId: normalizedCompanyId, examined: rows.length, archived: archivedIds.length, archivedIds, generatedAt: at.toISOString() };
}

module.exports = {
  computeNodeQuality,
  evaluateMemoryQuality,
  gradeFor,
  pruneExpiredMemoryNodes,
};
