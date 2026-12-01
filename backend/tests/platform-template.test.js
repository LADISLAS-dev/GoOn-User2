const test = require('node:test');
const assert = require('node:assert/strict');

const {
  PLATFORM_TEMPLATE_FAMILY_IDS,
  classifyBusinessTemplateFamily,
  normalizePlatformConfig,
} = require('../services/platformTemplateService');

test('platform template classification covers commerce, services, marketplace, and back office', () => {
  assert.deepEqual(PLATFORM_TEMPLATE_FAMILY_IDS, ['commerce', 'services', 'marketplace', 'back_office']);
  assert.equal(classifyBusinessTemplateFamily('15'), 'commerce');
  assert.equal(classifyBusinessTemplateFamily('3'), 'services');
  assert.equal(classifyBusinessTemplateFamily('7'), 'marketplace');
  assert.equal(classifyBusinessTemplateFamily('19'), 'back_office');
  assert.equal(classifyBusinessTemplateFamily('unknown'), 'services');
});

test('platform config keeps AI module and navigation choices inside the family allowlist', () => {
  const config = normalizePlatformConfig({
    family: 'services',
    modules: { optional: ['invoices', 'inventory', 'fake_module'] },
    navigation: [
      { moduleKey: 'appointments', label: 'Bookings' },
      { moduleKey: 'inventory', label: 'Inventory' },
      { moduleKey: 'appointments', label: 'Duplicate' },
    ],
  }, '3', 'en');

  assert.deepEqual(config.modules.required, ['appointments']);
  assert.deepEqual(config.modules.optional, ['invoices', 'inventory']);
  assert.deepEqual(config.navigation, [
    { moduleKey: 'appointments', label: 'Bookings' },
    { moduleKey: 'inventory', label: 'Inventory' },
  ]);
});

test('invalid family falls back to the known business type classification', () => {
  const config = normalizePlatformConfig({ family: 'custom-app', modules: { optional: ['sales_orders'] } }, '15', 'fr');

  assert.equal(config.family, 'commerce');
  assert.deepEqual(config.modules.required, ['inventory', 'sales_orders']);
  assert.equal(config.modules.optional.includes('sales_orders'), false);
});

test('platform family follows the selected business type and adds compatible business modules', () => {
  const config = normalizePlatformConfig({
    family: 'commerce',
    modules: { optional: ['invoices', 'fake_module'] },
  }, '27', 'en', undefined, ['inventory', 'invoices', 'sales_orders']);

  assert.equal(config.family, 'services');
  assert.deepEqual(config.modules.required, ['appointments']);
  assert.deepEqual(config.modules.optional, ['invoices', 'inventory', 'sales_orders']);
  assert.ok(config.navigation.every((item) => (
    config.modules.required.includes(item.moduleKey)
    || config.modules.optional.includes(item.moduleKey)
    || ['company', 'business_info'].includes(item.moduleKey)
  )));
});

test('missing AI optional choices default only to modules mapped to the business type', () => {
  const config = normalizePlatformConfig({}, '5', 'en', undefined, ['appointments', 'invoices']);

  assert.equal(config.family, 'services');
  assert.deepEqual(config.modules.optional, ['invoices']);
  assert.equal(config.modules.optional.includes('analytics'), false);
});