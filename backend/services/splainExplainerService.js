const DEFAULT_API_BASE_URL = 'https://splain.it/api/v1';
const MAX_QUESTION_LENGTH = 12000;
const REQUEST_TIMEOUT_MS = 30000;
const DEPTHS = Object.freeze(['beginner', 'intermediate', 'expert']);
const ORIENTATIONS = Object.freeze(['landscape', 'portrait']);

function splainError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function readApiKey() {
  const apiKey = String(process.env.SPLAIN_API_KEY || '').trim();
  if (!apiKey) {
    throw splainError(500, 'missing_api_key', 'SPLAIN_API_KEY is not set.');
  }
  return apiKey;
}

function normalizeCreatePayload({ question, language, length, depth, orientation, audience } = {}) {
  const cleanQuestion = String(question || '').trim();
  if (!cleanQuestion) {
    throw splainError(400, 'invalid_question', 'A question is required.');
  }
  if (cleanQuestion.length > MAX_QUESTION_LENGTH) {
    throw splainError(400, 'invalid_question', `The question must have at most ${MAX_QUESTION_LENGTH} characters.`);
  }

  const payload = { question: cleanQuestion };

  if (language !== undefined && language !== null && language !== '') {
    const cleanLanguage = String(language).trim();
    if (!/^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(cleanLanguage)) {
      throw splainError(400, 'invalid_language', 'The language must be a code such as en or pt-BR.');
    }
    payload.language = cleanLanguage;
  }

  if (length !== undefined && length !== null) {
    const cleanLength = Number(length);
    if (!Number.isFinite(cleanLength) || cleanLength <= 0 || cleanLength > 10) {
      throw splainError(400, 'invalid_length', 'The length must be more than 0 and at most 10 minutes.');
    }
    payload.length = cleanLength;
  }

  if (depth !== undefined && depth !== null && depth !== '') {
    const cleanDepth = String(depth).trim();
    if (!DEPTHS.includes(cleanDepth)) {
      throw splainError(400, 'invalid_depth', `The depth must be one of: ${DEPTHS.join(', ')}.`);
    }
    payload.depth = cleanDepth;
  }

  if (orientation !== undefined && orientation !== null && orientation !== '') {
    const cleanOrientation = String(orientation).trim();
    if (!ORIENTATIONS.includes(cleanOrientation)) {
      throw splainError(400, 'invalid_orientation', `The orientation must be one of: ${ORIENTATIONS.join(', ')}.`);
    }
    payload.orientation = cleanOrientation;
  }

  if (audience !== undefined && audience !== null && audience !== '') {
    payload.audience = String(audience).trim();
  }

  return payload;
}

function errorFromResponse(status, payload) {
  const code = payload?.error?.code || payload?.code || 'splain_request_failed';
  const message = payload?.error?.message || payload?.message || `Splain answered ${status}.`;
  return splainError(status, code, message);
}

async function parseJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

async function requestSplain(pathname, { method = 'GET', body, apiKey, fetchImpl = fetch, headers = {} } = {}) {
  const key = apiKey || readApiKey();
  const baseUrl = String(process.env.SPLAIN_API_BASE_URL || DEFAULT_API_BASE_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${baseUrl}${pathname}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const payload = await parseJson(response);
    if (!response.ok) throw errorFromResponse(response.status, payload);
    return payload;
  } catch (error) {
    if (error.name === 'AbortError') {
      throw splainError(504, 'timeout', 'Splain did not answer in time.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Creates one narrated explainer. Send only a question; files are left out on purpose.
async function createExplainer(options = {}, { apiKey, idempotencyKey, fetchImpl } = {}) {
  const payload = normalizeCreatePayload(options);
  const key = idempotencyKey || `goon-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return requestSplain('/explainers', {
    method: 'POST',
    body: payload,
    apiKey,
    fetchImpl,
    headers: { 'Idempotency-Key': key },
  });
}

async function getExplainer(id, { apiKey, fetchImpl } = {}) {
  const cleanId = String(id || '').trim();
  if (!cleanId) throw splainError(400, 'invalid_id', 'An explainer id is required.');
  return requestSplain(`/explainers/${encodeURIComponent(cleanId)}`, { apiKey, fetchImpl });
}

module.exports = {
  createExplainer,
  getExplainer,
  readApiKey,
  normalizeCreatePayload,
  MAX_QUESTION_LENGTH,
};
