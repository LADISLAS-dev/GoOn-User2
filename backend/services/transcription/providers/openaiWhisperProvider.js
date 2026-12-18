const { executeProviderRequest, normalizeLanguage, sttError, toAudioBuffer } = require('./providerUtils');

const name = 'openai';
const defaultModel = 'whisper-1';

function isConfigured(env = process.env) {
  return Boolean(String(env?.OPENAI_API_KEY || env?.AI_API_KEY || '').trim());
}

function buildRequest(input = {}, config = {}, env = process.env) {
  const audioBuffer = toAudioBuffer(input);
  const apiKey = String(env?.OPENAI_API_KEY || env?.AI_API_KEY || '').trim();
  return {
    provider: name,
    model: config.model || defaultModel,
    language: config.language || 'fr',
    url: 'https://api.openai.com/v1/audio/transcriptions',
    method: 'POST',
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    formFields: {
      model: config.model || defaultModel,
      language: config.language || 'fr',
      response_format: 'verbose_json',
      'timestamp_granularities[]': 'segment',
    },
    audioBuffer,
    mimeType: String(input.mimeType || 'audio/mp4'),
    fileName: String(input.fileName || 'audio.m4a'),
  };
}

function parseResponse(payload = {}) {
  const segments = Array.isArray(payload.segments)
    ? payload.segments.map((segment) => {
      const rawLogprob = segment.avg_logprob;
      const hasLogprob = rawLogprob !== undefined && rawLogprob !== null && rawLogprob !== ''
        && Number.isFinite(Number(rawLogprob));
      return {
        speakerId: '',
        startTime: Number(segment.start) || 0,
        endTime: Number(segment.end) || Number(segment.start) || 0,
        text: String(segment.text || '').trim(),
        confidence: hasLogprob
          ? Math.min(1, Math.max(0, Math.exp(Number(rawLogprob))))
          : null,
      };
    })
    : [];
  return {
    durationSec: Number(payload.duration) || 0,
    language: payload.language || undefined,
    text: String(payload.text || '').trim(),
    segments,
  };
}

async function transcribe(input = {}, options = {}) {
  const env = options.env || process.env;
  const config = {
    model: options.model || input.model || env.STT_MODEL || defaultModel,
    language: normalizeLanguage(options.language || input.language || env.STT_LANGUAGE || 'fr'),
  };
  return executeProviderRequest({
    provider: openaiWhisperProvider,
    input,
    config,
    options,
    env,
    buildNetworkRequest: (request) => {
      const form = new FormData();
      for (const [key, value] of Object.entries(request.formFields || {})) form.append(key, String(value));
      form.append('file', new Blob([request.audioBuffer], { type: request.mimeType }), request.fileName);
      return { url: request.url, method: request.method, headers: request.headers, body: form };
    },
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

const openaiWhisperProvider = {
  name,
  defaultModel,
  isConfigured,
  buildRequest,
  parseResponse,
  transcribe,
  getStatus,
  cancel,
};

module.exports = openaiWhisperProvider;
module.exports.openaiWhisperProvider = openaiWhisperProvider;
module.exports.parseOpenAIResponse = parseResponse;
