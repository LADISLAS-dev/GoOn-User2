const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadAddressHelpers(location, alert) {
  const modules = {
    'expo-location': location,
    'react-native': { Platform: { OS: 'ios' }, Alert: { alert } },
    './businessLocation': {
      getBusinessCoordinates(value) {
        if (!Number.isFinite(value?.latitude) || !Number.isFinite(value?.longitude)
          || Math.abs(value.latitude) > 90 || Math.abs(value.longitude) > 180) return null;
        return { latitude: value.latitude, longitude: value.longitude };
      },
    },
  };
  const source = fs.readFileSync(path.join(__dirname, '../utils/companyAddress.js'), 'utf8');
  const compiled = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
  }).code;
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports, require: (name) => modules[name] });
  return module.exports;
}

test('confirmed address returns its coordinates and formatted address', async () => {
  const { confirmCompanyAddress: confirmAddress } = loadAddressHelpers({
    geocodeAsync: async () => [{ latitude: 0, longitude: -95.3 }],
    reverseGeocodeAsync: async () => [{ streetNumber: '12', street: 'Main St', city: 'Houston', region: 'TX', postalCode: '77001', country: 'USA' }],
  }, (title, message, buttons) => buttons[1].onPress());
  const result = await confirmAddress('12 Main St, Houston, TX', false);
  assert.equal(result.latitude, 0);
  assert.equal(result.longitude, -95.3);
  assert.equal(result.address, '12 Main St, Houston, TX, 77001, USA');
  assert.equal(result.city, 'Houston');
  assert.equal(result.state, 'TX');
  assert.equal(result.country, 'USA');
});

test('incomplete and ambiguous results cannot be confirmed', async () => {
  const { confirmCompanyAddress: noStreetNumber } = loadAddressHelpers({
    geocodeAsync: async () => [{ latitude: 29, longitude: -95 }],
    reverseGeocodeAsync: async () => [{ street: 'Main St', city: 'Houston' }],
  }, () => assert.fail('must not ask for confirmation'));
  await assert.rejects(noStreetNumber('Main St, Houston', false), /Address not found/);

  const { confirmCompanyAddress: ambiguous } = loadAddressHelpers({
    geocodeAsync: async () => [{ latitude: 29, longitude: -95 }, { latitude: 30, longitude: -96 }],
  }, () => assert.fail('must not ask for confirmation'));
  await assert.rejects(ambiguous('Main St', false), /Address not found/);
});

test('cancelled address confirmation returns no coordinates', async () => {
  const { confirmCompanyAddress: confirmAddress } = loadAddressHelpers({
    geocodeAsync: async () => [{ latitude: 29, longitude: -95 }],
    reverseGeocodeAsync: async () => [{ name: '12 Main St', street: 'Main St', city: 'Houston' }],
  }, (title, message, buttons) => buttons[0].onPress());
  assert.equal(await confirmAddress('12 Main St, Houston', false), null);
});

test('saving an unlocated address requests confirmation and returns its coordinates', async () => {
  let searches = 0;
  const { prepareCompanyAddressForSave } = loadAddressHelpers({
    geocodeAsync: async () => { searches += 1; return [{ latitude: 29, longitude: -95 }]; },
    reverseGeocodeAsync: async () => [{ streetNumber: '12', street: 'Main St', city: 'Houston', region: 'TX' }],
  }, (title, message, buttons) => buttons[1].onPress());
  const result = await prepareCompanyAddressForSave({ address: '12 Main St, Houston', previousAddress: '12 Main St, Houston', existingCoordinates: {}, isFrench: false });
  assert.equal(searches, 1);
  assert.equal(result.address, '12 Main St, Houston, TX');
  assert.equal(result.coordinates.latitude, 29);
});

test('saving existing verified coordinates avoids another lookup and cancellation prevents saving', async () => {
  let searches = 0;
  const { prepareCompanyAddressForSave } = loadAddressHelpers({
    geocodeAsync: async () => { searches += 1; return [{ latitude: 29, longitude: -95 }]; },
    reverseGeocodeAsync: async () => [{ streetNumber: '12', street: 'Main St', city: 'Houston' }],
  }, (title, message, buttons) => buttons[0].onPress());
  const existing = await prepareCompanyAddressForSave({ address: '12 Main St', previousAddress: '12 Main St', existingCoordinates: { latitude: 0, longitude: 0 } });
  assert.equal(existing.address, '12 Main St');
  assert.equal(searches, 0);
  assert.equal(await prepareCompanyAddressForSave({ address: '12 Main St', previousAddress: '', isFrench: false }), null);
  assert.equal(searches, 1);
});