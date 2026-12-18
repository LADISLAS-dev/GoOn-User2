const embeddingService = require('./embeddingService');
const {
  asArray, clone, contentHash, createRecord, invalidInput, isValidObjectId, lexicalScore, normalizeNow,
  requireObjectId, resolveModels, safeFindLean, safeFindOneLean, toPlain, tokenize, truncate, updateRecord,
} = require('./phase5Core');

const SOURCE_TYPES = ['meeting', 'document', 'customer', 'task', 'email', 'appointment', 'action', 'memory', 'manual'];
const DEFAULT_CHUNK_SIZE = 700;
const DEFAULT_CHUNK_OVERLAP = 80;
const MAX_CHUNKS = 60;

function serializeDocument(doc) {
  const plain = toPlain(doc);
  if (!plain) return null;
  return {
    ...plain,
    _id: plain._id ? String(plain._id) : null,
    companyId: plain.companyId ? String(plain.companyId) : null,
    ownerId: plain.ownerId ? String(plain.ownerId) : null,
  };
}

function chunkText(content, { chunkSize = DEFAULT_CHUNK_SIZE, overlap = DEFAULT_CHUNK_OVERLAP } = {}) {
  const text = String(content || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];
  const size = Math.max(120, Math.min(4000, Number(chunkSize) || DEFAULT_CHUNK_SIZE));
  const overlapSize = Math.max(0, Math.min(size - 20, Number(overlap) || DEFAULT_CHUNK_OVERLAP));
  const paragraphs = text.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  const pieces = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= size) {
      pieces.push(paragraph);
      continue;
    }
    const sentences = paragraph.split(/(?<=[.!?])\s+/).filter(Boolean);
    let buffer = '';
    for (const sentence of sentences) {
      if ((buffer + ' ' + sentence).trim().length <= size) {
        buffer = `${buffer}${buffer ? ' ' : ''}${sentence}`;
      } else {
        if (buffer) pieces.push(buffer.trim());
        if (sentence.length <= size) {
          buffer = sentence;
        } else {
          for (let start = 0; start < sentence.length; start += size - overlapSize) {
            pieces.push(sentence.slice(start, start + size).trim());
          }
          buffer = '';
        }
      }
    }
    if (buffer.trim()) pieces.push(buffer.trim());
  }
  const merged = [];
  let current = '';
  for (const piece of pieces) {
    if (!current) {
      current = piece;
      continue;
    }
    if (current.length + piece.length + 2 <= size) current = `${current}\n\n${piece}`;
    else {
      merged.push(current);
      current = overlapSize && current.length > overlapSize
        ? `${current.slice(-overlapSize)} ${piece}`
        : piece;
    }
  }
  if (current.trim()) merged.push(current.trim());
  return merged.slice(0, MAX_CHUNKS).map((chunk) => chunk.trim()).filter(Boolean);
}

function normalizeSourceType(value) {
  const type = String(value || 'manual').trim().toLowerCase();
  if (!SOURCE_TYPES.includes(type)) {
    throw invalidInput(`Source de connaissance invalide. Valeurs acceptées : ${SOURCE_TYPES.join(', ')}.`, 'INVALID_KNOWLEDGE_SOURCE');
  }
  return type;
}

async function indexDocument({
  companyId,
  userId = null,
  sourceType = 'manual',
  sourceId = '',
  title = '',
  content = '',
  summary = '',
  language = 'fr',
  tags = [],
  sensitivity = 'internal',
  privacyProfileKey = 'standard',
  metadata = {},
  models = {},
  now = new Date(),
  embedder = null,
  chunkSize = DEFAULT_CHUNK_SIZE,
  chunkOverlap = DEFAULT_CHUNK_OVERLAP,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedSourceType = normalizeSourceType(sourceType);
  const normalizedContent = String(content || '').trim();
  if (!normalizedContent) throw invalidInput('Le contenu du document est obligatoire.', 'KNOWLEDGE_CONTENT_REQUIRED');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const hash = contentHash(normalizedContent);
  const resolvedSourceId = truncate(sourceId || `${normalizedSourceType}:${hash.slice(0, 16)}`, 120);
  const normalizedTitle = truncate(title, 220)
    || truncate(`${normalizedSourceType} ${resolvedSourceId}`, 220)
    || 'Document';
  const existing = await safeFindOneLean(M.KnowledgeDocument, {
    companyId: normalizedCompanyId,
    sourceType: normalizedSourceType,
    sourceId: resolvedSourceId,
    contentHash: hash,
    status: 'indexed',
  });
  if (existing && String(existing.companyId) === normalizedCompanyId && existing.status === 'indexed') {
    return {
      document: serializeDocument(existing),
      chunksCount: Number(existing.chunkCount) || 0,
      reused: true,
      embedded: false,
      generatedAt: at.toISOString(),
    };
  }
  if (M.KnowledgeDocument) {
    const previous = await safeFindLean(M.KnowledgeDocument, {
      companyId: normalizedCompanyId,
      sourceType: normalizedSourceType,
      sourceId: resolvedSourceId,
      status: 'indexed',
    }, { limit: 10 });
    for (const old of previous) {
      if (String(old.companyId) === normalizedCompanyId && old.contentHash !== hash) {
        try { await updateRecord(M.KnowledgeDocument, old, { set: { status: 'archived' } }); } catch (_) { /* best effort */ }
      }
    }
  }
  const documentData = {
    companyId: normalizedCompanyId,
    ownerId: userId && isValidObjectId(userId) ? String(userId) : null,
    title: normalizedTitle,
    sourceType: normalizedSourceType,
    sourceId: resolvedSourceId,
    content: normalizedContent.slice(0, 200000),
    summary: truncate(summary, 2000),
    language: truncate(language || 'fr', 10),
    tags: asArray(tags).map((tag) => truncate(tag, 40)).filter(Boolean).slice(0, 30),
    sensitivity: ['public', 'internal', 'confidential', 'restricted'].includes(String(sensitivity)) ? String(sensitivity) : 'internal',
    privacyProfileKey: truncate(privacyProfileKey || 'standard', 30),
    status: 'pending',
    chunkCount: 0,
    contentHash: hash,
    indexedAt: null,
    metadata: metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? clone(metadata) : {},
  };
  let document = await createRecord(M.KnowledgeDocument, documentData);
  const docId = document?._id ? String(document._id) : null;
  document = { ...(documentData), ...(document || {}), _id: document?._id || null };

  const chunks = chunkText(normalizedContent, { chunkSize, overlap: chunkOverlap });
  if (!chunks.length) chunks.push(normalizedContent.slice(0, 2000));
  let embeddedCount = 0;
  let usedLocalFallback = false;
  for (let index = 0; index < chunks.length; index += 1) {
    const chunkContent = chunks[index];
    const chunkHash = contentHash(chunkContent);
    const keywords = tokenize(chunkContent).slice(0, 20);
    const chunkData = {
      companyId: normalizedCompanyId,
      documentId: docId,
      chunkIndex: index,
      content: chunkContent,
      contentHash: chunkHash,
      charCount: chunkContent.length,
      keywords,
      embeddingStatus: 'pending',
      metadata: { sourceType: normalizedSourceType, sourceId: resolvedSourceId, title: normalizedTitle },
    };
    let chunk = await createRecord(M.KnowledgeChunk, chunkData);
    chunk = { ...chunkData, ...(chunk || {}), _id: chunk?._id || null };
    let embedding;
    try {
      embedding = typeof embedder === 'function'
        ? await embedder({ text: chunkContent, inputType: 'passage', title: normalizedTitle })
        : await embeddingService.embedText({ text: `${normalizedTitle}\n${chunkContent}`, provider: 'local', allowRemote: false });
      if (Array.isArray(embedding)) embedding = { vector: embedding, provider: 'custom', model: 'custom', dimensions: embedding.length };
      if (!embedding || !Array.isArray(embedding.vector) || !embedding.vector.length) throw new Error('embedding_empty');
      if (embedding.provider === 'local') usedLocalFallback = true;
    } catch (_) {
      embedding = await embeddingService.embedText({ text: `${normalizedTitle}\n${chunkContent}`, provider: 'local', allowRemote: false });
      usedLocalFallback = true;
    }
    const embeddingData = {
      companyId: normalizedCompanyId,
      documentId: docId,
      chunkId: chunk._id,
      provider: truncate(embedding.provider || 'local', 40),
      model: truncate(embedding.model || embeddingService.MODEL, 80),
      dimensions: Number(embedding.dimensions) || asArray(embedding.vector).length,
      vector: asArray(embedding.vector),
      contentHash: chunkHash,
      status: 'active',
      metadata: { title: normalizedTitle, sourceType: normalizedSourceType },
    };
    await createRecord(M.KnowledgeEmbedding, embeddingData);
    if (M.KnowledgeChunk && chunk._id) {
      try { await updateRecord(M.KnowledgeChunk, chunk, { set: { embeddingStatus: 'indexed' } }); } catch (_) { /* best effort */ }
    }
    embeddedCount += 1;
  }

  if (M.KnowledgeDocument && docId) {
    try {
      const updatedDoc = await updateRecord(M.KnowledgeDocument, document, {
        set: { status: 'indexed', chunkCount: chunks.length, indexedAt: at },
      });
      document = { ...document, ...(updatedDoc || {}), status: 'indexed', chunkCount: chunks.length, indexedAt: at };
    } catch (_) {
      document = { ...document, status: 'indexed', chunkCount: chunks.length, indexedAt: at };
    }
  } else {
    document = { ...document, status: 'indexed', chunkCount: chunks.length, indexedAt: at };
  }

  return {
    document: serializeDocument(document),
    chunksCount: chunks.length,
    embedded: embeddedCount > 0,
    usedLocalFallback,
    reused: false,
    generatedAt: at.toISOString(),
  };
}

async function listKnowledgeDocuments({ companyId, sourceType = '', limit = 50, models = {} } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const filter = { companyId: normalizedCompanyId, status: 'indexed' };
  if (sourceType && SOURCE_TYPES.includes(String(sourceType))) filter.sourceType = String(sourceType);
  const rows = await safeFindLean(M.KnowledgeDocument, filter, { sort: { indexedAt: -1, updatedAt: -1 }, limit: Math.min(Math.max(Number(limit) || 50, 1), 200) });
  return rows
    .filter((doc) => String(doc.companyId) === normalizedCompanyId && doc.status === 'indexed')
    .map((doc) => {
      const serialized = serializeDocument(doc);
      delete serialized.content;
      return serialized;
    });
}

module.exports = {
  DEFAULT_CHUNK_OVERLAP,
  DEFAULT_CHUNK_SIZE,
  SOURCE_TYPES,
  chunkText,
  indexDocument,
  lexicalScore,
  listKnowledgeDocuments,
  serializeDocument,
};
