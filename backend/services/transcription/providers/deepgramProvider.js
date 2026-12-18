const { executeProviderRequest, normalizeLanguage, toAudioBuffer } = require('./providerUtils');

const name = 'deepgram';
const defaultModel = 'nova-2';

function isConfigured(env = process.env) {
  return Boolean(String(env?.DEEPGRAM_API_KEY || '').trim());
}

function buildRequest(input = {}, config = {}, env = process.env) {
  const audioBuffer = toAudioBuffer(input);
  const apiKey = String(env?.DEEPGRAM_API_KEY || '').trim();
  const params = new URLSearchParams({
    model: config.model || defaultModel,
    language: config.language || 'fr',
    punctuate: 'true',
    diarize: 'true',
    smart_format: 'true',
  });
  return {
    provider: name,
    model: config.model || defaultModel,
    language: config.language || 'fr',
    url: `https://api.deepgram.com/v1/listen?${params.toString()}`,
    method: 'POST',
    headers: {
      ...(apiKey ? { Authorization: `Token ${apiKey}` } : {}),
      'Content-Type': String(input.mimeType || 'audio/mp4'),
    },
    body: audioBuffer,
    audioBuffer,
    mimeType: String(input.mimeType || 'audio/mp4'),
  };
}

function parseResponse(payload = {}) {
  const channel = payload?.results?.channels?.[0];
  const alternative = channel?.alternatives?.[0] || {};
  const transcript = String(alternative.transcript || '').trim();
  const words = Array.isArray(alternative.words) ? alternative.words : [];
  const segments = [];
  let current = null;
  let durationSec = Number(payload?.metadata?.duration) || 0;
  for (const word of words) {
    const text = String(word.punctuated_word || word.word || '').trim();
    if (!text) continue;
    const speakerId = word.speaker !== undefined && word.speaker !== null ? `speaker_${word.speaker}` : '';
    const start = Number(word.start) || 0;
    const end = Number(word.end) || start;
    durationSec = Math.max(durationSec, end);
    if (!current || current.speakerId !== speakerId) {
      if (current && current.text.trim()) segments.push({ ...current, text: current.text.trim() });
      current = {
        speakerId,
        startTime: start,
        endTime: end,
        text: `${text} `,
        confidence: Number.isFinite(Number(word.confidence)) ? Number(word.confidence) : null,
      };
    } else {
      current.endTime = end;
      current.text += `${text} `;
      if (Number.isFinite(Number(word.confidence))) {
        current.confidence = current.confidence === null
          ? Number(word.confidence)
          : (current.confidence + Number(word.confidence)) / 2;
      }
    }
  }
  if (current && current.text.trim()) segments.push({ ...current, text: current.text.trim() });
  return {
    durationSec,
    text: transcript,
    segments,
    language: payload?.results?.channels?.[0]?.detected_language || undefined,
  };
}

async function transcribe(input = {}, options = {}) {
  const env = options.env || process.env;
  const config = {
    model: options.model || input.model || env.STT_MODEL || defaultModel,
    language: normalizeLanguage(options.language || input.language || env.STT_LANGUAGE || 'fr'),
  };
  return executeProviderRequest({
    provider: deepgramProvider,
    input,
    config,
    options,
    env,
    buildNetworkRequest: (request) => ({
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: request.body,
    }),
    parseResponse,
  });
}

function getStatus(options = {}) {
  const env = options.env || process.env;
  return { provider: name, status: 'idle', configured: isConfigured(env), model: env.STT_MODEL || defaultModel };
}

function cancel({ jobId = null } = {}) {
  return { provider: name, cancelled: true, jobId: jobId ? String(jobId).slice(0, 120) : null };
}

const deepgramProvider = {
  name,
  defaultModel,
  isConfigured,
  buildRequest,
  parseResponse,
  transcribe,
  getStatus,
  cancel,
};

module.exports = deepgramProvider;
module.exports.deepgramProvider = deepgramProvider;
module.exports.parseDeepgramResponse = parseResponse;
