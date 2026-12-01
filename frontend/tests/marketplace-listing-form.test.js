const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/marketplaceListingForm.js'), 'utf8');
const code = babel.transformSync(source, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports });
const { validateMarketplaceListingForm, updateMarketplaceLocation, formatMarketplaceLocation } = moduleUnderTest.exports;
const base = { title: 'Desk', category: 'Furniture', listingType: 'item', currency: 'USD', price: '', latitude: '', longitude: '', image: '' };

test('listing form preserves valid price and coordinates', () => {
  const result = validateMarketplaceListingForm({ ...base, price: '12,50', latitude: '0', longitude: '-4', image: 'https://example.com/image.jpg' }, false);
  assert.equal(result.priceMinor, 1250);
  assert.equal(result.coordinates.latitude, 0);
  assert.equal(result.coordinates.longitude, -4);
  assert.equal(result.image, 'https://example.com/image.jpg');
});

test('listing form preserves all existing images and limits the total', () => {
  const images = ['https://example.com/one.jpg', 'https://example.com/two.jpg'];
  const result = validateMarketplaceListingForm({ ...base, images }, false);
  assert.deepEqual(Array.from(result.images), images);
  assert.equal(validateMarketplaceListingForm({ ...base, images: Array.from({ length: 11 }, (_, index) => `https://example.com/${index}.jpg`) }, false).error, 'Add up to 10 photos.');
  assert.ok(validateMarketplaceListingForm({ ...base, images: ['javascript:alert(1)'] }, false).error);
});

test('editing the address clears previously confirmed coordinates', () => {
  const updated = updateMarketplaceLocation({ ...base, latitude: '14', longitude: '-17' }, 'New city');
  assert.equal(updated.location, 'New city');
  assert.equal(updated.latitude, '');
  assert.equal(updated.longitude, '');
});

test('location formatting handles missing address fields', () => {
  assert.equal(formatMarketplaceLocation({ streetNumber: '10', street: 'Main St', city: 'Dakar', country: 'Senegal' }), '10 Main St, Dakar, Senegal');
  assert.equal(formatMarketplaceLocation({ city: 'Dakar' }), 'Dakar');
  assert.equal(formatMarketplaceLocation(null), '');
});

test('listing form rejects missing required fields, invalid prices and incomplete coordinates', () => {
  for (const changes of [{ title: '' }, { category: '' }, { listingType: '' }, { price: 'abc' }, { price: '-1' }, { price: '1000000001' }, { currency: 'US' }, { latitude: '2' }, { latitude: '91', longitude: '4' }, { image: 'javascript:alert(1)' }]) {
    assert.ok(validateMarketplaceListingForm({ ...base, ...changes }, false).error);
  }
});