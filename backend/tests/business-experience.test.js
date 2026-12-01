const test = require('node:test');
const assert = require('node:assert/strict');

const {
  BUSINESS_LAYOUT_IDS,
  BUSINESS_SECTION_KEYS,
  buildDefaultBusinessExperience,
  normalizeBusinessExperience,
  recommendedBusinessLayout,
} = require('../services/businessExperienceService');
const { BUSINESS_TYPES } = require('../services/businessTypeService');

test('every built-in business type is mapped to a deliberate experience layout', () => {
  const genericLayoutTypes = BUSINESS_TYPES
    .filter((type) => recommendedBusinessLayout(type.key) === 'professional')
    .map((type) => type.key);

  assert.deepEqual(genericLayoutTypes, ['7', '14']);
  assert.equal(recommendedBusinessLayout('1'), 'consulting');
  assert.equal(recommendedBusinessLayout('37'), 'consulting');
  assert.equal(recommendedBusinessLayout('39'), 'consulting');
});

test('starter experiences choose a layout and sections for the selected sector', () => {
  const restaurant = buildDefaultBusinessExperience('2', 'fr');
  const photographer = buildDefaultBusinessExperience('28', 'en');

  assert.equal(restaurant.layoutId, 'restaurant');
  assert.deepEqual(restaurant.sections.map((section) => section.key), [
    'intro', 'menu', 'booking', 'gallery', 'testimonials', 'location', 'contact',
  ]);
  assert.equal(photographer.layoutId, 'portfolio');
  assert.equal(photographer.sections[1].key, 'gallery');
  assert.equal(restaurant.source, 'template');
});

test('AI experience keeps only allowlisted sections, labels, and layouts', () => {
  const experience = normalizeBusinessExperience({
    layoutId: 'made-up-layout',
    sections: [
      { key: 'gallery', title: 'Portfolio photos' },
      { key: 'products', title: 'Catalog' },
      { key: 'run_javascript', title: '<script>bad()</script>' },
      { key: 'gallery', title: 'Duplicate' },
      { key: 'contact', title: 'Contact the owner' },
    ],
  }, '28', 'en');

  assert.equal(experience.layoutId, 'portfolio');
  assert.deepEqual(experience.sections.map((section) => section.key), ['intro', 'gallery', 'contact']);
  assert.equal(experience.sections[0].title, 'Introduction');
  assert.equal(experience.sections[1].title, 'Portfolio photos');
  assert.equal(experience.sections.some((section) => section.title.includes('<script>')), false);
});

test('AI experience bounds the section list and exposes only known manifests', () => {
  const experience = normalizeBusinessExperience({
    layoutId: 'catalog',
    sections: BUSINESS_SECTION_KEYS.map((key) => ({ key, title: `${key} section` })),
  }, '15', 'fr');

  assert.equal(experience.sections.length, BUSINESS_SECTION_KEYS.filter((key) => (
    ['intro', 'products', 'services', 'gallery', 'location', 'contact'].includes(key)
  )).length);
  assert.ok(BUSINESS_LAYOUT_IDS.includes(experience.layoutId));
  assert.ok(experience.sections.every((section) => BUSINESS_SECTION_KEYS.includes(section.key)));
});