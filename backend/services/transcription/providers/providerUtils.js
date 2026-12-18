function sttError(message, code = 'STT_PROVIDER_ERROR', status = 502, extra = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  Object.assign(error, extra);
  return error;
}

function normalizeLanguage(value, fallback = 'fr') {
  const language = String(value || fallback || 'fr').trim();
  if (!/^[a-z]{2,3}(-[a-z]{2})?$/i.test(language)) {
    throw sttError('Langue STT invalide.', 'STT_CONFIG_INVALID', 400);
  }
  return language.toLowerCase();
}

function toAudioBuffer(input = {}) {
  const raw = input.audioBuffer !== undefined ? input.audioBuffer : input.buffer;
  if (Buffer.isBuffer(raw)) return raw;
  if (typeof raw === 'string') return Buffer.from(raw, 'base64');
  if (raw instanceof Uint8Array) return Buffer.from(raw);
  if (typeof input.audioBase64 === 'string' && input.audioBase64.trim()) return Buffer.from(input.audioBase64, 'base64');
  throw sttError('Contenu audio manquant pour la transcription.', 'STT_AUDIO_MISSING', 400);
}

function normalizeSegmentList(segments = [], { durationSec = 0 } = {}) {
  const list = Array.isArray(segments) ? segments : [];
  const normalized = [];
  for (const segment of list) {
    if (!segment || typeof segment !== 'object') continue;
    const text = String(segment.text ?? '').trim().slice(0, 10000);
    if (!text) continue;
    const startTime = Number(segment.startTime);
    const endTime = segment.endTime === undefined || segment.endTime === null ? startTime : Number(segment.endTime);
    if (!Number.isFinite(startTime) || startTime < 0) continue;
    const safeEnd = Number.isFinite(endTime) && endTime >= startTime ? endTime : startTime;
    const confidence = segment.confidence === undefined || segment.confidence === null || !Number.isFinite(Number(segment.confidence))
      ? null
      : Math.min(1, Math.max(0, Number(segment.confidence)));
    normalized.push({
      speakerId: String(segment.speakerId ?? '').trim().slice(0, 80),
      startTime: Math.round(startTime * 1000) / 1000,
      endTime: Math.round(safeEnd * 1000) / 1000,
      text,
      confidence,
    });
  }
  if (!normalized.length && durationSec >= 0) {
    // Providers that only return plain text are still represented as one segment.
  }
  return normalized;
}

function finalizeResult({ provider, model, language, raw = {}, input = {} }) {
  const durationSec = Number.isFinite(Number(raw.durationSec))
    ? Number(raw.durationSec)
    : Number.isFinite(Number(input.durationSec))
      ? Number(input.durationSec)
      : 0;
  let segments = normalizeSegmentList(raw.segments, { durationSec });
  const text = String(raw.text ?? '').trim().slice(0, 200000);
  if (!segments.length && text) {
    segments = [{ speakerId: '', startTime: 0, endTime: Math.max(0, durationSec), text, confidence: null }];
  }
  return {
    provider,
    model,
    language: raw.language ? normalizeLanguage(raw.language) : language,
    durationSec: Math.max(0, durationSec),
    text: text || segments.map((segment) => segment.text).join(' ').slice(0, 200000),
    segments,
  };
}

async function executeProviderRequest({ provider, input, config, options, env, buildNetworkRequest, parseResponse }) {
  const request = provider.buildRequest(input, config, env);
  const executor = typeof options.executor === 'function'
    ? options.executor
    : (options.executors && typeof options.executors[provider.name] === 'function' ? options.executors[provider.name] : null);

  if (executor) {
    const raw = await executor(request, { provider: provider.name, env, input, config });
    return finalizeResult({ provider: provider.name, model: config.model, language: config.language, raw, input });
  }

  if (!provider.isConfigured(env)) {
    throw sttError(`Le fournisseur STT ${provider.name} n’est pas configuré.`, 'STT_PROVIDER_NOT_CONFIGURED', 503);
  }
  if (!(options.allowNetwork === true || env?.STT_NETWORK_ENABLED === 'true')) {
    throw sttError(
      `L’exécution réseau STT ${provider.name} est désactivée. Activez STT_NETWORK_ENABLED=true ou injectez un exécuteur.`,
      'STT_PROVIDER_DISABLED',
      503
    );
  }

  const fetchFn = typeof options.fetch === 'function' ? options.fetch : globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw sttError('Client HTTP indisponible pour le fournisseur STT.', 'STT_HTTP_UNAVAILABLE', 503);
  }
  let response;
  try {
    const prepared = await buildNetworkRequest(request, input, config, env);
    response = await fetchFn(prepared.url, {
      method: prepared.method || 'POST',
      headers: prepared.headers,
      body: prepared.body,
    });
  } catch (error) {
    if (error?.code) throw error;
    throw sttError(`Appel STT ${provider.name} échoué.`, 'STT_REQUEST_FAILED', 502);
  }
  if (!response || !response.ok) {
    throw sttError(
      `Le fournisseur STT ${provider.name} a renvoyé une erreur.`,
      'STT_PROVIDER_HTTP_ERROR',
      502,
      { providerStatus: Number(response?.status) || 0 }
    );
  }
  let payload;
  try {
    payload = await response.json();
  } catch (_) {
    throw sttError('Réponse STT invalide.', 'STT_INVALID_RESPONSE', 502);
  }
  const raw = parseResponse(payload);
  return finalizeResult({ provider: provider.name, model: config.model, language: config.language, raw, input });
}

module.exports = {
  executeProviderRequest,
  finalizeResult,
  normalizeLanguage,
  normalizeSegmentList,
  sttError,
  toAudioBuffer,
};
