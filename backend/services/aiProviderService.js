const NVIDIA_API_BASE_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const NVIDIA_MODEL = 'qwen/qwen4-35b-a3b';
const NVIDIA_EMBEDDING_BASE_URL = 'https://integrate.api.nvidia.com/v1/embeddings';
const NVIDIA_EMBEDDING_MODEL = 'nvidia/nemotron-3.5-embed-8b';
const DEFAULT_API_BASE_URL = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_MODEL = 'gpt-4o-mini';

// Provider order: NVIDIA (NVAPI_KEY) first, then the OpenAI-compatible AI_API_KEY.
// Each provider is tried in order when a request fails or times out.
function resolveAiProviders(env = process.env) {
  const providers = [];
  const nvidiaKey = String(env.NVAPI_KEY || '').trim();
  const aiKey = String(env.AI_API_KEY || env.OPENAI_API_KEY || '').trim();

  if (nvidiaKey) {
    providers.push({
      name: 'nvidia',
      apiKey: nvidiaKey,
      apiBaseUrl: String(env.NVAPI_API_BASE_URL || '').trim() || NVIDIA_API_BASE_URL,
      model: String(env.NVAPI_MODEL || '').trim() || NVIDIA_MODEL,
      // NVIDIA reasoning models are slow and can return empty content with small token budgets.
      body: { chat_template_kwargs: { thinking: false } },
    });
  }

  if (aiKey && aiKey !== nvidiaKey) {
    providers.push({
      name: 'ai',
      apiKey: aiKey,
      apiBaseUrl: String(env.AI_API_BASE_URL || '').trim() || DEFAULT_API_BASE_URL,
      model: String(env.AI_MODEL || '').trim() || DEFAULT_MODEL,
    });
  }

  return providers;
}

async function requestChatCompletion({
  messages,
  temperature = 0.3,
  maxTokens,
  responseFormat,
  timeoutMs = 30000,
  providers = resolveAiProviders(),
  fetchImpl = (...args) => fetch(...args),
}) {
  const failures = [];

  for (const provider of providers) {
    const startedAt = Date.now();
    let response;
    try {
      const payload = {
        model: provider.model,
        temperature,
        messages,
        ...(provider.body || {}),
      };
      if (Number.isInteger(maxTokens) && maxTokens > 0) payload.max_tokens = maxTokens;
      if (responseFormat) payload.response_format = { type: responseFormat };
      response = await fetchImpl(provider.apiBaseUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${provider.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const code = error?.name === 'TimeoutError' ? 'timeout' : 'network';
      console.warn(`[AI] provider=${provider.name} failed (${code} after ${Date.now() - startedAt}ms), trying next provider`);
      failures.push({
        provider: provider.name,
        status: 0,
        code,
      });
      continue;
    }

    if (!response.ok) {
      let providerError = {};
      try {
        providerError = await response.json();
      } catch {}
      const code = providerError?.error?.code || providerError?.error?.type || 'unknown';
      console.warn(`[AI] provider=${provider.name} failed (HTTP ${response.status}, code=${String(code).slice(0, 80)} after ${Date.now() - startedAt}ms), trying next provider`);
      failures.push({
        provider: provider.name,
        status: response.status,
        code: String(code).slice(0, 80),
      });
      continue;
    }

    try {
      const payload = await response.json();
      console.info(`[AI] provider=${provider.name} model=${provider.model} ok in ${Date.now() - startedAt}ms`);
      return payload;
    } catch {
      console.warn(`[AI] provider=${provider.name} failed (invalid response after ${Date.now() - startedAt}ms), trying next provider`);
      failures.push({ provider: provider.name, status: 502, code: 'invalid_response' });
    }
  }

  const error = new Error('ai_provider_failure');
  error.failures = failures;
  throw error;
}

async function requestEmbeddings({
  input,
  inputType = 'query',
  timeoutMs = 15000,
  env = process.env,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  const apiKey = String(env.NVAPI_KEY || '').trim();
  if (!apiKey) {
    const error = new Error('ai_embeddings_unavailable');
    error.failures = [{ provider: 'nvidia', status: 0, code: 'missing_key' }];
    throw error;
  }
  const texts = (Array.isArray(input) ? input : [input]).map((text) => String(text ?? ''));
  const startedAt = Date.now();
  let response;
  try {
    response = await fetchImpl(String(env.NVAPI_EMBEDDING_BASE_URL || '').trim() || NVIDIA_EMBEDDING_BASE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: String(env.NVAPI_EMBEDDING_MODEL || '').trim() || NVIDIA_EMBEDDING_MODEL,
        input: texts,
        input_type: inputType,
        encoding_format: 'float',
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const code = error?.name === 'TimeoutError' ? 'timeout' : 'network';
    console.warn(`[AI] embeddings failed (${code} after ${Date.now() - startedAt}ms)`);
    const failure = new Error('ai_embeddings_failed');
    failure.failures = [{ provider: 'nvidia', status: 0, code }];
    throw failure;
  }

  if (!response.ok) {
    let providerError = {};
    try {
      providerError = await response.json();
    } catch {}
    const code = providerError?.error?.code || providerError?.error?.type || providerError?.detail || 'unknown';
    console.warn(`[AI] embeddings failed (HTTP ${response.status}, code=${String(code).slice(0, 80)} after ${Date.now() - startedAt}ms)`);
    const failure = new Error('ai_embeddings_failed');
    failure.failures = [{ provider: 'nvidia', status: response.status, code: String(code).slice(0, 80) }];
    throw failure;
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const rows = Array.isArray(payload?.data) ? [...payload.data] : [];
  rows.sort((left, right) => (left?.index ?? 0) - (right?.index ?? 0));
  const vectors = rows.map((row) => (Array.isArray(row?.embedding) && row.embedding.length ? row.embedding : null));
  if (vectors.length !== texts.length || vectors.some((vector) => !vector)) {
    const failure = new Error('ai_embeddings_failed');
    failure.failures = [{ provider: 'nvidia', status: 502, code: 'invalid_embeddings' }];
    throw failure;
  }
  console.info(`[AI] embeddings ok model=${String(env.NVAPI_EMBEDDING_MODEL || '').trim() || NVIDIA_EMBEDDING_MODEL} count=${vectors.length} in ${Date.now() - startedAt}ms`);
  return vectors;
}

module.exports = {
  NVIDIA_API_BASE_URL,
  NVIDIA_MODEL,
  NVIDIA_EMBEDDING_BASE_URL,
  NVIDIA_EMBEDDING_MODEL,
  DEFAULT_API_BASE_URL,
  DEFAULT_MODEL,
  resolveAiProviders,
  requestChatCompletion,
  requestEmbeddings,
};
