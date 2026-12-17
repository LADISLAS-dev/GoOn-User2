const BusinessModule = require('../models/BusinessModule');
const { resolveAiProviders, requestChatCompletion } = require('./aiProviderService');
const {
  BUSINESS_TYPES,
  getActiveBusinessTypes,
} = require('./businessTypeService');
const { BUSINESS_MODULES } = require('./businessModuleService');
const {
  BUSINESS_DESIGN_PRESET_IDS,
  normalizeBusinessDesignPresetId,
  recommendBusinessDesignPresetId,
} = require('./businessDesignService');
const {
  BUSINESS_LAYOUT_IDS,
  BUSINESS_SECTION_KEYS,
  normalizeBusinessExperience,
} = require('./businessExperienceService');
const {
  PLATFORM_TEMPLATE_FAMILIES,
  PLATFORM_TEMPLATE_FAMILY_IDS,
  normalizePlatformConfig,
} = require('./platformTemplateService');

const MAX_BRIEF_LENGTH = 1000;
const MAX_SERVICES = 6;
const MAX_SERVICE_CATEGORIES = 8;
const MAX_SUGGESTED_PRODUCTS = 8;

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8,
};

function requestedCount(brief, terms) {
  const termPattern = terms.join('|');
  const wordPattern = Object.keys(NUMBER_WORDS).join('|');
  const match = String(brief || '').match(new RegExp(`\\b(\\d{1,2}|${wordPattern})\\s+(?:${termPattern})\\b`, 'i'));
  if (!match) return null;
  const value = Number(match[1]) || NUMBER_WORDS[String(match[1]).toLowerCase()];
  return Number.isInteger(value) && value > 0 ? value : null;
}

function extractBusinessDraftRequirements(brief) {
  return {
    serviceCount: requestedCount(brief, ['services?', 'prestations?', 'offres?']),
    serviceCategoryCount: requestedCount(brief, ['service categories', 'categories?', 'catégories?']),
    productCount: requestedCount(brief, ['products?', 'produits?', 'articles?', 'items?', 'vêtements?', 'vetements?', 'tenues?', 'coutures?', 'robes?', 'costumes?']),
  };
}

const FRENCH_HINTS = ['le ', 'la ', 'les ', 'une ', 'des ', 'avec ', 'pour ', 'nous ', 'je ', 'dans ', ' et ', 'du ', 'au ', 'mon ', 'notre '];
const ENGLISH_HINTS = ['the ', ' and ', ' with ', ' our ', ' we ', ' for ', ' a ', ' of ', ' in ', ' my '];

// The draft must be written in the language of the owner's brief, not of the app menus.
function detectBriefLanguage(brief) {
  const text = ` ${String(brief || '').toLowerCase()} `;
  const french = FRENCH_HINTS.filter((hint) => text.includes(hint)).length;
  const english = ENGLISH_HINTS.filter((hint) => text.includes(hint)).length;
  if (french > english && french >= 2) return 'fr';
  if (english > french && english >= 2) return 'en';
  return '';
}

function cleanText(value, maxLength) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

function cleanDraftText(value, maxLength) {
  return String(value || '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function normalizeBusinessContentDraft(raw = {}, requirements = {}) {
  const products = (Array.isArray(raw?.suggestedProducts) ? raw.suggestedProducts : [])
    .slice(0, MAX_SUGGESTED_PRODUCTS)
    .map((product) => {
      const priceValue = product?.suggestedPrice;
      const parsedPrice = priceValue === null || priceValue === undefined || priceValue === ''
        ? Number.NaN
        : Number(priceValue);
      return {
        name: cleanDraftText(product?.name, 80),
        category: cleanDraftText(product?.category, 48),
        description: cleanDraftText(product?.description, 180),
        suggestedPrice: Number.isFinite(parsedPrice) && parsedPrice >= 0 && parsedPrice <= 1000000 ? parsedPrice : null,
        currency: cleanDraftText(product?.currency, 3).toUpperCase(),
      };
    })
    .filter((product) => product.name);
  const maxProducts = Number.isInteger(requirements.productCount)
    ? Math.min(MAX_SUGGESTED_PRODUCTS, requirements.productCount)
    : MAX_SUGGESTED_PRODUCTS;
  const normalizeList = (values, maxItems, maxLength) => [...new Set(
    (Array.isArray(values) ? values : [])
      .map((value) => cleanDraftText(value, maxLength))
      .filter(Boolean)
  )].slice(0, maxItems);

  return {
    businessHighlights: normalizeList(raw?.businessHighlights, 5, 120),
    suggestedCategories: normalizeList(raw?.suggestedCategories, 8, 48),
    suggestedProducts: products.slice(0, maxProducts),
    businessTags: normalizeList(raw?.businessTags, 12, 36),
    logoIdeas: normalizeList(raw?.logoIdeas, 3, 180),
    coverImageIdeas: normalizeList(raw?.coverImageIdeas, 3, 180),
    welcomeMessage: cleanDraftText(raw?.welcomeMessage, 400),
    defaultNotifications: (Array.isArray(raw?.defaultNotifications) ? raw.defaultNotifications : [])
      .slice(0, 4)
      .map((notification) => ({
        title: cleanDraftText(notification?.title, 60),
        message: cleanDraftText(notification?.message, 160),
      }))
      .filter((notification) => notification.title && notification.message),
    policies: (Array.isArray(raw?.policies) ? raw.policies : [])
      .slice(0, 4)
      .map((policy) => ({
        title: cleanDraftText(policy?.title, 60),
        content: cleanDraftText(policy?.content, 600),
      }))
      .filter((policy) => policy.title && policy.content),
    faqs: (Array.isArray(raw?.faqs) ? raw.faqs : [])
      .slice(0, 6)
      .map((faq) => ({
        question: cleanDraftText(faq?.question, 120),
        answer: cleanDraftText(faq?.answer, 320),
      }))
      .filter((faq) => faq.question && faq.answer),
    termsOfService: cleanDraftText(raw?.termsOfService, 1200),
    privacyPolicy: cleanDraftText(raw?.privacyPolicy, 1200),
  };
}

function normalizeBusinessDraft(raw, businessTypes, businessModules, language = 'fr', requirements = {}) {
  const typeKey = String(raw?.businessTypeKey || '').trim();
  const businessType = businessTypes.find((type) => type.key === typeKey);

  if (!businessType) {
    const error = new Error('Le domaine proposé par l’assistant est inconnu. Réessayez avec une description plus précise.');
    error.status = 502;
    throw error;
  }

  const modulesByKey = new Map(businessModules.map((module) => [module.key, module]));
  const platformConfig = normalizePlatformConfig(
    raw?.platformConfig,
    businessType.key,
    language,
    businessModules,
    businessType.moduleKeys,
  );
  const recommendedModules = [...new Set([
    ...platformConfig.modules.required,
    ...platformConfig.modules.optional,
  ])]
    .map((key) => modulesByKey.get(key))
    .filter(Boolean)
    .map((module) => ({
      key: module.key,
      label: module.labels?.[language] || module.labels?.en || module.key,
    }));

  const requestedServiceCount = Number.isInteger(requirements.serviceCount)
    ? Math.min(MAX_SERVICES, requirements.serviceCount)
    : MAX_SERVICES;
  const services = (Array.isArray(raw?.services) ? raw.services : [])
    .slice(0, requestedServiceCount)
    .map((service) => {
      const duration = Number(service?.durationMinutes);
      const priceValue = service?.suggestedPrice;
      const price = priceValue === null || priceValue === undefined || priceValue === ''
        ? Number.NaN
        : Number(priceValue);
      return {
        name: cleanText(service?.name, 80),
        description: cleanText(service?.description, 220),
        category: cleanText(service?.category, 36),
        durationMinutes: Number.isInteger(duration) && duration > 0 && duration <= 1440 ? duration : null,
        suggestedPrice: Number.isFinite(price) && price >= 0 && price <= 1000000 ? price : null,
        currency: cleanText(service?.currency, 3).toUpperCase(),
      };
    })
    .filter((service) => service.name);
  const requestedCategoryCount = Number.isInteger(requirements.serviceCategoryCount)
    ? Math.min(MAX_SERVICE_CATEGORIES, requirements.serviceCategoryCount)
    : MAX_SERVICE_CATEGORIES;
  const rawCategories = Array.isArray(raw?.serviceCategories) ? raw.serviceCategories : [];
  const serviceCategories = [...new Set([
    ...rawCategories.map((category) => cleanText(typeof category === 'string' ? category : category?.name || category?.label, 36)),
    ...services.map((service) => service.category),
    ...(Array.isArray(raw?.contentDraft?.suggestedCategories) ? raw.contentDraft.suggestedCategories.map((category) => cleanText(category, 36)) : []),
  ].filter(Boolean))].slice(0, requestedCategoryCount);
  if (serviceCategories.length) {
    services.forEach((service, index) => {
      if (!serviceCategories.includes(service.category)) service.category = serviceCategories[index % serviceCategories.length];
    });
  }

  return {
    companyName: cleanText(raw?.companyName, 60),
    slogan: cleanText(raw?.slogan, 120),
    description: cleanText(raw?.description, 280),
    customerIntro: cleanText(raw?.customerIntro, 500),
    location: cleanText(raw?.location, 120),
    seoKeywords: [...new Set((Array.isArray(raw?.seoKeywords) ? raw.seoKeywords : [])
      .map((keyword) => cleanText(keyword, 40))
      .filter(Boolean))].slice(0, 10),
    businessTypeKey: businessType.key,
    businessTypeLabel: businessType.labels?.[language] || businessType.labels?.en || businessType.key,
    designPresetId: normalizeBusinessDesignPresetId(
      raw?.designPresetId,
      recommendBusinessDesignPresetId(businessType.key)
    ),
    businessExperience: normalizeBusinessExperience(
      raw?.businessExperience,
      businessType.key,
      language,
      'ai'
    ),
    platformConfig,
    contentDraft: normalizeBusinessContentDraft(raw?.contentDraft, requirements),
    recommendedModules,
    services,
    serviceCategories,
  };
}

function parseModelJson(content) {
  const text = String(content || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {}
    }
    const error = new Error('La réponse de l’assistant est illisible. Réessayez.');
    error.status = 502;
    throw error;
  }
}

function providerFailureFromError(error) {
  const failures = Array.isArray(error?.failures) ? error.failures : [];
  return failures.length ? failures[failures.length - 1] : { status: 0, code: 'network' };
}

function classifyProviderFailure(status, code = '') {
  const normalizedCode = String(code || '').trim().toLowerCase();
  if (status === 401 || status === 403) {
    return { status: 503, message: 'La clé IA a été refusée. Vérifiez la clé API et les permissions du compte fournisseur.' };
  }
  if (status === 429 || normalizedCode.includes('quota')) {
    return { status: 503, message: 'Le quota ou la limite de requêtes IA est atteint. Vérifiez la facturation et les limites du compte fournisseur.' };
  }
  if (status === 400 || status === 404) {
    return { status: 503, message: 'Le modèle ou la configuration IA est invalide. Vérifiez AI_MODEL et AI_API_BASE_URL.' };
  }
  return { status: 502, message: 'Le fournisseur IA est temporairement indisponible. Réessayez dans quelques instants.' };
}

async function generateBusinessDraft({ brief, language = 'fr' }) {
  const normalizedBrief = cleanText(brief, MAX_BRIEF_LENGTH);
  if (normalizedBrief.length < 10) {
    const error = new Error('Décrivez votre activité en au moins 10 caractères.');
    error.status = 400;
    throw error;
  }

  const providers = resolveAiProviders();
  if (!providers.length) {
    const error = new Error('L’assistant IA n’est pas encore configuré. Ajoutez NVAPI_KEY ou AI_API_KEY au backend.');
    error.status = 503;
    throw error;
  }

  const [businessTypes, storedModules] = await Promise.all([
    getActiveBusinessTypes(),
    BusinessModule.find({ active: true }).sort({ sortOrder: 1 }).lean(),
  ]);
  const businessModules = storedModules.length ? storedModules : BUSINESS_MODULES;
  const catalog = businessTypes.map((type) => ({
    key: type.key,
    labels: type.labels,
  }));
  const requirements = extractBusinessDraftRequirements(normalizedBrief);
  const copyLanguage = detectBriefLanguage(normalizedBrief) || language;

  let payload;
  try {
    payload = await requestChatCompletion({
      temperature: 0.4,
      responseFormat: 'json_object',
      timeoutMs: 45000,
      providers,
      messages: [
          {
            role: 'system',
            content: [
              'You are GoOn, a careful business onboarding assistant.',
              `Write all user-facing copy (name, slogan, description, services, products, policies) in language code: ${copyLanguage}.`,
              'Return only a JSON object with companyName, slogan, description, customerIntro, location, seoKeywords, businessTypeKey, designPresetId, businessExperience, platformConfig, services, serviceCategories, and contentDraft.',
              'Choose businessTypeKey only from the provided catalog. Do not invent business facts, licenses, awards, opening hours, or guarantees.',
              'When the brief names the business (a name followed by LLC, Inc, SARL, Ltd, or after "appelée", "appelé", "called", "named"), set companyName to exactly that name. Do not rename it or replace it with a generic title.',
              'Keep every activity the brief states. When the owner lists several activities (for example rental, resale, transport), describe all of them in the description and cover them in services. Do not drop an activity.',
              'If requestedCounts.productCount is set, return exactly that many product suggestions in contentDraft.suggestedProducts.',
              `If requestedCounts asks for a serviceCount or serviceCategoryCount, return exactly that many service suggestions and unique service category labels (maximum ${MAX_SERVICES} services and ${MAX_SERVICE_CATEGORIES} categories). Distribute the requested services across those categories and preserve the requested quantities; do not silently return fewer.`,
              'In contentDraft, suggest up to five businessHighlights based only on the owner brief and verified company profile; do not invent credentials, guarantees, rankings, prices, or outcomes. Also suggest business-specific categories, product ideas, tags, logo concepts, cover image concepts, a welcome message, default notification copy, FAQs, and policy/terms/privacy drafts when relevant. These are unverified drafts only: never claim legal compliance, generate actual image URLs, publish content, or turn product ideas into live products.',
              `Choose platformConfig.family only from ${PLATFORM_TEMPLATE_FAMILY_IDS.join(', ')}. Select optional modules and order navigation only from the chosen family's allowlisted modules and navigation keys. Never invent screen routes.`,
              `Choose designPresetId only from these GoOn presets: ${BUSINESS_DESIGN_PRESET_IDS.join(', ')}. Match the visual direction to the business type; never return custom colors or CSS.`,
              `Create businessExperience using only layoutId values ${BUSINESS_LAYOUT_IDS.join(', ')} and section keys ${BUSINESS_SECTION_KEYS.join(', ')}. Put intro first and order sections for the selected business. Never return code, routes, arbitrary widgets, or modules.`,
              'Keep a supplied brand name unchanged; otherwise suggest a professional name as an unverified draft. Keep location empty when it is not stated.',
              'Services must be suggestions, not claims about existing offerings. Give each service a short, business-specific category label in the requested language. Use null for unknown prices or durations.',
            ].join(' '),
          },
          {
            role: 'user',
            content: JSON.stringify({
              brief: normalizedBrief,
              requestedCounts: requirements,
              businessTypeCatalog: catalog,
              platformTemplateFamilies: PLATFORM_TEMPLATE_FAMILIES,
              designPresetOptions: BUSINESS_DESIGN_PRESET_IDS,
              businessLayoutOptions: BUSINESS_LAYOUT_IDS,
              businessSectionOptions: BUSINESS_SECTION_KEYS,
            }),
          },
        ],
    });
  } catch (error) {
    const failure = providerFailureFromError(error);
    if (failure.status) {
      console.warn(`[AI] Provider request failed: HTTP ${failure.status}, code=${String(failure.code || 'unknown').slice(0, 80)}`);
      const classified = classifyProviderFailure(failure.status, failure.code);
      const providerError = new Error(classified.message);
      providerError.status = classified.status;
      throw providerError;
    }
    const joinError = new Error('Impossible de joindre le service IA. Réessayez dans quelques instants.');
    joinError.status = 502;
    throw joinError;
  }
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    const error = new Error('Le service IA n’a pas retourné de proposition. Réessayez.');
    error.status = 502;
    throw error;
  }

  const rawDraft = parseModelJson(content);
  const knownTypes = businessTypes.length ? businessTypes : BUSINESS_TYPES;
  return normalizeBusinessDraft(rawDraft, knownTypes, businessModules, copyLanguage, requirements);
}

module.exports = {
  MAX_BRIEF_LENGTH,
  MAX_SERVICES,
  MAX_SERVICE_CATEGORIES,
  MAX_SUGGESTED_PRODUCTS,
  classifyProviderFailure,
  detectBriefLanguage,
  extractBusinessDraftRequirements,
  generateBusinessDraft,
  normalizeBusinessContentDraft,
  normalizeBusinessDraft,
};