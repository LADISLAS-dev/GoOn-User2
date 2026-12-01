const test = require('node:test');
const assert = require('node:assert/strict');
const { planBusinessCategoryTransfer } = require('../services/businessCategoryTransferService');

test('category transfer preserves other categories and leaves module configuration unchanged', () => {
  const company = {
    businessTypeId: '4', categoryId: '4', categoryIds: ['4', '8'],
    platformConfig: { family: 'services' }, enabledModules: [{ key: 'appointments', enabled: true }],
  };
  assert.deepEqual(planBusinessCategoryTransfer(company, '9'), {
    businessTypeId: '9', categoryId: '9', categoryIds: ['9', '8'],
  });
  assert.equal(company.categoryId, '4');
  assert.deepEqual(company.enabledModules, [{ key: 'appointments', enabled: true }]);
});

test('category transfer rejects incompatible business models and missing category', () => {
  const company = { businessTypeId: '4', categoryId: '4', categoryIds: ['4'], platformConfig: { family: 'services' } };
  assert.throws(() => planBusinessCategoryTransfer(company, '2'), { status: 409 });
  assert.throws(() => planBusinessCategoryTransfer(company, ''), { status: 400 });
});