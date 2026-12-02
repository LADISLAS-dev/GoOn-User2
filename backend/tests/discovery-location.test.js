const test = require('node:test');
const assert = require('node:assert/strict');
const { createDiscoveryLocationService } = require('../services/discoveryLocationService');

test('manual location lookup validates input before contacting a provider', async () => {
  const service = createDiscoveryLocationService({ fetchImpl: () => { throw new Error('Must not call provider'); } });
  for (const address of ['', 'ab', null, {}, 'a'.repeat(241)]) {
    await assert.rejects(service.search(address), { status: 400 });
  }
});

test('location lookup returns bounded valid choices without saving user data', async () => {
  let requestUrl;
  const service = createDiscoveryLocationService({ fetchImpl: async (url) => {
    requestUrl = url;
    return { ok: true, json: async () => [
      { lat: '32.7587', lon: '-97.1589', display_name: 'Sunridge Circle, Fort Worth', address: { city: 'Fort Worth', state: 'Texas', country: 'United States' } },
      { lat: '91', lon: '-97', display_name: 'Invalid' },
      { lat: null, lon: null },
    ] };
  } });
  const result = await service.search(' 9012 Sunridge Cir, Fort Worth, TX 76120 ');
  assert.equal(requestUrl.searchParams.get('q'), '9012 Sunridge Cir, Fort Worth, TX 76120');
  assert.equal(result.length, 1);
  assert.equal(result[0].city, 'Fort Worth');
  assert.equal(result[0].latitude, 32.7587);
  assert.equal(result[0].source, 'manual');
});

test('lookup limits provider requests and reports provider failures', async () => {
  const service = createDiscoveryLocationService({ now: () => 1000, fetchImpl: async () => ({ ok: false }) });
  await assert.rejects(service.search('Fort Worth'), { status: 503 });
  await assert.rejects(service.search('Dallas'), { status: 429 });
});

test('US postal addresses use Census and deduplicate alternate street spellings', async () => {
  let requestUrl;
  const match = { matchedAddress: '9012 SUNRIDGE CIR, FORT WORTH, TX, 76120', coordinates: { x: -97.1589, y: 32.7587 }, addressComponents: { city: 'FORT WORTH', state: 'TX' }, geographies: { States: [{ NAME: 'Texas' }] } };
  const service = createDiscoveryLocationService({ fetchImpl: async (url) => {
    requestUrl = url;
    return { ok: true, json: async () => ({ result: { addressMatches: [match, match] } }) };
  } });
  const results = await service.search('9012 Sunridge Cir, Fort Worth, TX 76120');
  assert.equal(requestUrl.hostname, 'geocoding.geo.census.gov');
  assert.equal(results.length, 1);
  assert.equal(results[0].state, 'Texas');
  assert.equal(results[0].country, 'United States');
});