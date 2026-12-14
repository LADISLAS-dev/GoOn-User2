const test = require('node:test');
const assert = require('node:assert/strict');

const { BUSINESS_TYPES } = require('../services/businessTypeService');
const { BUSINESS_MODULES } = require('../services/businessModuleService');
const {
  classifyProviderFailure,
  detectBriefLanguage,
  extractBusinessDraftRequirements,
  normalizeBusinessContentDraft,
  normalizeBusinessDraft,
} = require('../services/aiBusinessDraftService');

test('business draft only recommends modules assigned to its known business type', () => {
  const draft = normalizeBusinessDraft({
    businessTypeKey: '2',
    designPresetId: 'custom-css',
    companyName: '  Chez  Awa  ',
    description: ' Cuisine   africaine à Dallas ',
    services: [
      { name: 'Déjeuner', category: 'Plats', suggestedPrice: '18.5', durationMinutes: 45 },
      { name: 'Menu du jour', suggestedPrice: null, durationMinutes: null },
    ],
  }, BUSINESS_TYPES, BUSINESS_MODULES, 'fr');

  assert.equal(draft.companyName, 'Chez Awa');
  assert.equal(draft.description, 'Cuisine africaine à Dallas');
  assert.equal(draft.designPresetId, 'market');
  assert.equal(draft.platformConfig.family, 'commerce');
  assert.deepEqual(draft.platformConfig.modules.required, ['inventory', 'sales_orders']);
  assert.deepEqual(
    draft.recommendedModules.map((module) => module.key).sort(),
    [...draft.platformConfig.modules.required, ...draft.platformConfig.modules.optional].sort(),
  );
  assert.deepEqual(draft.contentDraft.suggestedProducts, []);
  assert.ok(draft.recommendedModules.some((module) => module.key === 'appointments'));
  assert.equal(draft.recommendedModules.some((module) => module.key === 'made_up_module'), false);
  assert.deepEqual(draft.services[0], {
    name: 'Déjeuner',
    description: '',
    category: 'Plats',
    durationMinutes: 45,
    suggestedPrice: 18.5,
    currency: '',
  });
  assert.equal(draft.services[1].suggestedPrice, null);
  assert.equal(draft.services[1].durationMinutes, null);

  const selectedStyleDraft = normalizeBusinessDraft({
    businessTypeKey: '2',
    designPresetId: 'atelier',
  }, BUSINESS_TYPES, BUSINESS_MODULES, 'fr');
  assert.equal(selectedStyleDraft.designPresetId, 'atelier');
});

test('business draft rejects categories outside the active catalog', () => {
  assert.throws(
    () => normalizeBusinessDraft({ businessTypeKey: 'not-a-category' }, BUSINESS_TYPES, BUSINESS_MODULES),
    { status: 502 }
  );
});

test('AI business draft persists its allowlisted platform family and module choices', () => {
  const draft = normalizeBusinessDraft({
    businessTypeKey: '3',
    platformConfig: {
      family: 'services',
      modules: { optional: ['invoices', 'inventory'] },
      navigation: [
        { moduleKey: 'appointments', label: 'Bookings' },
        { moduleKey: 'inventory', label: 'Inventory' },
      ],
    },
  }, BUSINESS_TYPES, BUSINESS_MODULES, 'en');

  assert.equal(draft.platformConfig.family, 'services');
  assert.deepEqual(draft.platformConfig.modules.required, ['appointments']);
  assert.deepEqual(draft.platformConfig.modules.optional, ['invoices', 'inventory']);
  assert.deepEqual(draft.platformConfig.navigation, [
    { moduleKey: 'appointments', label: 'Bookings' },
    { moduleKey: 'inventory', label: 'Inventory' },
  ]);
  assert.deepEqual(
    draft.recommendedModules.map((module) => module.key).sort(),
    [...draft.platformConfig.modules.required, ...draft.platformConfig.modules.optional].sort(),
  );
});

test('AI business content remains bounded draft-only suggestions', () => {
  const draft = normalizeBusinessDraft({
    businessTypeKey: '15',
    contentDraft: {
      businessHighlights: ['Local pickup', 'Made-to-order selection', '<script>claim</script>'],
      suggestedCategories: [' Home Goods ', 'Home Goods', '<script>ignored</script>Decor'],
      suggestedProducts: [
        { name: ' Lamp ', category: 'Lighting', description: 'A desk lamp.', suggestedPrice: '49.5', currency: 'usd', stockOnHand: 100 },
        ...Array.from({ length: 10 }, (_, index) => ({ name: `Item ${index}` })),
      ],
      businessTags: ['Home', 'Local'],
      faqs: [{ question: 'Do you deliver?', answer: 'Delivery options are confirmed at checkout.' }],
      termsOfService: 'Draft only. Review before publishing.',
    },
  }, BUSINESS_TYPES, BUSINESS_MODULES, 'en');

  assert.deepEqual(draft.contentDraft.suggestedCategories, ['Home Goods', 'Decor']);
  assert.deepEqual(draft.contentDraft.businessHighlights, ['Local pickup', 'Made-to-order selection']);
  assert.deepEqual(draft.contentDraft.businessHighlights, ['Local pickup', 'Made-to-order selection']);
  assert.equal(draft.contentDraft.suggestedProducts.length, 8);
  assert.deepEqual(draft.contentDraft.suggestedProducts[0], {
    name: 'Lamp', category: 'Lighting', description: 'A desk lamp.', suggestedPrice: 49.5, currency: 'USD',
  });
  assert.equal(Object.hasOwn(draft.contentDraft.suggestedProducts[0], 'stockOnHand'), false);
  assert.equal(draft.contentDraft.faqs.length, 1);
  assert.equal(draft.contentDraft.termsOfService, 'Draft only. Review before publishing.');
});

test('business draft bounds service suggestions and drops invalid values', () => {
  const draft = normalizeBusinessDraft({
    businessTypeKey: '27',
    services: [
      { name: 'Diagnostic', suggestedPrice: -5, durationMinutes: 0 },
      ...Array.from({ length: 8 }, (_, index) => ({ name: `Service ${index}` })),
    ],
  }, BUSINESS_TYPES, BUSINESS_MODULES);

  assert.equal(draft.services.length, 6);
  assert.equal(draft.services[0].suggestedPrice, null);
  assert.equal(draft.services[0].durationMinutes, null);
});

test('AI brief count requirements are parsed and applied to services and categories', () => {
  const requirements = extractBusinessDraftRequirements('Create a chair rental company with 6 services and 3 categories.');
  assert.deepEqual(requirements, { serviceCount: 6, serviceCategoryCount: 3, productCount: null });

  const draft = normalizeBusinessDraft({
    businessTypeKey: '15',
    serviceCategories: ['Chairs', 'Tables', 'Delivery'],
    services: Array.from({ length: 6 }, (_, index) => ({
      name: `Rental service ${index + 1}`,
      category: ['Chairs', 'Tables', 'Delivery'][index % 3],
    })),
  }, BUSINESS_TYPES, BUSINESS_MODULES, 'en', requirements);

  assert.equal(draft.services.length, 6);
  assert.deepEqual(draft.serviceCategories, ['Chairs', 'Tables', 'Delivery']);
  assert.equal(new Set(draft.services.map((service) => service.category)).size, 3);
});

test('AI brief count parser supports French number words', () => {
  assert.deepEqual(
    extractBusinessDraftRequirements('Je veux six prestations et trois catégories pour ma location de chaises.'),
    { serviceCount: 6, serviceCategoryCount: 3, productCount: null },
  );
});

test('AI brief keeps the products count, the brand name and the brief language', () => {
  const brief = 'Je veux une agence de location de couture avec 4 couture pour commencer. L’agence s’appelle Ideal Crea Logistic LLC.';
  assert.equal(extractBusinessDraftRequirements(brief).productCount, 4);
  assert.equal(detectBriefLanguage(brief), 'fr');
  assert.equal(detectBriefLanguage('Create a chair rental company with 6 services.'), 'en');

  const draft = normalizeBusinessContentDraft({
    suggestedProducts: Array.from({ length: 7 }, (_, index) => ({ name: `Robe ${index}` })),
  }, { productCount: 4 });
  assert.equal(draft.suggestedProducts.length, 4);
});

test('provider failures report actionable messages without exposing provider details', () => {
  assert.match(classifyProviderFailure(401).message, /clé IA a été refusée/);
  assert.match(classifyProviderFailure(429, 'insufficient_quota').message, /quota/);
  assert.match(classifyProviderFailure(400).message, /AI_MODEL/);
  assert.equal(classifyProviderFailure(503).status, 502);
});