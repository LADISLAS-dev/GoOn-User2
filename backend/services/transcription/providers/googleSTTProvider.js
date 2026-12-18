const { executeProviderRequest, normalizeLanguage, toAudioBuffer } = require('./providerUtils');

const name = 'google';
const defaultModel = 'latest_long';
const ENCODING_BY_MIME = {
  'audio/wav': 'LINEAR16',
  'audio/x-wav': 'LINEAR16',
  'audio/wave': 'LINEAR16',
  'audio/mpeg': 'MP3',
  'audio/mp3': 'MP3',
  'audio/flac': 'FLAC',
  'audio/ogg': 'OGG_OPUS',
};

function isConfigured(env = process.env) {
  return Boolean(String(env?.GOOGLE_STT_API_KEY || env?.GOOGLE_API_KEY || '').trim());
}

function buildRequest(input = {}, config = {}, env = process.env) {
  const audioBuffer = toAudioBuffer(input);
  const apiKey = String(env?.GOOGLE_STT_API_KEY || env?.GOOGLE_API_KEY || '').trim();
  const mimeType = String(input.mimeType || 'audio/mp4').toLowerCase();
  const recognitionConfig = {
    languageCode: config.language || 'fr',
    enableAutomaticPunctuation: true,
    enableSpeakerDiarization: true,
    diarizationSpeakerCount: Number(input.speakerCount) > 0 ? Math.min(10, Number(input.speakerCount)) : 4,
    enableWordTimeOffsets: true,
    model: config.model || defaultModel,
  };
  const encoding = ENCODING_BY_MIME[mimeType];
  if (encoding) recognitionConfig.encoding = encoding;
  return {
    provider: name,
    model: config.model || defaultModel,
    language: config.language || 'fr',
    url: `https://speech.googleapis.com/v1/speech:recognize${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      config: recognitionConfig,
      audio: { content: audioBuffer.toString('base64') },
    },
    audioBuffer,
    mimeType,
  };
}

function parseSeconds(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = String(value || '').trim().replace(/s$/, '');
  const number = Number(text);
  return Number.isFinite(number) ? number : 0;
}

function parseResponse(payload = {}) {
  const result = Array.isArray(payload.results) ? payload.results[0] : null;
  const alternative = result && Array.isArray(result.alternatives) ? result.alternatives[0] : null;
  const transcript = String(alternative?.transcript || '').trim();
  const words = Array.isArray(alternative?.words) ? alternative.words : [];
  const segments = [];
  let current = null;
  let durationSec = 0;
  for (const word of words) {
    const start = parseSeconds(word.startTime);
    const end = parseSeconds(word.endTime);
    durationSec = Math.max(durationSec, end);
    const speakerId = word.speakerTag !== undefined && word.speakerTag !== null ? `speaker_${word.speakerTag}` : '';
    const text = String(word.word || '').trim();
    if (!text) continue;
    if (!current || current.speakerId !== speakerId) {
      if (current && current.text.trim()) segments.push({ ...current, text: current.text.trim() });
      current = {
        speakerId,
        startTime: start,
        endTime: end,
        text: `${text} `,
        confidence: word.confidence !== undefined ? Number(word.confidence) : null,
      };
    } else {
      current.endTime = end;
      current.text += `${text} `;
      if (current.confidence === null && word.confidence !== undefined) current.confidence = Number(word.confidence);
    }
  }
  if (current && current.text.trim()) segments.push({ ...current, text: current.text.trim() });
  return {
    durationSec,
    language: payload.language,
    text: transcript,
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
    provider: googleSTTProvider,
    input,
    config,
    options,
    env,
    buildNetworkRequest: (request) => ({
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: JSON.stringify(request.body),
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

const googleSTTProvider = {
  name,
  defaultModel,
  isConfigured,
  buildRequest,
  parseResponse,
  transcribe,
  getStatus,
  cancel,
};

module.exports = googleSTTProvider;
module.exports.googleSTTProvider = googleSTTProvider;
module.exports.parseGoogleResponse = parseResponse;
