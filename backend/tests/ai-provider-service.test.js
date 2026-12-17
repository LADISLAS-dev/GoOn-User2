const test = require('node:test');
const assert = require('node:assert/strict');

const {
  NVIDIA_API_BASE_URL,
  NVIDIA_MODEL,
  DEFAULT_API_BASE_URL,
  DEFAULT_MODEL,
  resolveAiProviders,
  requestChatCompletion,
} = require('../services/aiProviderService');

const MESSAGES = [{ role: 'user', content: 'Bonjour' }];

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload;
    },
  };
}

test('NVAPI_KEY takes priority over AI_API_KEY and uses the NVIDIA endpoint by default', () => {
  const providers = resolveAiProviders({
    NVAPI_KEY: 'nvapi-test-key',
    AI_API_KEY: 'sk-test-key',
    AI_MODEL: 'gpt-4o-mini',
    AI_API_BASE_URL: 'https://api.openai.com/v1/chat/completions',
  });

  assert.deepEqual(providers.map((provider) => provider.name), ['nvidia', 'ai']);
  assert.equal(providers[0].apiKey, 'nvapi-test-key');
  assert.equal(providers[0].apiBaseUrl, NVIDIA_API_BASE_URL);
  assert.equal(providers[0].model, NVIDIA_MODEL);
  assert.deepEqual(providers[0].body, { chat_template_kwargs: { thinking: false } });
  assert.equal(providers[1].apiKey, 'sk-test-key');
  assert.equal(providers[1].apiBaseUrl, 'https://api.openai.com/v1/chat/completions');
  assert.equal(providers[1].model, 'gpt-4o-mini');
});

test('NVAPI_MODEL and NVAPI_API_BASE_URL override the NVIDIA defaults', () => {
  const [provider] = resolveAiProviders({
    NVAPI_KEY: 'nvapi-test-key',
    NVAPI_MODEL: 'nvidia/nemotron-3-ultra-550b-a55b',
    NVAPI_API_BASE_URL: 'https://nvidia.example.com/v1/chat/completions',
  });

  assert.equal(provider.model, 'nvidia/nemotron-3-ultra-550b-a55b');
  assert.equal(provider.apiBaseUrl, 'https://nvidia.example.com/v1/chat/completions');
});

test('AI_API_KEY alone uses the OpenAI-compatible defaults and OPENAI_API_KEY is accepted', () => {
  const providers = resolveAiProviders({ AI_API_KEY: '  sk-test-key  ' });
  assert.deepEqual(providers.map((provider) => provider.name), ['ai']);
  assert.equal(providers[0].apiKey, 'sk-test-key');
  assert.equal(providers[0].apiBaseUrl, DEFAULT_API_BASE_URL);
  assert.equal(providers[0].model, DEFAULT_MODEL);

  const legacy = resolveAiProviders({ OPENAI_API_KEY: 'sk-legacy' });
  assert.deepEqual(legacy.map((provider) => provider.apiKey), ['sk-legacy']);
});

test('the same key in NVAPI_KEY and AI_API_KEY is only used once', () => {
  const providers = resolveAiProviders({ NVAPI_KEY: 'same-key', AI_API_KEY: 'same-key' });
  assert.deepEqual(providers.map((provider) => provider.name), ['nvidia']);
});

test('no key gives no provider', () => {
  assert.deepEqual(resolveAiProviders({}), []);
  assert.deepEqual(resolveAiProviders({ NVAPI_KEY: '   ', AI_API_KEY: '' }), []);
});

test('requests try NVAPI_KEY first and fall back to AI_API_KEY when NVIDIA fails', async () => {
  const calls = [];
  const fetchImpl = async (url, request) => {
    calls.push({
      url,
      authorization: request.headers.Authorization,
      body: JSON.parse(request.body),
    });
    if (calls.length === 1) return jsonResponse(503, { error: { code: 'unavailable' } });
    return jsonResponse(200, { choices: [{ message: { content: 'ok' } }] });
  };

  const payload = await requestChatCompletion({
    messages: MESSAGES,
    temperature: 0.4,
    maxTokens: 450,
    responseFormat: 'json_object',
    providers: resolveAiProviders({
      NVAPI_KEY: 'nvapi-test-key',
      AI_API_KEY: 'sk-test-key',
      AI_MODEL: 'gpt-4o-mini',
      AI_API_BASE_URL: 'https://openai.example.com/v1/chat/completions',
    }),
    fetchImpl,
  });

  assert.equal(payload.choices[0].message.content, 'ok');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, NVIDIA_API_BASE_URL);
  assert.equal(calls[0].authorization, 'Bearer nvapi-test-key');
  assert.equal(calls[0].body.model, NVIDIA_MODEL);
  assert.deepEqual(calls[0].body.response_format, { type: 'json_object' });
  assert.deepEqual(calls[0].body.chat_template_kwargs, { thinking: false });
  assert.equal(calls[0].body.max_tokens, 450);
  assert.equal(calls[1].url, 'https://openai.example.com/v1/chat/completions');
  assert.equal(calls[1].authorization, 'Bearer sk-test-key');
  assert.equal(calls[1].body.model, 'gpt-4o-mini');
  assert.equal(calls[1].body.chat_template_kwargs, undefined);
  assert.equal(calls[1].body.max_tokens, 450);
});

test('requests fall back to AI_API_KEY when the NVIDIA request cannot be sent', async () => {
  const calls = [];
  const fetchImpl = async (url, request) => {
    calls.push({ url, authorization: request.headers.Authorization });
    if (calls.length === 1) throw new Error('connect ECONNREFUSED');
    return jsonResponse(200, { choices: [{ message: { content: 'fallback' } }] });
  };

  const payload = await requestChatCompletion({
    messages: MESSAGES,
    providers: resolveAiProviders({ NVAPI_KEY: 'nvapi-test-key', AI_API_KEY: 'sk-test-key' }),
    fetchImpl,
  });

  assert.equal(payload.choices[0].message.content, 'fallback');
  assert.deepEqual(calls.map((call) => call.authorization), ['Bearer nvapi-test-key', 'Bearer sk-test-key']);
});

test('a request without any configured key fails without calling the provider', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return jsonResponse(200, {});
  };

  await assert.rejects(
    requestChatCompletion({ messages: MESSAGES, providers: [], fetchImpl }),
    (error) => {
      assert.equal(error.message, 'ai_provider_failure');
      assert.deepEqual(error.failures, []);
      return true;
    }
  );
  assert.equal(called, false);
});

test('a request reports every provider failure when all providers fail', async () => {
  const fetchImpl = async (url) => (url === NVIDIA_API_BASE_URL
    ? jsonResponse(429, { error: { code: 'rate_limit' } })
    : jsonResponse(401, { error: { type: 'invalid_api_key' } }));

  await assert.rejects(
    requestChatCompletion({
      messages: MESSAGES,
      providers: resolveAiProviders({ NVAPI_KEY: 'nvapi-test-key', AI_API_KEY: 'sk-test-key' }),
      fetchImpl,
    }),
    (error) => {
      assert.deepEqual(error.failures, [
        { provider: 'nvidia', status: 429, code: 'rate_limit' },
        { provider: 'ai', status: 401, code: 'invalid_api_key' },
      ]);
      return true;
    }
  );
});
