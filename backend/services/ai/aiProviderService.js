const providers = require('./providers');

const MEETING_AI_TASKS = {
  generateSummary: 'summary',
  transcribeAudio: 'transcription',
  extractTasks: 'task_extraction',
  analyzeMeeting: 'analysis',
  generateCoachFeedback: 'coach',
  updateMemory: 'memory_update',
};
const SUPPORTED_TASKS = new Set(Object.values(MEETING_AI_TASKS));
const DEFAULT_TEMPERATURE = 0.3;
const DEFAULT_MAX_TOKENS = 1200;
const DEFAULT_LANGUAGE = 'fr';
const MIN_TEMPERATURE = 0;
const MAX_TEMPERATURE = 2;
const MIN_MAX_TOKENS = 64;
const MAX_MAX_TOKENS = 32000;

function aiError(message, code, status = 400, extra = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  Object.assign(error, extra);
  return error;
}

function getProvider(name) {
  const key = String(name || '').trim().toLowerCase();
  const provider = providers[key];
  if (!provider) throw aiError(`Fournisseur IA inconnu : ${key || '(vide)'}`, 'AI_PROVIDER_UNKNOWN', 400);
  return provider;
}

function normalizeTemperature(value, fallback = DEFAULT_TEMPERATURE) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = typeof value === 'string' ? Number(value.trim()) : value;
  if (typeof number !== 'number' || !Number.isFinite(number) || number < MIN_TEMPERATURE || number > MAX_TEMPERATURE) {
    throw aiError(`Température IA invalide (entre ${MIN_TEMPERATURE} et ${MAX_TEMPERATURE}).`, 'AI_CONFIG_INVALID', 400);
  }
  return Math.round(number * 100) / 100;
}

function normalizeMaxTokens(value, fallback = DEFAULT_MAX_TOKENS) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = typeof value === 'string' ? Number(value.trim()) : value;
  if (!Number.isInteger(number) || number < MIN_MAX_TOKENS || number > MAX_MAX_TOKENS) {
    throw aiError(`maxTokens IA invalide (entier entre ${MIN_MAX_TOKENS} et ${MAX_MAX_TOKENS}).`, 'AI_CONFIG_INVALID', 400);
  }
  return number;
}

function normalizeLanguage(value, fallback = DEFAULT_LANGUAGE) {
  const language = String(value || '').trim().toLowerCase();
  if (!language) return fallback;
  if (!/^[a-z]{2,3}$/.test(language)) throw aiError('Langue IA invalide.', 'AI_CONFIG_INVALID', 400);
  return language;
}

function resolveMeetingAiConfig(settings = {}, env = process.env) {
  const source = settings && typeof settings === 'object' ? settings : {};
  const providerName = String(source.provider || env.MEETING_AI_PROVIDER || 'openai').trim().toLowerCase();
  const provider = getProvider(providerName);
  const model = String(source.model || env.MEETING_AI_MODEL || provider.defaultModel).trim().slice(0, 80);

  const fallbackName = String(source.fallbackProvider || env.MEETING_AI_FALLBACK_PROVIDER || '').trim().toLowerCase();
  const fallbackProvider = fallbackName ? getProvider(fallbackName) : null;
  const fallbackModel = fallbackProvider
    ? String(source.fallbackModel || env.MEETING_AI_FALLBACK_MODEL || fallbackProvider.defaultModel).trim().slice(0, 80)
    : '';

  return {
    provider: provider.name,
    model,
    fallbackProvider: fallbackProvider ? fallbackProvider.name : '',
    fallbackModel,
    temperature: normalizeTemperature(source.temperature),
    maxTokens: normalizeMaxTokens(source.maxTokens),
    language: normalizeLanguage(source.language || env.MEETING_AI_LANGUAGE, DEFAULT_LANGUAGE),
  };
}

function buildProviderChain(config) {
  const chain = [{ provider: config.provider, model: config.model, role: 'primary' }];
  if (config.fallbackProvider && (config.fallbackProvider !== config.provider || config.fallbackModel !== config.model)) {
    const fallback = getProvider(config.fallbackProvider);
    chain.push({
      provider: fallback.name,
      model: config.fallbackModel || fallback.defaultModel,
      role: 'fallback',
    });
  }
  return chain;
}

function resolveTask(task) {
  const raw = String(task || '').trim();
  const resolved = SUPPORTED_TASKS.has(raw) ? raw : MEETING_AI_TASKS[raw] || '';
  if (!resolved) throw aiError(`Tâche IA inconnue : ${raw || '(vide)'}`, 'AI_TASK_UNKNOWN', 400);
  return resolved;
}

function createTaskRequest(task, input = {}, settings = {}, env = process.env) {
  const resolvedTask = resolveTask(task);
  const config = resolveMeetingAiConfig(settings, env);
  const provider = getProvider(config.provider);
  const request = provider.createRequest({ task: resolvedTask, input, config });
  return { task: resolvedTask, config, chain: buildProviderChain(config), request };
}

async function executeTask(task, input = {}, settings = {}, options = {}) {
  const resolvedTask = resolveTask(task);
  const env = options.env || process.env;
  const config = resolveMeetingAiConfig(settings, env);
  const chain = buildProviderChain(config);
  const executors = options.executors && typeof options.executors === 'object' ? options.executors : {};
  const failures = [];

  for (const step of chain) {
    const provider = getProvider(step.provider);
    const stepConfig = { ...config, provider: step.provider, model: step.model };
    try {
      const request = provider.createRequest({ task: resolvedTask, input, config: stepConfig });
      const executor = typeof executors[step.provider] === 'function' ? executors[step.provider] : provider.execute;
      const result = await executor(request, { task: resolvedTask, input, config: stepConfig, env });
      return {
        ok: true,
        task: resolvedTask,
        provider: step.provider,
        model: step.model,
        role: step.role,
        result,
        attempts: failures.length + 1,
        failures,
        config: stepConfig,
      };
    } catch (error) {
      failures.push({
        provider: step.provider,
        model: step.model,
        code: String(error?.code || 'AI_PROVIDER_ERROR').slice(0, 80),
        status: Number(error?.status) || 0,
      });
    }
  }

  throw aiError('Aucun fournisseur IA disponible pour cette tâche.', 'AI_PROVIDER_UNAVAILABLE', 503, { failures });
}

function generateSummary(input, settings, options) {
  return executeTask('generateSummary', input, settings, options);
}

function transcribeAudio(input, settings, options) {
  return executeTask('transcribeAudio', input, settings, options);
}

function extractTasks(input, settings, options) {
  return executeTask('extractTasks', input, settings, options);
}

function analyzeMeeting(input, settings, options) {
  return executeTask('analyzeMeeting', input, settings, options);
}

function generateCoachFeedback(input, settings, options) {
  return executeTask('generateCoachFeedback', input, settings, options);
}

function updateMemory(input, settings, options) {
  return executeTask('updateMemory', input, settings, options);
}

module.exports = {
  DEFAULT_LANGUAGE,
  DEFAULT_MAX_TOKENS,
  DEFAULT_TEMPERATURE,
  MEETING_AI_TASKS,
  SUPPORTED_TASKS,
  analyzeMeeting,
  buildProviderChain,
  createTaskRequest,
  executeTask,
  extractTasks,
  generateCoachFeedback,
  generateSummary,
  getProvider,
  normalizeLanguage,
  normalizeMaxTokens,
  normalizeTemperature,
  resolveMeetingAiConfig,
  transcribeAudio,
  updateMemory,
};
