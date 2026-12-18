const { MEMORY_LEVELS } = require('../models/PersonalMemory');
const personalAssistantService = require('./personalAssistantService');
const aiSecurityService = require('./aiBusiness/aiSecurityService');
const {
  asArray,
  clamp,
  findMany,
  findOneLean,
  guardPersonalAICost,
  invalid,
  normalizeText,
  requireUserId,
  resolveModels,
  serializeEntity,
  toPlain,
  tokenize,
  truncate,
  upsertOne,
} = require('./personalAssistant/personalCore');

function normalizeMemoryInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('Mémoire personnelle invalide.');
  const level = String(input.level || 'short_term').trim().toLowerCase();
  if (!MEMORY_LEVELS.includes(level)) {
    throw invalid(`Niveau de mémoire invalide. Valeurs acceptées : ${MEMORY_LEVELS.join(', ')}.`);
  }
  const title = truncate(input.title, 160);
  const content = truncate(input.content, 4000);
  if (!title) throw invalid('Le titre de la mémoire est obligatoire.');
  if (!content) throw invalid('Le contenu de la mémoire est obligatoire.');
  let expiresAt = null;
  if (input.expiresAt) {
    expiresAt = new Date(input.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) throw invalid('La date d’expiration de la mémoire est invalide.');
  }
  const tags = Array.isArray(input.tags)
    ? [...new Set(input.tags.map((tag) => truncate(tag, 40)).filter(Boolean))].slice(0, 12)
    : [];
  return {
    level,
    category: truncate(input.category || 'general', 60) || 'general',
    title,
    content,
    sourceType: truncate(input.sourceType || 'manual', 60) || 'manual',
    sourceId: truncate(input.sourceId, 120),
    importance: clamp(input.importance, 0, 1, 0.5),
    confidence: clamp(input.confidence, 0, 1, 0.75),
    tags,
    sensitive: input.sensitive === true,
    expiresAt,
    metadata: input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata) ? input.metadata : {},
  };
}

function serializeMemory(doc) {
  const entity = serializeEntity(doc);
  return {
    ...entity,
    level: MEMORY_LEVELS.includes(entity.level) ? entity.level : 'short_term',
    tags: asArray(entity.tags),
    content: String(entity.content || ''),
  };
}

async function createPersonalMemory({ userId, input = {}, companyId = null, models = {}, now = new Date() } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, companyId, models: M, now });
  personalAssistantService.assertAssistantActive(assistant);
  personalAssistantService.assertAssistantPermission(assistant, 'allowPersonalMemory');
  const normalized = normalizeMemoryInput(input);
  const data = {
    ...normalized,
    userId: uid,
    companyId: companyId || assistant.companyId || null,
  };
  const created = await M.PersonalMemory.create(data);
  return serializeMemory(created);
}

async function listPersonalMemories({ userId, level = '', query = '', limit = 50, includeExpired = false, models = {}, now = new Date() } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const rows = await findMany(M.PersonalMemory, { userId: uid }, { sort: { updatedAt: -1 }, limit: 500 });
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  let filtered = rows.filter((row) => String(row.userId) === uid);
  if (!includeExpired) {
    filtered = filtered.filter((row) => !row.expiresAt || new Date(row.expiresAt).getTime() > nowMs);
  }
  if (level) {
    const normalizedLevel = String(level).trim().toLowerCase();
    if (!MEMORY_LEVELS.includes(normalizedLevel)) throw invalid('Niveau de mémoire invalide.');
    filtered = filtered.filter((row) => row.level === normalizedLevel);
  }
  if (query) {
    const tokens = tokenize(query);
    filtered = filtered.filter((row) => {
      const haystack = normalizeText(`${row.title || ''} ${row.content || ''} ${asArray(row.tags).join(' ')} ${row.category || ''}`);
      return !tokens.length || tokens.some((token) => haystack.includes(token));
    });
  }
  filtered.sort((left, right) => new Date(right.updatedAt || right.createdAt || 0) - new Date(left.updatedAt || left.createdAt || 0));
  const max = Math.min(100, Math.max(1, Number(limit) || 50));
  return {
    memories: filtered.slice(0, max).map(serializeMemory),
    total: filtered.length,
  };
}

async function deletePersonalMemory({ userId, memoryId, models = {} } = {}) {
  const uid = requireUserId(userId);
  const id = String(memoryId || '').trim();
  if (!id) throw invalid('Identifiant de mémoire invalide.');
  const M = resolveModels(models);
  const Model = M.PersonalMemory;
  const existing = await findOneLean(Model, { _id: id, userId: uid });
  if (!existing || String(existing.userId) !== uid) {
    throw invalid('Mémoire personnelle introuvable.', 404, 'PERSONAL_MEMORY_NOT_FOUND');
  }
  let deleted = null;
  if (typeof Model.findOneAndDelete === 'function') {
    deleted = await Model.findOneAndDelete({ _id: id, userId: uid });
  } else if (typeof Model.deleteOne === 'function') {
    deleted = await Model.deleteOne({ _id: id, userId: uid });
  } else if (existing && typeof existing.deleteOne === 'function') {
    deleted = await existing.deleteOne();
  }
  if (!deleted) throw invalid('Mémoire personnelle introuvable.', 404, 'PERSONAL_MEMORY_NOT_FOUND');
  return { id, userId: uid, deleted: true };
}

async function clearPersonalMemories({ userId, models = {} } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  if (!M.PersonalMemory || typeof M.PersonalMemory.deleteMany !== 'function') return { deletedCount: 0 };
  const result = await M.PersonalMemory.deleteMany({ userId: uid });
  return { userId: uid, deletedCount: Number(result?.deletedCount ?? result?.n ?? 0) };
}

function scoreText(queryTokens, text) {
  if (!queryTokens.length) return 0;
  const haystack = normalizeText(text);
  return queryTokens.reduce((score, token) => score + (haystack.includes(token) ? 1 : 0), 0);
}

async function retrieveRelevantMemories({ userId, query = '', limit = 5, models = {}, now = new Date(), markAccessed = false } = {}) {
  const uid = requireUserId(userId);
  const M = resolveModels(models);
  const assistant = await personalAssistantService.getOrCreateAssistant({ userId: uid, models: M, now });
  const permissions = { ...personalAssistantService.DEFAULT_PERMISSIONS, ...(assistant.permissions || {}) };
  if (permissions.allowPersonalMemory !== true) return { memories: [], total: 0, disabled: true };
  const rows = await findMany(M.PersonalMemory, { userId: uid }, { limit: 300 });
  const tokens = tokenize(query);
  const scored = rows
    .filter((row) => String(row.userId) === uid)
    .filter((row) => !row.expiresAt || new Date(row.expiresAt).getTime() > new Date(now).getTime())
    .map((row) => {
      const tokenScore = tokens.length
        ? scoreText(tokens, `${row.title || ''} ${row.content || ''} ${asArray(row.tags).join(' ')}`)
        : 0;
      const score = tokens.length
        ? tokenScore + (Number(row.importance) || 0.5) * 0.2
        : (Number(row.importance) || 0.5);
      return { row, tokenScore, score };
    })
    .filter((entry) => !tokens.length || entry.tokenScore > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, Math.min(20, Math.max(1, Number(limit) || 5)));
  if (markAccessed && scored.length && typeof M.PersonalMemory.updateOne === 'function') {
    await Promise.all(scored.map(({ row }) => M.PersonalMemory.updateOne({ _id: row._id, userId: uid }, { $set: { lastAccessedAt: now } })));
  }
  return {
    memories: scored.map(({ row, score }) => ({
      ...serializeMemory(row),
      score: Math.round(score * 100) / 100,
    })),
    total: scored.length,
  };
}

async function searchPersonalKnowledge({ userId, query, companyId = null, privacyMode = 'private', limit = 20, models = {}, now = new Date() } = {}) {
  const uid = requireUserId(userId);
  const rawQuery = String(query || '').trim();
  if (!rawQuery) throw invalid('La recherche est obligatoire.');
  const scan = aiSecurityService.scanInput(rawQuery, { source: 'personal_search' });
  if (scan.blocked) {
    throw invalid('Recherche bloquée par la passerelle de sécurité IA.', 400, 'AI_SECURITY_INPUT_BLOCKED');
  }
  const safeQuery = scan.sanitized;
  const cost = guardPersonalAICost({ operation: 'personal_search', textLength: safeQuery.length });
  const tokens = tokenize(safeQuery);
  const M = resolveModels(models);
  const hits = [];
  const addHits = ({ rows, sourceType, titleField = 'title', contentField = 'content', dateField = 'updatedAt', filterFn = null }) => {
    for (const raw of asArray(rows)) {
      if (filterFn && !filterFn(raw)) continue;
      const row = toPlain(raw) || {};
      const title = truncate(row[titleField] || row.name || 'Élément', 180);
      const content = typeof row[contentField] === 'string'
        ? row[contentField]
        : JSON.stringify(row[contentField] ?? row.summary ?? row.data ?? '');
      const text = `${title} ${content}`;
      const score = scoreText(tokens, text);
      if (tokens.length && score <= 0) continue;
      const date = row[dateField] || row.generatedAt || row.createdAt || row.updatedAt || null;
      hits.push({
        sourceType,
        sourceId: String(row._id || row.id || ''),
        title,
        excerpt: truncate(content.replace(/\s+/g, ' '), 220),
        date: date ? new Date(date).toISOString() : null,
        score: score + (Number(row.importance) || 0),
      });
    }
  };

  const memories = await findMany(M.PersonalMemory, { userId: uid }, { limit: 300 });
  addHits({ rows: memories, sourceType: 'memory', contentField: 'content', filterFn: (row) => String(row.userId) === uid });

  const briefs = await findMany(M.DailyPersonalBrief, { userId: uid }, { limit: 200 });
  addHits({ rows: briefs, sourceType: 'report', titleField: 'title', contentField: 'summary', dateField: 'generatedAt', filterFn: (row) => String(row.userId) === uid });

  const briefsData = asArray(briefs).map((row) => ({
    ...toPlain(row),
    searchText: JSON.stringify(toPlain(row)?.data ?? ''),
  }));
  addHits({ rows: briefsData, sourceType: 'meeting_notes', titleField: 'title', contentField: 'searchText', dateField: 'generatedAt' });

  const preparations = await findMany(M.MeetingPreparationBrief, { userId: uid }, { limit: 150 });
  addHits({
    rows: asArray(preparations).map((row) => ({ ...toPlain(row), searchText: JSON.stringify(toPlain(row)?.keyPoints ?? toPlain(row)?.personSummary ?? '') })),
    sourceType: 'preparation',
    contentField: 'searchText',
    dateField: 'generatedAt',
  });

  const insights = await findMany(M.LiveMeetingInsight, { userId: uid }, { limit: 200 });
  addHits({ rows: insights, sourceType: 'meeting_insight', contentField: 'text', dateField: 'timestamp', filterFn: (row) => String(row.userId) === uid });

  if (companyId && privacyMode !== 'private') {
    const companyScoped = await Promise.all([
      findMany(M.BusinessTask, { companyId }, { limit: 100 }).catch(() => []),
      findMany(M.BusinessDocument, { companyId }, { limit: 100 }).catch(() => []),
      findMany(M.Customer, { companyId }, { limit: 100 }).catch(() => []),
    ]);
    addHits({ rows: companyScoped[0], sourceType: 'task', contentField: 'description', dateField: 'updatedAt' });
    addHits({ rows: companyScoped[1], sourceType: 'document', contentField: 'content', dateField: 'updatedAt' });
    addHits({ rows: companyScoped[2], sourceType: 'crm', contentField: 'notes', dateField: 'updatedAt' });
  }

  const seen = new Set();
  const sorted = hits
    .sort((left, right) => right.score - left.score || new Date(right.date || 0) - new Date(left.date || 0))
    .filter((hit) => {
      const key = `${hit.sourceType}:${hit.sourceId}:${hit.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, Math.min(50, Math.max(1, Number(limit) || 20)))
    .map((hit) => ({
      ...hit,
      score: Math.round(hit.score * 100) / 100,
      citation: `[${hit.sourceType}] ${hit.title}`,
    }));

  const answer = sorted.length
    ? `J’ai trouvé ${sorted.length} élément${sorted.length > 1 ? 's' : ''} lié${sorted.length > 1 ? 's' : ''} à votre recherche : ${sorted.slice(0, 3).map((hit) => hit.title).join(', ')}.`
    : 'Je n’ai trouvé aucune information personnelle correspondant à cette recherche.';

  return {
    userId: uid,
    query: safeQuery,
    answer,
    results: sorted,
    citations: sorted.map((hit) => hit.citation),
    sources: [...new Set(sorted.map((hit) => hit.sourceType))],
    searchedCompanyData: Boolean(companyId && privacyMode !== 'private'),
    cost,
    security: { inputRisk: scan.riskLevel, blocked: false, findings: asArray(scan.findings).map((finding) => finding.id) },
  };
}

module.exports = {
  MEMORY_LEVELS,
  clearPersonalMemories,
  createPersonalMemory,
  deletePersonalMemory,
  listPersonalMemories,
  normalizeMemoryInput,
  retrieveRelevantMemories,
  searchPersonalKnowledge,
  serializeMemory,
};
