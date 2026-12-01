const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeServiceCategories } = require('../services/businessServiceCategoryService');

test('service categories normalize bilingual labels and unique ids', () => {
  assert.deepEqual(normalizeServiceCategories([
    { id: 'Maintenance', fr: 'Entretien', en: 'Maintenance' },
  ]), [{ id: 'maintenance', fr: 'Entretien', en: 'Maintenance' }]);
});

test('service categories reject duplicate ids, missing labels, and oversized lists', () => {
  assert.throws(() => normalizeServiceCategories([
    { id: 'repair', fr: 'Réparation', en: 'Repair' },
    { id: 'repair', fr: 'Entretien', en: 'Maintenance' },
  ]));
  assert.throws(() => normalizeServiceCategories([{ id: 'repair', fr: 'Réparation' }]));
  assert.throws(() => normalizeServiceCategories(Array.from({ length: 21 }, (_, index) => ({
    id: `category-${index}`, fr: `Catégorie ${index}`, en: `Category ${index}`,
  }))));
});