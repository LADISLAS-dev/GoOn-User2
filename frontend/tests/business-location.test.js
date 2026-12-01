const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/businessLocation.js'), 'utf8');
const compiled = babel.transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
}).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(compiled, { module: moduleUnderTest, exports: moduleUnderTest.exports });
const { getBusinessCoordinates, getBusinessMapRegion, getBusinessMapsUrl, getBusinessDirectionsUrl, getDistanceKm, shouldUpdateViewerPosition } = moduleUnderTest.exports;

test('valid coordinates including zero open the exact position', () => {
  const company = { latitude: 0, longitude: -95.3, location: 'Old address' };
  assert.equal(getBusinessCoordinates(company).latitude, 0);
  assert.equal(getBusinessMapsUrl(company, 'ios'), 'https://maps.apple.com/?q=0%2C-95.3');
});

test('missing or invalid coordinates never create a fake marker', () => {
  for (const company of [{ latitude: null, longitude: null }, { latitude: 91, longitude: 0 }, { latitude: '0', longitude: '0' }]) {
    assert.equal(getBusinessCoordinates(company), null);
  }
});

test('an unverified address is encoded as a search and an empty address has no link', () => {
  assert.equal(getBusinessMapsUrl({ location: '9012 Sunridge cr, Houston' }, 'android'), 'https://www.google.com/maps/search/?api=1&query=9012%20Sunridge%20cr%2C%20Houston');
  assert.equal(getBusinessMapsUrl({ location: '  ' }, 'ios'), null);
});

test('map uses a midpoint spanning the verified business and viewer', () => {
  const business = { latitude: 48, longitude: 2 };
  const viewer = { latitude: 29, longitude: -95 };
  const region = getBusinessMapRegion(business, viewer);
  assert.equal(region.latitude, 38.5);
  assert.equal(region.longitude, -46.5);
  assert.ok(region.latitudeDelta >= 28.5);
  assert.ok(region.longitudeDelta >= 145);
  assert.equal(getBusinessMapRegion(null, viewer).latitude, 29);
  assert.equal(getBusinessMapRegion(null, null).latitudeDelta, 120);
  assert.equal(getBusinessMapRegion(null, { latitude: null, longitude: null }).longitudeDelta, 180);
});

test('distance is measured between valid positions, including zero and antipodes', () => {
  assert.equal(getDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0 }), 0);
  assert.ok(Math.abs(getDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }) - 111.2) < 0.2);
  assert.ok(Number.isFinite(getDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 180 })));
  assert.equal(getDistanceKm({ latitude: null, longitude: null }, { latitude: 0, longitude: 0 }), null);
  assert.equal(getDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 91, longitude: 0 }), null);
});

test('directions use a verified destination and the selected travel mode', () => {
  for (const mode of ['driving', 'bicycling', 'walking', 'transit']) {
    assert.equal(getBusinessDirectionsUrl({ latitude: 0, longitude: -95.3 }, mode), `https://www.google.com/maps/dir/?api=1&destination=0%2C-95.3&travelmode=${mode}`);
  }
  assert.equal(getBusinessDirectionsUrl({ latitude: null, longitude: null, location: '12 Main St' }, 'walking'), null);
  assert.equal(getBusinessDirectionsUrl({ latitude: 0, longitude: 0 }, 'flying'), null);
});

test('viewer position updates only for valid accurate fixes and meaningful movement', () => {
  const origin = { latitude: 0, longitude: 0 };
  assert.equal(shouldUpdateViewerPosition(null, origin), true);
  assert.equal(shouldUpdateViewerPosition(origin, { latitude: 0, longitude: 0.0001, accuracy: 10 }), false);
  assert.equal(shouldUpdateViewerPosition(origin, { latitude: 0, longitude: 0.001, accuracy: 10 }), true);
  assert.equal(shouldUpdateViewerPosition(origin, { latitude: 0, longitude: 0.001, accuracy: 200 }), false);
  assert.equal(shouldUpdateViewerPosition(origin, { latitude: null, longitude: 0 }), false);
});