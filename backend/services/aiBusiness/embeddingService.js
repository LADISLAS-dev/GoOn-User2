const aiProviderService = require('../aiProviderService');
const {
  asArray,
  cosineSimilarity,
  hashText,
  localEmbedding,
  normalizeText,
  round,
  truncate,
} = require('./phase5Core');

const PROVIDER = 'local';
const MODEL = 'hash-embedding-v1';
const DIMENSIONS = 64;

function normalizeVector(value) {
  if (!Array.isArray(value)) return null;
  const vector = value.map((item) => Number(item)).filter((item) => Number.isFinite(item));
  return vector.length ? vector : null;
}

function normalizeProviderResponse(response) {
  if (!response) return null;
  if (Array.isArray(response)) {
    if (Array.isArray(response[0])) return normalizeVector(response[0]);
    if (response[0] && Array.isArray(response[0].embedding)) return normalizeVector(response[0].embedding);
    if (response[0] && Array.isArray(response[0].vector)) return normalizeVector(response[0].vector);
    return normalizeVector(response);
  }
  if (Array.isArray(response.embeddings)) {
    const first = response.embeddings[0];
    if (Array.isArray(first)) return normalizeVector(first);
    if (first && Array.isArray(first.embedding)) return normalizeVector(first.embedding);
  }
  if (Array.isArray(response.data)) {
    const first = response.data[0];
    if (first && Array.isArray(first.embedding)) return normalizeVector(first.embedding);
  }
  if (Array.isArray(response.embedding)) return normalizeVector(response.embedding);
  if (Array.isArray(response.vector)) return normalizeVector(response.vector);
  return null;
}

async function embedText({
  text = '',
  provider = 'auto',
  env = process.env,
  fetchImpl = null,
  timeoutMs = 15000,
  allowRemote = true,
  dimensions = DIMENSIONS,
} = {}) {
  const normalized = normalizeText(text).slice(0, 20000);
  const requested = String(provider || 'auto').toLowerCase();
  const canRemote = allowRemote && requested !== 'local' && Boolean(String(env?.NVAPI_KEY || '').trim());
  if (canRemote) {
    try {
      const response = await aiProviderService.requestEmbeddings({
        input: truncate(text, 8000),
        inputType: 'passage',
        timeoutMs,
        env,
        ...(fetchImpl ? { fetchImpl } : {}),
      });
      const remoteVector = normalizeProviderResponse(response);
      if (remoteVector && remoteVector.length) {
        return {
          vector: remoteVector,
          provider: 'nvidia',
          model: String(env.NVAPI_EMBEDDING_MODEL || 'nvidia-embedding').slice(0, 80),
          dimensions: remoteVector.length,
          fallbackUsed: false,
          textHash: hashText(normalized),
        };
      }
    } catch (_) {
      // Fall through to the deterministic local embedding.
    }
  }
  const vector = localEmbedding(normalized, dimensions);
  return {
    vector,
    provider: PROVIDER,
    model: MODEL,
    dimensions: vector.length,
    fallbackUsed: requested !== 'local',
    textHash: hashText(normalized),
  };
}

async function embedTexts({
  texts = [],
  provider = 'auto',
  env = process.env,
  fetchImpl = null,
  allowRemote = true,
  dimensions = DIMENSIONS,
} = {}) {
  const list = asArray(texts);
  const results = [];
  for (const text of list) {
    results.push(await embedText({ text, provider, env, fetchImpl, allowRemote, dimensions }));
  }
  return results;
}

function similarity(a, b) {
  return round(cosineSimilarity(a, b), 6);
}

module.exports = {
  DIMENSIONS,
  MODEL,
  PROVIDER,
  cosineSimilarity,
  embedText,
  embedTexts,
  localEmbedding,
  normalizeProviderResponse,
  similarity,
};
