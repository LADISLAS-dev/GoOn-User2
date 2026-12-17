const { resolveAiProviders, DEFAULT_API_BASE_URL, DEFAULT_MODEL } = require('./aiProviderService');

const EXPLANATION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_EXPLANATION_LENGTH = 180;

function fallbackReason(item, language) {
  const isFrench = String(language || '').toLowerCase().startsWith('fr');
  const similarBusiness = String(item?.similarBusinessNames?.[0] || '').trim();
  if (item?.reasonType === 'nearby_business') {
    return isFrench ? 'Pres de votre position actuelle.' : 'Near your current location.';
  }
  if (item?.reasonType === 'popular_business') {
    return isFrench ? 'Populaire aupres de la communaute GoOn.' : 'Popular with the GoOn community.';
  }
  if (similarBusiness) {
    return isFrench
      ? `Dans une categorie similaire a ${similarBusiness}, qui a retenu votre interet.`
      : `In a similar category to ${similarBusiness}, which caught your interest.`;
  }
  return item?.reasonType === 'shared_category'
    ? isFrench ? 'Dans une categorie que vous consultez recemment sur GoOn.' : 'In a category you have recently explored on GoOn.'
    : isFrench ? 'Recemment publiee sur GoOn.' : 'Recently published on GoOn.';
}

function createBusinessRecommendationExplanationService({
  fetchImpl = (...args) => fetch(...args),
  apiKey,
  apiBaseUrl,
  model,
  providers,
  now = () => Date.now(),
} = {}) {
  const cache = new Map();
  const resolveProviders = () => {
    if (Array.isArray(providers)) return providers;
    if (apiKey !== undefined || apiBaseUrl !== undefined || model !== undefined) {
      const key = String(apiKey ?? process.env.AI_API_KEY ?? '').trim();
      if (!key) return [];
      return [{
        name: 'custom',
        apiKey: key,
        apiBaseUrl: apiBaseUrl || process.env.AI_API_BASE_URL || DEFAULT_API_BASE_URL,
        model: model || process.env.AI_MODEL || DEFAULT_MODEL,
      }];
    }
    return resolveAiProviders();
  };

  return {
    async explain(items, { userId, language = 'fr' } = {}) {
      if (!Array.isArray(items) || !items.length) return [];
      const cacheKey = `${userId || 'guest'}:${language}:${items.map((item) => item.id).join(',')}`;
      const cached = cache.get(cacheKey);
      if (cached && cached.expiresAt > now()) return cached.reasons;

      const fallbacks = new Map(items.map((item) => [String(item.id), fallbackReason(item, language)]));
      const aiItems = items.filter((item) => item.reasonType === 'shared_category');
      const candidates = resolveProviders();
      if (!candidates.length || !aiItems.length) {
        const reasons = items.map((item) => ({ id: String(item.id), reason: fallbacks.get(String(item.id)) }));
        cache.set(cacheKey, { reasons, expiresAt: now() + EXPLANATION_CACHE_TTL_MS });
        return reasons;
      }

      if (cache.size > 1000) {
        for (const [key, value] of cache) {
          if (value.expiresAt <= now()) cache.delete(key);
        }
      }

      let generated = null;
      for (const provider of candidates) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 9000);
        try {
          const response = await fetchImpl(provider.apiBaseUrl, {
            method: 'POST',
            headers: { Authorization: `Bearer ${provider.apiKey}`, 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              model: provider.model,
              temperature: 0.2,
              response_format: { type: 'json_object' },
              ...(provider.body || {}),
              messages: [
                {
                  role: 'system',
                  content: `For the supplied GoOn candidates, return JSON with an ordered array of candidate ids and one short reason per candidate: {"order":["id"],"reasons":[{"id":"...","reason":"..."}]}. Rank only among supplied candidates. Prefer shared-category, nearby-business, and popular-business matches over recent-activity fallbacks. Use only the supplied reasonType, category ids, and business names. Never infer visits, purchases, hours, prices, quality, or popularity beyond the supplied reasonType. Write reasons in ${language}, at most ${MAX_EXPLANATION_LENGTH} characters each.`,
                },
                { role: 'user', content: JSON.stringify({ items: aiItems.map(({ id, name, categoryId, similarBusinessNames, reasonType }) => ({ id, name, categoryId, similarBusinessNames, reasonType })) }) },
              ],
            }),
          });
          if (!response.ok) throw new Error(`Recommendation AI returned ${response.status}`);
          const payload = await response.json();
          const content = payload?.choices?.[0]?.message?.content;
          const parsed = JSON.parse(String(content || '{}'));
          const validIds = new Set(aiItems.map((item) => String(item.id)));
          generated = new Map((Array.isArray(parsed.reasons) ? parsed.reasons : [])
            .filter((entry) => entry?.id && validIds.has(String(entry.id)) && typeof entry.reason === 'string')
            .map((entry) => [String(entry.id), String(entry.reason).trim().slice(0, MAX_EXPLANATION_LENGTH)]));
          const order = [...new Set((Array.isArray(parsed.order) ? parsed.order : [])
            .map(String)
            .filter((id) => validIds.has(id)))];
          for (const item of aiItems) {
            if (!order.includes(String(item.id))) order.push(String(item.id));
          }
          const rankById = new Map(order.map((id, rank) => [id, rank]));
          const reasons = items.map((item) => {
            const id = String(item.id);
            const rank = rankById.get(id);
            return {
              id,
              reason: generated.get(id) || fallbacks.get(id),
              ...(rank !== undefined ? { rank } : {}),
            };
          });
          cache.set(cacheKey, { reasons, expiresAt: now() + EXPLANATION_CACHE_TTL_MS });
          return reasons;
        } catch (_) {
          generated = null;
        } finally {
          clearTimeout(timeout);
        }
      }
      const reasons = items.map((item) => ({ id: String(item.id), reason: fallbacks.get(String(item.id)) }));
      cache.set(cacheKey, { reasons, expiresAt: now() + EXPLANATION_CACHE_TTL_MS });
      return reasons;
    },
  };
}

module.exports = { createBusinessRecommendationExplanationService, fallbackReason };