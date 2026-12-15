const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/userPreferences.js'), 'utf8');
const code = babel.transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
}).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(code, {
  module: moduleUnderTest,
  exports: moduleUnderTest.exports,
  String, Array, Map, Number, Set,
});
const {
  categoryIdsForValue,
  orderCategoriesByPreference,
  orderRecommendationsByPreference,
  orderedCategoryIds,
  visibleHomeCategories,
} = moduleUnderTest.exports;

test('orderedCategoryIds keeps favorite categories first and maps words to ids', () => {
  assert.equal(orderedCategoryIds({ favoriteCategories: ['11', '2'], interests: ['mode'] }).join(','), '11,2,3,15');
  assert.equal(orderedCategoryIds({ favoriteCategories: [], interests: ['restaurants'] }).join(','), '2');
  assert.equal(orderedCategoryIds().length, 0);
});

test('categoryIdsForValue reads old word values', () => {
  assert.equal(categoryIdsForValue('voyages').join(','), '29,9');
  assert.equal(categoryIdsForValue('11').join(','), '11');
  assert.equal(categoryIdsForValue('').length, 0);
});

test('orderCategoriesByPreference moves favorites to the front without losing categories', () => {
  const categories = [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }];
  const ordered = orderCategoriesByPreference(categories, ['3', '1']);
  assert.equal(ordered.map((category) => category.id).join(','), '3,1,2,4');
  assert.equal(orderCategoriesByPreference(categories, []).map((category) => category.id).join(','), '1,2,3,4');
  assert.equal(orderCategoriesByPreference(categories, ['99']).length, 4);
});

test('visibleHomeCategories keeps only categories with at least one company', () => {
  const categories = [
    { id: '1', companyCount: 2 },
    { id: '2', companyCount: 0 },
    { id: '3' },
    { id: '4', companyCount: 1 },
  ];
  assert.equal(visibleHomeCategories(categories).map((category) => category.id).join(','), '1,3,4');
  assert.equal(visibleHomeCategories(categories, ['4']).map((category) => category.id).join(','), '1,3');
});

test('orderRecommendationsByPreference keeps promotions first then favorite categories', () => {
  const items = [
    { _id: 'a', kind: 'product', metadata: { categoryId: '4' } },
    { _id: 'b', kind: 'promotion', metadata: { categoryId: '4' } },
    { _id: 'c', kind: 'merchant', metadata: { categoryId: '11' } },
    { _id: 'd', kind: 'product', metadata: { categoryId: '2' } },
  ];
  const ordered = orderRecommendationsByPreference(items, ['2']);
  assert.equal(ordered.map((item) => item._id).join(','), 'b,d,a,c');
  assert.equal(orderRecommendationsByPreference(items, []).map((item) => item._id).join(','), 'b,a,c,d');
});
