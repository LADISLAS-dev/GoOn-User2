const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/marketplaceDemoListings.js'), 'utf8');
const code = babel.transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
}).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, Date });
const { getDemoMarketplaceListings } = moduleUnderTest.exports;

test('provides clearly marked demo listings for every marketplace category', () => {
  const listings = getDemoMarketplaceListings();
  assert.equal(listings.length, 9);
  assert.ok(listings.every((listing) => listing.testOnly));
  for (const type of ['property', 'vehicle', 'job', 'service', 'item']) {
    assert.ok(listings.some((listing) => listing.listingType === type));
  }
});

test('property and vehicle demos distinguish sales from rentals', () => {
  for (const [type, field] of [['property', 'propertyTransaction'], ['vehicle', 'vehicleTransaction']]) {
    const listings = getDemoMarketplaceListings({ listingType: type });
    assert.ok(listings.some((listing) => listing[field] === 'sale'));
    assert.ok(listings.some((listing) => listing[field] === 'rent' && listing.rentalPeriod));
    assert.ok(getDemoMarketplaceListings({ listingType: type, transaction: 'sale' }).every((listing) => listing[field] === 'sale'));
    assert.ok(getDemoMarketplaceListings({ listingType: type, transaction: 'rent' }).every((listing) => listing[field] === 'rent'));
  }
});

test('filters demo listings by type, search, language, and limit', () => {
  for (const type of ['property', 'vehicle', 'job', 'service', 'item']) {
    const filtered = getDemoMarketplaceListings({ listingType: type });
    assert.ok(filtered.length > 0);
    assert.ok(filtered.every((listing) => listing.listingType === type));
  }
  assert.equal(getDemoMarketplaceListings({ listingType: 'unknown' }).length, 0);
  assert.equal(getDemoMarketplaceListings({ query: 'React Native' }).length, 1);
  assert.equal(getDemoMarketplaceListings({ listingType: 'vehicle', query: 'apartment' }).length, 0);
  assert.equal(getDemoMarketplaceListings({ query: 'apartment', isFrench: false })[0].title, 'Two-bedroom apartment');
  assert.match(getDemoMarketplaceListings({ isFrench: false })[0].description, /Test listing/);
  assert.equal(getDemoMarketplaceListings({ limit: 2 }).length, 2);
});
test('demo listings expire after a reasonable time window', () => {
  const startedAt = Date.UTC(2026, 11, 1, 10, 0, 0);
  const day = 24 * 60 * 60 * 1000;
  const within = getDemoMarketplaceListings({ startedAt, now: startedAt + (5 * day) });
  assert.equal(within.length, 9);
  assert.equal(within[0].publishedAt, new Date(startedAt).toISOString());
  assert.equal(getDemoMarketplaceListings({ startedAt, now: startedAt + (13 * day) }).length, 9);
  assert.equal(getDemoMarketplaceListings({ startedAt, now: startedAt + (14 * day) }).length, 0);
  assert.equal(getDemoMarketplaceListings({ startedAt, now: startedAt + (60 * day) }).length, 0);
});
