const STORAGE_PREFIX = '@goon:api-cache:v1:';
const RETRY_INTERVAL_MS = 15000;
const MAX_ENTRIES = 60;
const MAX_CACHE_BYTES = 750000;
const listeners = new Set();

export function subscribeOfflineApiCache(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function createOfflineCacheAdapter({ adapter, storage, getScope, getUri, now = Date.now }) {
  const scopes = new Map();
  const pending = new Map();
  const requests = new Map();
  let epoch = 0;

  const loadScope = async (scope) => {
    if (!scopes.has(scope)) {
      scopes.set(scope, (async () => {
        let entries = {};
        try {
          const saved = JSON.parse(await storage.getItem(`${STORAGE_PREFIX}${encodeURIComponent(scope)}`));
          if (saved?.version === 1 && saved.entries && typeof saved.entries === 'object') {
            entries = Object.fromEntries(Object.entries(saved.entries).filter(([, entry]) => entry && Number.isFinite(entry.savedAt) && entry.data !== undefined));
          }
        } catch (_) {}
        return { entries, checkedAt: new Map(), dirty: new Set(), generation: 0, writes: Promise.resolve() };
      })());
    }
    return scopes.get(scope);
  };

  const persist = (scope, state) => {
    const recent = Object.entries(state.entries).sort((first, second) => second[1].savedAt - first[1].savedAt);
    let bytes = 0;
    state.entries = Object.fromEntries(recent.filter((entry, index) => {
      bytes += JSON.stringify(entry).length * 3;
      return index < MAX_ENTRIES && bytes <= MAX_CACHE_BYTES;
    }));
    const snapshot = JSON.stringify({ version: 1, entries: state.entries });
    state.writes = state.writes.then(() => storage.setItem(`${STORAGE_PREFIX}${encodeURIComponent(scope)}`, snapshot)).catch(() => {});
    return state.writes;
  };

  const cachedAdapter = async (config) => {
    const requestEpoch = epoch;
    const method = String(config.method || 'get').toLowerCase();
    const path = String(config.url || '').split('?')[0];
    const scope = getScope(config);
    const cacheable = scope && method === 'get' && config.offlineCache !== false
      && (!config.responseType || ['json', 'text'].includes(config.responseType))
      && /^\/(companies|business-types|business-activity|business-events|recommendations|products|marketplace|promotions|banners|appointments|notifications|loyalty)(\/|$)|^\/users\/firebase\//.test(path)
      && !/(\/download|\/resume|\/payment-options|\/ai-content-draft)(\/|$)/.test(path);
    if (!cacheable) {
      const response = await adapter(config);
      if (scope && method !== 'get' && method !== 'head' && scopes.has(scope)) {
        const state = await loadScope(scope);
        state.generation += 1;
        Object.keys(state.entries).forEach((key) => state.dirty.add(key));
      }
      return response;
    }

    const state = await loadScope(scope);
    if (getScope(config) !== scope || requestEpoch !== epoch) throw new Error('Account changed during request');
    const language = config.headers?.get?.('Accept-Language') || config.headers?.['Accept-Language'] || '';
    const key = JSON.stringify([getUri(config), language]);
    const pendingKey = JSON.stringify([scope, key]);
    requests.delete(pendingKey);
    requests.set(pendingKey, config);
    if (requests.size > MAX_ENTRIES) requests.delete(requests.keys().next().value);
    const cached = state.entries[key];
    const responseFromCache = () => ({
      data: cached.data,
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      config,
      fromCache: true,
      cachedAt: cached.savedAt,
    });

    const refresh = () => {
      if (pending.has(pendingKey)) return pending.get(pendingKey);
      state.checkedAt.set(key, now());
      const generation = state.generation;
      const request = (async () => {
        try {
          const response = await adapter({ ...config, timeout: Math.min(config.timeout || 8000, 8000) });
          if (getScope(config) !== scope || requestEpoch !== epoch) throw new Error('Account changed during request');
          if (response.status >= 200 && response.status < 300 && response.data !== undefined && generation === state.generation) {
            const entry = { data: response.data, savedAt: now() };
            if (JSON.stringify(entry).length * 3 <= MAX_CACHE_BYTES) {
              const previous = state.entries[key];
              state.entries[key] = entry;
              state.dirty.delete(key);
              await persist(scope, state);
              if (previous && JSON.stringify(previous.data) !== JSON.stringify(entry.data) && getScope(config) === scope) {
                listeners.forEach((listener) => {
                  try { listener({ url: path, scope }); } catch (_) {}
                });
              }
            }
          }
          return response;
        } catch (error) {
          if ([401, 403, 404, 410].includes(error?.response?.status)) {
            delete state.entries[key];
            await persist(scope, state);
          }
          throw error;
        } finally {
          if (requestEpoch === epoch) pending.delete(pendingKey);
        }
      })();
      pending.set(pendingKey, request);
      return request;
    };

    if (config.signal?.aborted) return adapter(config);
    if (cached && state.dirty.has(key)) {
      try {
        return await refresh();
      } catch (error) {
        if ((!error.response || error.response.status >= 500) && getScope(config) === scope && requestEpoch === epoch && state.entries[key]) {
          return responseFromCache();
        }
        throw error;
      }
    }
    if (cached) {
      if (!state.checkedAt.has(key) || now() - state.checkedAt.get(key) >= RETRY_INTERVAL_MS) {
        void refresh().catch(() => {});
      }
      return responseFromCache();
    }
    return refresh();
  };

  cachedAdapter.revalidate = async (request = cachedAdapter) => {
    await Promise.allSettled([...requests.entries()].map(async ([pendingKey, config]) => {
      if (JSON.parse(pendingKey)[0] !== getScope(config) || config.signal?.aborted) return;
      await request(config);
    }));
  };
  cachedAdapter.clear = async () => {
    epoch += 1;
    const previousScopes = [...scopes.values()];
    scopes.clear();
    pending.clear();
    requests.clear();
    await Promise.allSettled(previousScopes.map(async (statePromise) => (await statePromise).writes));
  };
  return cachedAdapter;
}