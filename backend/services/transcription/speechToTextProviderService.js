const providers = require('./providers');
const { normalizeLanguage, sttError } = require('./providers/providerUtils');

const STT_PROVIDER_NAMES = ['openai', 'google', 'deepgram'];
const DEFAULT_MODELS = Object.freeze({
  openai: 'whisper-1',
  google: 'latest_long',
  deepgram: 'nova-2',
});
const DEFAULT_LANGUAGE = 'fr';
const ALIASES = Object.freeze({
  whisper: 'openai',
  'openai-whisper': 'openai',
  'google-stt': 'google',
  'google-cloud': 'google',
  'deepgram-nova': 'deepgram',
});

function normalizeSTTProviderName(value, fallback = 'openai') {
  const raw = String(value || fallback || 'openai').trim().toLowerCase();
  const name = ALIASES[raw] || raw;
  if (!STT_PROVIDER_NAMES.includes(name)) {
    throw sttError(`Fournisseur STT inconnu : ${raw || '(vide)'}`, 'STT_PROVIDER_UNKNOWN', 400);
  }
  return name;
}

function resolveSTTConfig(settings = {}, env = process.env) {
  const source = settings && typeof settings === 'object' ? settings : {};
  const environment = env && typeof env === 'object' ? env : process.env;
  const provider = normalizeSTTProviderName(source.provider || environment.STT_PROVIDER || 'openai');
  const model = String(source.model || environment.STT_MODEL || DEFAULT_MODELS[provider]).trim().slice(0, 80);
  const language = normalizeLanguage(source.language || environment.STT_LANGUAGE || DEFAULT_LANGUAGE);

  const fallbackRaw = String(source.fallbackProvider || environment.STT_FALLBACK_PROVIDER || '').trim();
  const fallbackProvider = fallbackRaw ? normalizeSTTProviderName(fallbackRaw) : '';
  const fallbackModel = fallbackProvider
    ? String(source.fallbackModel || environment.STT_FALLBACK_MODEL || DEFAULT_MODELS[fallbackProvider]).trim().slice(0, 80)
    : '';

  return {
    provider,
    model: model || DEFAULT_MODELS[provider],
    language,
    fallbackProvider,
    fallbackModel,
  };
}

function buildProviderChain(config) {
  const chain = [{ provider: config.provider, model: config.model, role: 'primary' }];
  if (config.fallbackProvider && (config.fallbackProvider !== config.provider || config.fallbackModel !== config.model)) {
    chain.push({
      provider: config.fallbackProvider,
      model: config.fallbackModel || DEFAULT_MODELS[config.fallbackProvider],
      role: 'fallback',
    });
  }
  return chain;
}

function getSTTProvider(name) {
  const normalized = normalizeSTTProviderName(name);
  return providers[normalized];
}

// Single entry point for every STT call: primary provider then optional fallback.
// Routes and jobs never call a provider directly.
async function transcribe(input = {}, settings = {}, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw sttError('Les paramètres de transcription sont invalides.', 'INVALID_STT_INPUT', 400);
  }
  const env = options.env || process.env;
  const config = resolveSTTConfig(settings, env);
  const chain = buildProviderChain(config);
  const executors = options.executors && typeof options.executors === 'object' ? options.executors : {};
  const failures = [];
  const startedAtMs = Date.now();

  for (const step of chain) {
    const provider = getSTTProvider(step.provider);
    try {
      const executor = typeof executors[step.provider] === 'function'
        ? executors[step.provider]
        : (typeof options.executor === 'function'
          ? (request, meta) => options.executor(request, { ...meta, provider: step.provider })
          : null);
      const result = await provider.transcribe(input, {
        ...options,
        env,
        executor,
        model: step.model,
        language: config.language,
      });
      return {
        ok: true,
        provider: step.provider,
        model: step.model,
        role: step.role,
        language: result.language || config.language,
        durationSec: result.durationSec || 0,
        text: result.text || '',
        segments: Array.isArray(result.segments) ? result.segments : [],
        attempts: failures.length + 1,
        failures,
        processingTime: Date.now() - startedAtMs,
      };
    } catch (error) {
      failures.push({
        provider: step.provider,
        model: step.model,
        code: String(error?.code || 'STT_PROVIDER_ERROR').slice(0, 80),
        status: Number(error?.status) || 0,
        message: String(error?.message || error || '').slice(0, 200),
      });
    }
  }

  throw sttError(
    'Aucun fournisseur STT disponible pour cette transcription.',
    'STT_PROVIDER_UNAVAILABLE',
    503,
    { failures }
  );
}

function getStatus(providerName = null, options = {}) {
  const env = options.env || process.env;
  const name = normalizeSTTProviderName(providerName || env.STT_PROVIDER || 'openai');
  return providers[name].getStatus({ env });
}

function cancel({ provider = null, jobId = null } = {}) {
  const name = normalizeSTTProviderName(provider || 'openai');
  return providers[name].cancel({ jobId });
}

function listSTTProviders(env = process.env) {
  return STT_PROVIDER_NAMES.map((name) => ({
    name,
    defaultModel: DEFAULT_MODELS[name],
    configured: providers[name].isConfigured(env),
    capabilities: ['transcribe', 'timestamps', 'segments'],
  }));
}

module.exports = {
  DEFAULT_LANGUAGE,
  DEFAULT_MODELS,
  STT_PROVIDER_NAMES,
  buildProviderChain,
  cancel,
  getSTTProvider,
  getStatus,
  listSTTProviders,
  normalizeSTTProviderName,
  resolveSTTConfig,
  transcribe,
};
