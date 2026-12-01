const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_COMPANY_SERVICE_DRAFTS,
  normalizeCompanyServiceDrafts,
} = require('../services/companyServiceDraftService');

test('company service drafts retain reviewed category labels and discard pricing fields', () => {
  assert.deepEqual(normalizeCompanyServiceDrafts(JSON.stringify([
    { name: '  Menu du jour ', description: ' Cuisine familiale ', category: 'Plats', price: 99, currency: 'USD' },
  ])), [
    { name: 'Menu du jour', description: 'Cuisine familiale', category: 'Plats' },
  ]);
});

test('company service drafts reject invalid names and excessive lists', () => {
  assert.throws(() => normalizeCompanyServiceDrafts([{ name: ' ' }]), { status: 400 });
  assert.throws(() => normalizeCompanyServiceDrafts(
    Array.from({ length: MAX_COMPANY_SERVICE_DRAFTS + 1 }, (_, index) => ({ name: `Service ${index}` }))
  ), { status: 400 });
});