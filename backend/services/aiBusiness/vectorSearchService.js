const embeddingService = require('./embeddingService');
const {
  asArray, clamp, cosineSimilarity, invalidInput, lexicalScore, normalizeNow, requireObjectId, resolveModels,
  round, safeFindLean, truncate,
} = require('./phase5Core');

function keywordFallbackScore(query, title, content) {
  const lexical = lexicalScore(query, `${title || ''} ${content || ''}`);
  return lexical.score;
}

async function searchKnowledge({
  companyId,
  query = '',
  queryVector = null,
  topK = 8,
  mode = 'hybrid',
  minScore = 0.02,
  snippetLength = 360,
  models = {},
  embedder = null,
  documentIds = null,
  allowedSourceTypes = null,
  now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedQuery = String(query || '').trim().slice(0, 1000);
  if (!normalizedQuery) throw invalidInput('La requête de recherche est obligatoire.', 'RAG_QUERY_REQUIRED');
  const M = resolveModels(models);
  const requestedMode = ['hybrid', 'keyword', 'semantic'].includes(String(mode).toLowerCase()) ? String(mode).toLowerCase() : 'hybrid';
  const safeTopK = Math.min(Math.max(Number(topK) || 8, 1), 30);

  const rawDocs = await safeFindLean(M.KnowledgeDocument, { companyId: normalizedCompanyId, status: 'indexed' }, { limit: 500 });
  const docs = rawDocs.filter((doc) => {
    if (String(doc.companyId) !== normalizedCompanyId || doc.status !== 'indexed') return false;
    if (asArray(documentIds).length && !asArray(documentIds).map(String).includes(String(doc._id))) return false;
    if (asArray(allowedSourceTypes).length && !asArray(allowedSourceTypes).includes(doc.sourceType)) return false;
    return true;
  });
  if (!docs.length) {
    return { companyId: normalizedCompanyId, query: normalizedQuery, results: [], count: 0, mode: 'keyword_fallback', fallbackUsed: true, semanticUsed: false, generatedAt: normalizeNow(now).toISOString() };
  }
  const docById = new Map(docs.map((doc) => [String(doc._id), doc]));
  const docIds = docs.map((doc) => String(doc._id));
  const rawChunks = await safeFindLean(M.KnowledgeChunk, { companyId: normalizedCompanyId, documentId: { $in: docIds } }, { limit: 3000 });
  const chunks = rawChunks.filter((chunk) => String(chunk.companyId) === normalizedCompanyId && docById.has(String(chunk.documentId)));
  const rawEmbeddings = M.KnowledgeEmbedding
    ? await safeFindLean(M.KnowledgeEmbedding, { companyId: normalizedCompanyId, status: 'active', documentId: { $in: docIds } }, { limit: 3000 })
    : [];
  const embeddingsByChunk = new Map();
  for (const embedding of rawEmbeddings) {
    if (String(embedding.companyId) === normalizedCompanyId && asArray(embedding.vector).length) {
      embeddingsByChunk.set(String(embedding.chunkId), embedding.vector);
    }
  }

  let effectiveQueryVector = asArray(queryVector).length ? queryVector : null;
  let semanticRequested = requestedMode !== 'keyword';
  if (semanticRequested && !effectiveQueryVector) {
    try {
      if (typeof embedder === 'function') {
        const embedded = await embedder({ text: normalizedQuery, inputType: 'query' });
        effectiveQueryVector = Array.isArray(embedded) ? embedded : embedded?.vector || embedded?.embedding || null;
      } else if (embeddingsByChunk.size) {
        const firstVector = embeddingsByChunk.values().next().value;
        const dimensions = asArray(firstVector).length;
        if (dimensions >= 8 && dimensions <= 512) {
          effectiveQueryVector = embeddingService.localEmbedding(normalizedQuery, dimensions);
        }
      }
    } catch (_) {
      effectiveQueryVector = null;
    }
  }
  let semanticUsed = false;
  const scored = [];
  for (const chunk of chunks) {
    const doc = docById.get(String(chunk.documentId));
    if (!doc) continue;
    const lexical = lexicalScore(normalizedQuery, `${doc.title || ''} ${doc.summary || ''} ${asArray(doc.tags).join(' ')} ${chunk.content || ''}`);
    let semantic = 0;
    const vector = embeddingsByChunk.get(String(chunk._id));
    if (semanticRequested && effectiveQueryVector && vector && asArray(effectiveQueryVector).length === asArray(vector).length) {
      semantic = Math.max(0, cosineSimilarity(effectiveQueryVector, vector));
      if (semantic > 0.03) semanticUsed = true;
    }
    let score;
    if (requestedMode === 'keyword') score = lexical.score;
    else if (requestedMode === 'semantic') score = semantic > 0 ? semantic : lexical.score * 0.5;
    else score = vector ? clamp(lexical.score * 0.55 + semantic * 0.45, 0, 1, 0) : lexical.score;
    if (score <= 0 && lexical.score <= 0 && semantic <= 0) continue;
    scored.push({
      documentId: String(doc._id),
      chunkId: chunk._id ? String(chunk._id) : null,
      title: doc.title,
      sourceType: doc.sourceType,
      sourceId: doc.sourceId || '',
      sensitivity: doc.sensitivity || 'internal',
      tags: asArray(doc.tags),
      content: chunk.content,
      excerpt: truncate(String(chunk.content || '').replace(/\s+/g, ' '), snippetLength),
      score: round(score, 4),
      lexicalScore: round(lexical.score, 4),
      semanticScore: round(semantic, 4),
      keywordMatched: lexical.matched,
      hasEmbedding: Boolean(vector),
    });
  }
  scored.sort((a, b) => b.score - a.score || b.lexicalScore - a.lexicalScore);
  let results = scored.filter((item) => item.score >= minScore || item.lexicalScore > 0);
  if (!results.length) results = scored.slice(0, safeTopK);
  results = results.slice(0, safeTopK);
  const fallbackUsed = !semanticUsed || requestedMode === 'keyword';
  return {
    companyId: normalizedCompanyId,
    query: normalizedQuery,
    results,
    count: results.length,
    mode: semanticUsed && requestedMode !== 'keyword' ? 'hybrid' : 'keyword_fallback',
    fallbackUsed,
    semanticUsed,
    searchedDocuments: docs.length,
    generatedAt: normalizeNow(now).toISOString(),
  };
}

module.exports = {
  keywordFallbackScore,
  searchKnowledge,
  searchSimilarChunks: searchKnowledge,
};
