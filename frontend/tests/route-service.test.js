const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadModule(file, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const code = babel.transformSync(source, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs'), require.resolve('@babel/plugin-transform-react-jsx')] }).code;
  const moduleUnderTest = { exports: {} };
  vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, require: (name) => dependencies[name], process: { env: {} }, AbortController, setTimeout, clearTimeout, __DEV__: false });
  return moduleUnderTest.exports;
}

const location = loadModule('../utils/businessLocation.js');
const { getEstimatedRoutePreview, getRoutePreview, getRoutingServiceUrl, hasRouteSharingConsent, acceptRouteSharing } = loadModule('../services/routeService.js', { '../utils/businessLocation': location });
const origin = { latitude: 0, longitude: 0 };
const destination = { latitude: 1, longitude: 2 };

test('route preview requests a real mode and reads GeoJSON distance and duration', async () => {
  let requestUrl;
  const result = await getRoutePreview(origin, destination, 'bicycling', {
    baseUrl: 'https://routing.example',
    fetchImpl: async (url) => {
      requestUrl = url;
      return { ok: true, json: async () => ({ code: 'Ok', routes: [{ distance: 1250, duration: 300, geometry: { type: 'LineString', coordinates: [[0, 0], [2, 1]] } }] }) };
    },
  });
  const request = JSON.parse(new URL(requestUrl).searchParams.get('json'));
  assert.equal(request.costing, 'bicycle');
  assert.equal(result.distanceMeters, 1250);
  assert.equal(result.durationSeconds, 300);
  assert.equal(result.coordinates[1].latitude, 1);
  assert.equal(result.coordinates[1].longitude, 2);
});

test('route preview falls back to a local estimate for every travel mode', () => {
  const nearbyOrigin = { latitude: 32.7555, longitude: -97.3308 };
  const nearbyDestination = { latitude: 32.7557, longitude: -97.3309 };
  for (const mode of ['driving', 'bicycling', 'walking', 'transit']) {
    const estimate = getEstimatedRoutePreview(nearbyOrigin, nearbyDestination, mode);
    assert.equal(estimate.estimated, true);
    assert.equal(estimate.source, 'local');
    assert.equal(estimate.coordinates.length, 2);
    assert.ok(estimate.distanceMeters > 0);
    assert.ok(estimate.durationSeconds > 0);
  }
  assert.throws(() => getEstimatedRoutePreview(null, nearbyDestination, 'walking'), { code: 'INVALID_ROUTE' });
  assert.throws(() => getEstimatedRoutePreview(nearbyOrigin, nearbyDestination, 'flying'), { code: 'INVALID_ROUTE' });
});

test('route preview refuses missing positions, unavailable routing and no-route responses', async () => {
  await assert.rejects(getRoutePreview(null, destination, 'walking'), { code: 'INVALID_ROUTE' });
  await assert.rejects(getRoutePreview(origin, destination, 'walking'), { code: 'ROUTING_UNAVAILABLE' });
  await assert.rejects(getRoutePreview(origin, destination, 'transit', { baseUrl: 'https://routing.example', fetchImpl: async () => ({ ok: false, json: async () => ({ code: 'NoRoute', routes: [] }) }) }), { code: 'NO_ROUTE' });
  await assert.rejects(getRoutePreview(origin, destination, 'driving', { baseUrl: 'https://routing.example', fetchImpl: async () => ({ ok: false, json: async () => ({ code: 'DistanceExceeded' }) }) }), { code: 'DISTANCE_EXCEEDED' });
});

test('route sharing requires session consent and no service is assumed in release', () => {
  assert.equal(getRoutingServiceUrl(), null);
  assert.equal(hasRouteSharingConsent(), false);
  acceptRouteSharing();
  assert.equal(hasRouteSharingConsent(), true);
});

test('route requests are aborted when superseded', async () => {
  const controller = new AbortController();
  let upstreamSignal;
  const request = getRoutePreview(origin, destination, 'walking', {
    baseUrl: 'https://routing.example',
    signal: controller.signal,
    fetchImpl: (url, options) => {
      upstreamSignal = options.signal;
      return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    },
  });
  controller.abort();
  await assert.rejects(request, /aborted/);
  assert.equal(upstreamSignal.aborted, true);
});

test('native map uses stable identities and remounts when its child structure changes', () => {
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useEffect: () => {},
    useMemo: (callback) => callback(),
    useRef: () => ({ current: null }),
    useState: () => [null, () => {}],
  };
  const map = loadModule('../components/MarketplaceMapView.native.js', {
    react,
    'react-native': { Platform: { OS: 'ios' }, StyleSheet: { create: (styles) => styles }, Text: 'Text', View: 'View' },
    'react-native-maps': { __esModule: true, default: 'MapView', Marker: 'Marker', Callout: 'Callout', Polyline: 'Polyline' },
    'react-native-webview': { WebView: 'WebView' },
    '../constants/designTokens': { GOON_DESIGN_TOKENS: { color: { brand: '#8B2FC9' } } },
    '../env': { API_URL: 'https://api.example' },
    '../utils/profileUtils': { resolveAvatarUri: (logo) => logo || '' },
    './BusinessLogo': { __esModule: true, default: 'BusinessLogo' },
  }).default;
  const props = { region: { latitude: 0, longitude: 0, latitudeDelta: 1 }, listings: [{ _id: 'company', title: 'Business', coordinates: origin }] };
  const initial = map(props);
  const same = map({ ...props, listings: [...props.listings] });
  const withViewer = map({ ...props, viewerCoordinates: destination });
  const withRoute = map({ ...props, viewerCoordinates: destination, routeCoordinates: [origin, destination] });
  assert.equal(initial.props.key, same.props.key);
  assert.notEqual(initial.props.key, withViewer.props.key);
  assert.notEqual(withViewer.props.key, withRoute.props.key);
  assert.equal(withRoute.children[0].props.key, 'route');
  assert.equal(withRoute.children[0].props.strokeColor, '#8B2FC9');
  assert.equal(withRoute.children[1].props.key, 'viewer');
  assert.equal(withRoute.children[2][0].props.key, 'listing:company');

  const branded = map({ ...props, showBusinessIdentity: true, listings: [{ ...props.listings[0], logo: '/uploads/logo.jpg' }] });
  const marker = branded.children[2][0];
  assert.notEqual(branded.props.key, initial.props.key);
  assert.equal(marker.children[0].children[0].type, 'BusinessLogo');
  assert.equal(marker.children[0].children[0].props.logo, '/uploads/logo.jpg');
  assert.equal(marker.children[1].children[0].children[0].type, 'BusinessLogo');
});

test('business logos remain circular at every displayed size', () => {
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (initial) => [initial, () => {}],
  };
  const BusinessLogo = loadModule('../components/BusinessLogo.js', {
    react,
    'react-native': { StyleSheet: { create: (styles) => styles }, Image: 'Image', Text: 'Text', View: 'View' },
    '../env': { API_URL: 'https://api.example' },
    '../utils/profileUtils': { resolveAvatarUri: (logo) => logo || '' },
  }).default;
  for (const size of [32, 36, 48]) {
    const logo = BusinessLogo({ logo: '/logo.jpg', name: 'Business', size });
    assert.equal(logo.props.style[1].borderRadius, size / 2);
    assert.equal(logo.props.style[0].overflow, 'hidden');
    assert.equal(logo.children[0].props.resizeMode, 'cover');
  }
});