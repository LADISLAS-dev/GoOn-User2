const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadComponent(file, modules, exportName = 'default', globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const code = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs'), require.resolve('@babel/plugin-transform-react-jsx')],
  }).code;
  const moduleUnderTest = { exports: {} };
  vm.runInNewContext(code, {
    module: moduleUnderTest,
    exports: moduleUnderTest.exports,
    require: (name) => {
      assert.ok(name in modules, `Missing test module: ${name}`);
      return modules[name];
    },
    console,
    clearTimeout,
    ...globals,
  });
  return moduleUnderTest.exports[exportName];
}

function createModules() {
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useCallback: (callback) => callback,
    useMemo: (callback) => callback(),
    useRef: (value) => ({ current: value }),
    useEffect: () => {},
  };
  return {
    react,
    'react-native': {
      ...Object.fromEntries(['ActivityIndicator', 'FlatList', 'Pressable', 'SafeAreaView', 'ScrollView', 'Text', 'TextInput', 'View', 'Image'].map((name) => [name, name])),
      Platform: { OS: 'ios' },
      StyleSheet: { create: (styles) => styles },
    },
    'expo-location': {},
    'react-native-reanimated': {
      __esModule: true,
      default: { View: 'NativeAnimatedView' },
      cancelAnimation: () => {},
      withDecay: (config, callback) => { callback(true); return config.velocity; },
      useAnimatedStyle: (callback) => callback,
      scrollTo: () => {},
      useAnimatedRef: () => ({ current: null }),
      useSharedValue: (value) => ({ value }),
      useFrameCallback: () => {},
      useAnimatedScrollHandler: (handlers) => handlers,
    },
    'react-native-gesture-handler': { GestureDetector: 'GestureDetector', Gesture: { Pan: () => {
      const gesture = { handlers: {} };
      for (const method of ['enabled', 'activeOffsetX', 'failOffsetY', 'onTouchesDown', 'onTouchesUp', 'onTouchesCancelled', 'onStart', 'onUpdate', 'onEnd', 'onFinalize']) {
        gesture[method] = (value) => { gesture.handlers[method] = value; return gesture; };
      }
      return gesture;
    } } },
    'expo-status-bar': { StatusBar: 'StatusBar' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'lucide-react-native': Object.fromEntries(['ArrowLeft', 'ArrowRight', 'Compass', 'List', 'LocateFixed', 'Map', 'MapPin', 'RotateCcw', 'Search', 'Shapes', 'X', 'Navigation2', 'Pause', 'Play'].map((name) => [name, name])),
    '../context/LanguageContext': { useLanguage: () => ({ activeLanguage: 'en' }) },
    '../hooks/useBusinessTypes': { useBusinessTypes: () => [] },
    '../services/api': { getRecommendedBusinesses: async () => [], subscribeOfflineApiCache: () => () => {} },
    '../services/firebase': { auth: { currentUser: null } },
    '../components/MarketplaceMapView': { __esModule: true, default: 'MarketplaceMapView' },
    '../components/BusinessLogo': { __esModule: true, default: 'BusinessLogo' },
    '../components/UserLocationSelector': { __esModule: true, default: 'UserLocationSelector' },
    '../components/BusinessDiscoveryHomeSection': { __esModule: true, default: 'BusinessDiscoveryHomeSection' },
    '../components/BannerDetailsContent': { __esModule: true, default: 'BannerDetailsContent' },
    './UserLocationSelector': { __esModule: true, default: 'UserLocationSelector' },
    './FollowedBusinessStrip': { __esModule: true, default: 'FollowedBusinessStrip' },
    './BusinessDiscoveryFeed': { __esModule: true, default: 'BusinessDiscoveryFeed' },
    './PromotionCard': { __esModule: true, default: 'PromotionCard', PROMOTION_CARD_WIDTH: 300, PROMOTION_CARD_HEIGHT: 128 },
    './BusinessLogo': { __esModule: true, default: 'BusinessLogo' },
    '../context/UserContext': { useUser: () => ({ isGuest: true, user: null }) },
    '../context/DiscoveryLocationContext': { useDiscoveryLocation: () => ({ location: null, ready: true, selectLocation: async () => {} }) },
    '../utils/discoveryLocation': { resolveDeviceDiscoveryLocation: async () => ({ latitude: 32.7, longitude: -97.1, city: 'Fort Worth', state: 'Texas', country: 'United States', source: 'gps' }) },
    '../context/ThemeContext': { useTheme: () => ({ isDark: false, colors: { pink: '#8B2FC9', tint: '#EADCFB', tintText: '#5B1C8A' } }) },
    '../constants/designTokens': { GOON_DESIGN_TOKENS: { color: { light: { background: '#F6F5F7', surface: '#FFFFFF', surfaceRaised: '#F0EEF2', border: '#E3E0E7', text: '#19171D', textMuted: '#68636F' }, dark: { background: '#100D13', surface: '#19151D', surfaceRaised: '#242029', border: '#302B35', text: '#F8F5F7', textMuted: '#A8A1AA' } } } },
    '../env': { API_URL: 'https://api.example' },
    '../utils/profileUtils': { resolveAvatarUri: (value) => value },
    '../utils/featuredCompaniesCache': {
      getCachedFeaturedLogoUri: () => '',
      loadFeaturedLogoCache: async () => ({}),
      subscribeFeaturedLogoCache: () => () => {},
    },
  };
}

function findElement(node, predicate) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findElement(child, predicate);
      if (match) return match;
    }
  } else if (node && typeof node === 'object') {
    if (predicate(node)) return node;
    return findElement(node.children, predicate);
  }
  return null;
}

test('discovery keeps an empty map interactive when a center is available', () => {
  const modules = createModules();
  modules['@react-navigation/native'] = {
    useNavigation: () => ({}),
    useRoute: () => ({ params: { initialView: 'map', latitude: 32.7, longitude: -97.1 } }),
  };
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  const tree = Screen();
  const map = findElement(tree, (node) => node.type === 'MarketplaceMapView');
  assert.ok(map);
  assert.equal(map.props.listings.length, 0);
  assert.equal(typeof map.props.onRegionChange, 'function');
  assert.equal(map.props.region.latitude, 32.7);
});

test('discovery renders its location fallback without an undefined MapPin', () => {
  const modules = createModules();
  modules['@react-navigation/native'] = {
    useNavigation: () => ({}),
    useRoute: () => ({ params: { initialView: 'map' } }),
  };
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  assert.ok(findElement(Screen(), (node) => node.type === 'MapPin'));
});

test('category filters have a bounded non-growing row on native screens', () => {
  const modules = createModules();
  modules['@react-navigation/native'] = { useNavigation: () => ({}), useRoute: () => ({ params: { initialSection: 'nearby' } }) };
  modules['../hooks/useBusinessTypes'].useBusinessTypes = () => [{ id: '2', label: 'Food & Restaurant' }];
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  const row = findElement(Screen(), (node) => node.type === 'ScrollView' && node.props.horizontal);
  assert.equal(row.props.style.flexGrow, 0);
  assert.equal(row.props.style.flexShrink, 0);
  assert.ok(row.props.style.height <= 64);
  assert.equal(row.props.contentContainerStyle.alignItems, 'center');
});

for (const isDark of [true, false]) {
  test(`discovery matches the status bar to the selected theme (${isDark})`, () => {
    const modules = createModules();
    modules['../context/ThemeContext'].useTheme = () => ({ isDark, colors: { pink: '#8B2FC9', tint: '#EADCFB', tintText: '#5B1C8A' } });
    modules['@react-navigation/native'] = { useNavigation: () => ({}), useRoute: () => ({ params: { initialSection: 'nearby' } }) };
    const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
    const tree = Screen();
    assert.equal(findElement(tree, (node) => node.type === 'StatusBar').props.style, isDark ? 'light' : 'dark');
    const listControl = findElement(tree, (node) => node.props.label === 'List view');
    assert.ok(listControl);
    assert.equal(listControl.props.style[0].width, 44);
    assert.equal(listControl.props.style[0].height, 44);
  });
}

test('home trending action opens the trending list rather than nearby', () => {
  const modules = createModules();
  const HomeSection = loadComponent('components/BusinessDiscoveryHomeSection.js', modules);
  let received;
  const tree = HomeSection({ onOpenDiscovery: (params) => { received = params; } });
  const trending = findElement(tree, (node) => node.props.title === 'Trending');
  assert.ok(trending);
  trending.props.onAction();
  assert.equal(received.initialView, 'list');
  assert.equal(received.initialSection, 'trending');
});

test('web discovery renders an empty map but preserves the existing static fallback', () => {
  const modules = createModules();
  modules['react-native-web'] = { createElement: modules.react.createElement };
  modules['../constants/designTokens'] = { GOON_DESIGN_TOKENS: { color: { brand: '#176B55' } } };
  const Map = loadComponent('components/MarketplaceMapView.web.js', modules);
  const region = { latitude: 32.7, longitude: -97.1, latitudeDelta: 0.18, longitudeDelta: 0.18 };
  const interactive = Map({ region, onRegionChange: () => {} });
  assert.equal(interactive.type, 'iframe');
  const script = interactive.props.srcDoc.split('<script>')[1].split('</script>')[0];
  assert.doesNotThrow(() => new vm.Script(script));
  assert.match(script, /map\.fitBounds/);
  assert.equal(Map({ region }).type, 'View');
});

for (const authenticated of [true, false]) {
  test(`category searches record interest only for authenticated users (${authenticated})`, () => {
    const modules = createModules();
    const calls = [];
    modules['../services/firebase'].auth.currentUser = authenticated ? { uid: 'user-1' } : null;
    modules['../services/api'].recordCategorySearch = (categoryId) => {
      calls.push(categoryId);
      return Promise.resolve();
    };
    modules['../hooks/useBusinessTypes'].useBusinessTypes = () => [{ id: '2', label: 'Restaurant' }];
    modules['@react-navigation/native'] = {
      useNavigation: () => ({}),
      useRoute: () => ({ params: { query: ' Restaurant ' } }),
    };
    const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
    const tree = Screen();
    findElement(tree, (node) => node.type === 'TextInput').props.onSubmitEditing();
    assert.deepEqual(calls, authenticated ? ['2'] : []);
  });
}

test('city searches do not store raw search text or GPS as category interest', () => {
  const modules = createModules();
  modules['../services/firebase'].auth.currentUser = { uid: 'user-1' };
  modules['../services/api'].recordCategorySearch = () => { throw new Error('City searches must not record category interest'); };
  modules['../hooks/useBusinessTypes'].useBusinessTypes = () => [{ id: '2', label: 'Restaurant' }];
  modules['@react-navigation/native'] = {
    useNavigation: () => ({}),
    useRoute: () => ({ params: { query: 'Dallas', latitude: 32.7, longitude: -97.1 } }),
  };
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  findElement(Screen(), (node) => node.type === 'TextInput').props.onSubmitEditing();
});

test('native discovery keeps a stable map and generates valid Android map JavaScript', () => {
  const modules = createModules();
  modules['react-native-maps'] = { __esModule: true, default: 'MapView', Callout: 'Callout', Marker: 'Marker', Polyline: 'Polyline' };
  modules['react-native-webview'] = { WebView: 'WebView' };
  modules['../constants/designTokens'] = { GOON_DESIGN_TOKENS: { color: { brand: '#176B55' } } };
  modules['./BusinessLogo'] = { __esModule: true, default: 'BusinessLogo' };
  const Map = loadComponent('components/MarketplaceMapView.native.js', modules);
  const region = { latitude: 32.7, longitude: -97.1, latitudeDelta: 0.18, longitudeDelta: 0.18 };
  const props = { region, onRegionChange: () => {} };
  const first = Map(props);
  const updated = Map({ ...props, listings: [{ _id: 'company-1', coordinates: { latitude: 32.7, longitude: -97.1 } }] });
  assert.equal(first.props.key, updated.props.key);
  modules['react-native'].Platform.OS = 'android';
  const android = Map(props);
  assert.equal(android.type, 'WebView');
  const script = android.props.source.html.split('<script>')[1].split('</script>')[0];
  assert.doesNotThrow(() => new vm.Script(script));
});

test('web discovery updates markers without replacing the iframe document', () => {
  const modules = createModules();
  const refs = [];
  let refIndex = 0;
  modules.react.useRef = (initial) => {
    const index = refIndex++;
    if (!refs[index]) refs[index] = { current: initial };
    return refs[index];
  };
  modules['react-native-web'] = { createElement: modules.react.createElement };
  modules['../constants/designTokens'] = { GOON_DESIGN_TOKENS: { color: { brand: '#176B55' } } };
  const Map = loadComponent('components/MarketplaceMapView.web.js', modules);
  const props = { region: { latitude: 32.7, longitude: -97.1, latitudeDelta: 0.18, longitudeDelta: 0.18 }, onRegionChange: () => {} };
  const first = Map(props);
  let message;
  first.props.ref.current = { contentWindow: { postMessage: (value) => { message = JSON.parse(value); } } };
  refIndex = 0;
  const updated = Map({ ...props, region: { ...props.region, latitude: 33 }, listings: [{ _id: 'company-1', title: 'Shop', coordinates: { latitude: 33, longitude: -97.1 } }] });
  assert.equal(updated.props.srcDoc, first.props.srcDoc);
  updated.props.onLoad();
  assert.equal(message.type, 'discovery-data');
  assert.equal(message.points[0].id, 'company-1');
  assert.equal(message.points[0].latitude, 33);
});

test('manual locations validate coordinates including zero without coercing missing values', () => {
  const normalize = loadComponent('utils/discoveryLocation.js', createModules(), 'normalizeDiscoveryLocation');
  assert.equal(normalize({ latitude: null, longitude: null }), null);
  assert.equal(normalize({ latitude: 91, longitude: 0 }), null);
  assert.equal(normalize({ latitude: 0, longitude: 0, source: 'manual' }).latitude, 0);
});

test('iOS address lookup does not request GPS permission and returns a confirmed location', async () => {
  const modules = createModules();
  modules['expo-location'] = {
    geocodeAsync: async (address) => {
      assert.equal(address, '9012 Sunridge Cir, Fort Worth, TX 76120');
      return [{ latitude: 32.7587, longitude: -97.1589 }, { latitude: null, longitude: null }];
    },
    reverseGeocodeAsync: async () => [{ streetNumber: '9012', street: 'Sunridge Cir', city: 'Fort Worth', region: 'Texas', postalCode: '76120', country: 'United States' }],
    requestForegroundPermissionsAsync: () => { throw new Error('Manual address entry must not request GPS permission'); },
  };
  const search = loadComponent('utils/discoveryLocation.js', modules, 'geocodeNativeDiscoveryAddress');
  const results = await search(' 9012 Sunridge Cir, Fort Worth, TX 76120 ');
  assert.equal(results.length, 1);
  assert.equal(results[0].source, 'manual');
  assert.equal(results[0].city, 'Fort Worth');
  assert.match(results[0].label, /9012/);
});

test('the location selector remains in discovery but is not displayed on home', () => {
  const modules = createModules();
  modules['@react-navigation/native'] = { useNavigation: () => ({}), useRoute: () => ({ params: {} }) };
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  const Home = loadComponent('components/BusinessDiscoveryHomeSection.js', modules);
  assert.ok(findElement(Screen(), (node) => node.type === 'UserLocationSelector'));
  assert.equal(findElement(Home({}), (node) => node.type === 'UserLocationSelector'), null);
});

test('location preference saves only manual choices and removes them when switching to GPS', async () => {
  const modules = createModules();
  const stored = new Map();
  const writes = [];
  modules.react.createContext = () => ({ Provider: 'LocationProvider' });
  modules['@react-native-async-storage/async-storage'] = {
    getItem: async (key) => stored.get(key) || null,
    setItem: async (key, value) => { writes.push(JSON.parse(value)); stored.set(key, value); },
    removeItem: async (key) => { stored.delete(key); },
  };
  modules['../utils/discoveryLocation'].normalizeDiscoveryLocation = loadComponent('utils/discoveryLocation.js', modules, 'normalizeDiscoveryLocation');
  const Provider = loadComponent('context/DiscoveryLocationContext.js', modules, 'DiscoveryLocationProvider');
  const context = Provider({}).props.value;
  await context.selectLocation({ latitude: 32.7587, longitude: -97.1589, label: 'Fort Worth', source: 'manual' });
  assert.equal(stored.size, 1);
  assert.equal(writes.length, 1);
  await context.selectLocation({ latitude: 32.7, longitude: -97.1, source: 'gps' });
  assert.equal(stored.size, 0);
  assert.equal(writes.length, 1);
  await context.selectLocation({ latitude: 32.7587, longitude: -97.1589, source: 'manual' });
  await context.clearLocation();
  assert.equal(stored.size, 0);
});

for (const source of ['manual', 'gps']) {
  test(`location preference restores only manual locations on startup (${source})`, async () => {
    const modules = createModules();
    const updates = [];
    const effects = [];
    modules.react.createContext = () => ({ Provider: 'LocationProvider' });
    modules.react.useState = (initial) => [initial, (next) => updates.push(next)];
    modules.react.useEffect = (effect) => effects.push(effect);
    modules['@react-native-async-storage/async-storage'] = { getItem: async () => JSON.stringify({ latitude: 32.7587, longitude: -97.1589, label: 'Fort Worth', source }) };
    modules['../utils/discoveryLocation'].normalizeDiscoveryLocation = loadComponent('utils/discoveryLocation.js', modules, 'normalizeDiscoveryLocation');
    const Provider = loadComponent('context/DiscoveryLocationContext.js', modules, 'DiscoveryLocationProvider');
    Provider({});
    effects[0]();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(updates.some((value) => value?.source === 'manual'), source === 'manual');
    assert.ok(updates.includes(true));
  });
}

test('failed location persistence leaves the active location unchanged', async () => {
  const modules = createModules();
  const updates = [];
  modules.react.createContext = () => ({ Provider: 'LocationProvider' });
  modules.react.useState = (initial) => [initial, (next) => updates.push(next)];
  modules['@react-native-async-storage/async-storage'] = { setItem: async () => { throw new Error('Storage unavailable'); } };
  modules['../utils/discoveryLocation'].normalizeDiscoveryLocation = loadComponent('utils/discoveryLocation.js', modules, 'normalizeDiscoveryLocation');
  const Provider = loadComponent('context/DiscoveryLocationContext.js', modules, 'DiscoveryLocationProvider');
  await assert.rejects(Provider({}).props.value.selectLocation({ latitude: 32.7, longitude: -97.1, source: 'manual' }));
  assert.equal(updates.length, 0);
});

test('startup with no saved location does not invalidate an active discovery request', () => {
  const modules = createModules();
  const refs = [];
  const effects = [];
  modules.react.useRef = (initial) => {
    const ref = { current: initial };
    refs.push(ref);
    return ref;
  };
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['@react-navigation/native'] = { useNavigation: () => ({}), useRoute: () => ({ params: {} }) };
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  Screen();
  const requestCounter = refs.at(-1);
  requestCounter.current = 7;
  effects[0]();
  assert.equal(requestCounter.current, 7);
});

test('a delayed GPS request cannot replace a newly selected manual location', async () => {
  const modules = createModules();
  const effects = [];
  const selections = [];
  let resolveGPS;
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['../context/DiscoveryLocationContext'].useDiscoveryLocation = () => ({
    location: { latitude: 32.7587, longitude: -97.1589, label: 'Fort Worth', city: 'Fort Worth', state: 'Texas', country: 'United States', source: 'manual' },
    ready: true,
    selectLocation: async (location) => selections.push(location),
  });
  modules['../utils/discoveryLocation'].resolveDeviceDiscoveryLocation = () => new Promise((resolve) => { resolveGPS = resolve; });
  modules['@react-navigation/native'] = { useNavigation: () => ({}), useRoute: () => ({ params: {} }) };
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  const tree = Screen();
  const request = findElement(tree, (node) => node.props.label === 'Use my location').props.onPress();
  effects[0]();
  resolveGPS({ latitude: 37.7, longitude: -122.4, source: 'gps' });
  await request;
  assert.equal(selections.length, 0);
});

for (const isGuest of [true, false]) {
  test(`followed business strip never sends GPS and does not query guests (${isGuest})`, async () => {
    const modules = createModules();
    const calls = [];
    modules['../context/UserContext'].useUser = () => ({ isGuest, user: { _id: 'user-1' } });
    modules['@react-navigation/native'] = { useFocusEffect: (callback) => callback() };
    modules['../services/api'].discoverCompanies = async (params) => { calls.push(params); return { data: [] }; };
    const Strip = loadComponent('components/FollowedBusinessStrip.js', modules);
    Strip({});
    await Promise.resolve();
    assert.equal(calls.length, isGuest ? 0 : 1);
    if (!isGuest) {
      assert.equal(calls[0].section, 'followed');
      assert.equal('latitude' in calls[0], false);
      assert.equal('city' in calls[0], false);
    }
  });
}

for (const language of ['fr', 'en']) {
  for (const highlightsOnly of [true, false]) {
    test(`discovery shortcut names its destination on Home and retains search on Discover (${language}, home=${highlightsOnly})`, () => {
      const modules = createModules();
      modules['../context/LanguageContext'].useLanguage = () => ({ activeLanguage: language });
      const Component = loadComponent('components/BusinessDiscoveryHomeSection.js', modules);
      const opened = [];
      const tree = Component({ highlightsOnly, onOpenDiscovery: (params) => opened.push(params) });
      const button = tree.children[0];
      const expected = highlightsOnly
        ? (language === 'fr' ? 'Découvrir les entreprises' : 'Discover businesses')
        : (language === 'fr' ? 'Boutique, ville ou catégorie' : 'Business, city, or category');
      assert.equal(button.children[1].children[0], expected);
      assert.equal(button.children[0].type, highlightsOnly ? 'Compass' : 'Search');
      assert.equal(button.children[2].type, 'ArrowRight');
      if (highlightsOnly) assert.equal(button.props.accessibilityLabel, expected);
      button.props.onPress();
      assert.equal(opened[0].initialView, 'list');
      assert.equal(opened[0].query, '');
    });
  }
}

test('global search does not transmit the saved discovery center', () => {
  const modules = createModules();
  const effects = [];
  const calls = [];
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['@react-navigation/native'] = { useNavigation: () => ({}), useRoute: () => ({ params: { query: 'Dallas', latitude: 32.7, longitude: -97.1, city: 'Fort Worth' } }) };
  modules['../services/api'].discoverCompanies = async (params) => { calls.push(params); return { data: [] }; };
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  Screen();
  effects[1]();
  assert.equal(calls[0].section, 'search');
  assert.equal(calls[0].q, 'Dallas');
  assert.equal('latitude' in calls[0], false);
  assert.equal('city' in calls[0], false);
});

for (const section of ['followed', 'remote']) {
  test(`${section} is not presented as a physical nearby map`, () => {
    const modules = createModules();
    const effects = [];
    const calls = [];
    modules.react.useEffect = (effect) => effects.push(effect);
    modules['../context/UserContext'].useUser = () => ({ isGuest: false, user: { _id: 'user-1' } });
    modules['@react-navigation/native'] = { useNavigation: () => ({}), useRoute: () => ({ params: { initialSection: section, initialView: 'map', latitude: 32.7, longitude: -97.1, country: 'United States' } }) };
    modules['../services/api'].discoverCompanies = async (params) => { calls.push(params); return { data: [] }; };
    const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
    const tree = Screen();
    assert.equal(findElement(tree, (node) => node.props.label === 'Map view').props.disabled, true);
    assert.equal(findElement(tree, (node) => node.type === 'MarketplaceMapView'), null);
    effects[1]();
    assert.equal(calls[0].section, section);
    assert.equal('latitude' in calls[0], false);
    if (section === 'remote') assert.equal(calls[0].country, 'United States');
  });
}

test('home keeps nearby results when trends fail and sends the selected radius', async () => {
  const modules = createModules();
  const effects = [];
  const calls = [];
  const updates = [];
  modules.react.useEffect = (effect) => effects.push(effect);
  modules.react.useState = (initial) => {
    const value = initial === null ? { latitude: 32.7, longitude: -97.1, label: 'Private address' }
      : initial === 25 ? 50
        : initial && typeof initial === 'object' && !Array.isArray(initial) ? { city: 'Fort Worth', state: 'Texas', country: 'United States' }
          : initial;
    return [value, (next) => updates.push(next)];
  };
  modules['../services/api'].discoverCompanies = async (params) => {
    calls.push(params);
    if (params.section === 'trending') throw new Error('Unavailable');
    return { data: params.section === 'nearby' ? [{ _id: 'nearby-1' }] : [] };
  };
  const Home = loadComponent('components/BusinessDiscoveryHomeSection.js', modules);
  let zone;
  Home({ onLocationResolved: (value) => { zone = value; } });
  effects[1]();
  effects[2]();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.find((params) => params.section === 'nearby').radiusKm, 50);
  assert.equal('latitude' in calls.find((params) => params.section === 'remote'), false);
  assert.ok(updates.some((value) => Array.isArray(value) && value[0]?._id === 'nearby-1'));
  assert.equal('label' in zone, false);
});

test('Discover opens its overview without fetching a duplicate detail list', () => {
  const modules = createModules();
  const effects = [];
  const calls = [];
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['@react-navigation/native'] = { useNavigation: () => ({}), useRoute: () => ({ params: {} }) };
  modules['../services/api'].discoverCompanies = async (params) => { calls.push(params); return { data: [] }; };
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  const tree = Screen();
  assert.ok(findElement(tree, (node) => node.type === 'BusinessDiscoveryHomeSection'));
  assert.equal(findElement(tree, (node) => node.type === 'FlatList'), null);
  effects[1]();
  assert.equal(calls.length, 0);
});

test('Discover overview opens a detail section and its back action returns to the overview', () => {
  const modules = createModules();
  const state = [];
  const refs = [];
  const effects = [];
  let stateIndex = 0;
  let refIndex = 0;
  modules.react.useState = (initial) => {
    const index = stateIndex++;
    if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
    return [state[index], (next) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
  };
  modules.react.useRef = (initial) => {
    const index = refIndex++;
    if (!(index in refs)) refs[index] = { current: initial };
    return refs[index];
  };
  modules.react.useEffect = (effect) => effects.push(effect);
  let returnedHome = false;
  modules['@react-navigation/native'] = { useNavigation: () => ({ goBack: () => { returnedHome = true; } }), useRoute: () => ({ params: {} }) };
  const calls = [];
  modules['../services/api'].discoverCompanies = async (params) => { calls.push(params); return { data: [] }; };
  const Screen = loadComponent('screens/BusinessDiscoveryScreen.js', modules);
  const render = () => { stateIndex = 0; refIndex = 0; effects.length = 0; return Screen(); };
  const first = render();
  findElement(first, (node) => node.type === 'BusinessDiscoveryHomeSection').props.onOpenDiscovery({ initialSection: 'new', latitude: 32.7, longitude: -97.1, radiusKm: 50 });
  const detail = render();
  assert.equal(findElement(detail, (node) => node.type === 'BusinessDiscoveryHomeSection'), null);
  assert.ok(findElement(detail, (node) => node.type === 'FlatList'));
  effects[1]();
  assert.equal(calls[0].section, 'new');
  findElement(detail, (node) => node.props.label === 'Back').props.onPress();
  assert.ok(findElement(render(), (node) => node.type === 'BusinessDiscoveryHomeSection'));
  assert.equal(returnedHome, false);
});

test('home keeps company circles and search/feed without the other discovery sections', () => {
  const source = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { sourceType: 'module', plugins: ['jsx'] } });
  const traverse = require('@babel/traverse').default;
  const components = new Set();
  traverse(ast, { JSXOpeningElement(node) { if (node.node.name.type === 'JSXIdentifier') components.add(node.node.name.name); } });
  assert.equal(components.has('BusinessDiscoveryHomeSection'), true);
  assert.equal(components.has('BusinessDiscoveryFeed'), false);
  assert.equal(components.has('FeaturedBusinessCarousel'), true);
  let highlightsOnly = false;
  traverse(ast, { JSXOpeningElement(node) {
    if (node.node.name.type === 'JSXIdentifier' && node.node.name.name === 'BusinessDiscoveryHomeSection') {
      highlightsOnly = node.node.attributes.some((attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'highlightsOnly');
    }
  } });
  assert.equal(highlightsOnly, true);
});

test('Discover recommendations retain hide and undo after moving from home', async () => {
  const modules = createModules();
  const company = { _id: 'company-1', name: 'Recommended shop' };
  let arrayIndex = 0;
  modules.react.useState = (initial) => [Array.isArray(initial) && arrayIndex++ === 4 ? [company] : initial === true ? false : initial, () => {}];
  modules['../context/UserContext'].useUser = () => ({ isGuest: false, user: { _id: 'user-1' } });
  const calls = [];
  const alerts = [];
  modules['react-native'].Alert = { alert: (...args) => alerts.push(args) };
  modules['../services/api'].hideCompany = async (id) => calls.push(`hide:${id}`);
  modules['../services/api'].unhideCompany = async (id) => calls.push(`undo:${id}`);
  const Overview = loadComponent('components/BusinessDiscoveryHomeSection.js', modules);
  const tree = Overview({});
  const list = findElement(tree, (node) => node.type === 'FlatList' && node.props.data[0]?._id === company._id);
  assert.ok(list);
  const card = list.props.renderItem({ item: company });
  await findElement(card, (node) => node.props.accessibilityLabel === 'Hide Recommended shop').props.onPress();
  assert.deepEqual(calls, ['hide:company-1']);
  await alerts[0][2][0].onPress();
  assert.deepEqual(calls, ['hide:company-1', 'undo:company-1']);
  assert.equal(findElement(tree, (node) => node.type === 'BusinessDiscoveryFeed'), null);
});

test('home keeps search and feed without rendering or fetching recommendations', async () => {
  const modules = createModules();
  const effects = [];
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['../context/UserContext'].useUser = () => ({ isGuest: false, user: { _id: 'user-1' } });
  const calls = [];
  modules['../services/api'].discoverCompanies = async () => { throw new Error('Home must not request discovery sections'); };
  modules['../services/api'].getRecommendedBusinesses = async () => { calls.push('recommendations'); return []; };
  const Component = loadComponent('components/BusinessDiscoveryHomeSection.js', modules);
  const tree = Component({ highlightsOnly: true });
  assert.ok(findElement(tree, (node) => node.props.accessibilityLabel === 'Discover businesses'));
  assert.ok(findElement(tree, (node) => node.type === 'BusinessDiscoveryFeed'));
  assert.equal(findElement(tree, (node) => node.type === 'FollowedBusinessStrip'), null);
  assert.equal(findElement(tree, (node) => node.props.title === 'Near you'), null);
  assert.equal(findElement(tree, (node) => node.props.title === 'New businesses'), null);
  assert.equal(findElement(tree, (node) => node.type === 'Text' && node.children.includes('Recommended for you')), null);
  effects[2]();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, []);
});

test('home search and feed inherit the home background even with a dark theme', () => {
  const modules = createModules();
  modules['../context/UserContext'].useUser = () => ({ isGuest: false, user: { _id: 'user-1' } });
  modules['../context/ThemeContext'].useTheme = () => ({ isDark: true, colors: { pink: '#8B2FC9', text: '#F8F5F7', tintText: '#E6D2FA' } });
  const Component = loadComponent('components/BusinessDiscoveryHomeSection.js', modules);
  const tree = Component({ highlightsOnly: true });
  assert.equal(tree.props.style.some((style) => style.backgroundColor), false);
  const search = findElement(tree, (node) => node.props.accessibilityLabel === 'Discover businesses');
  assert.equal(search.props.style.backgroundColor, '#FFFFFF');
  assert.equal(search.props.style.minHeight, 48);
  assert.equal(search.props.style.marginHorizontal, 16);
  assert.equal(findElement(tree, (node) => node.type === 'BusinessDiscoveryFeed').props.headingColor, '#19171D');
});

test('For you keeps consistent margins between search, heading and cards', () => {
  const modules = createModules();
  modules.react.useState = () => [[{ _id: 'entry-1' }], () => {}];
  modules['@react-navigation/native'] = { useFocusEffect: () => {} };
  modules['./BusinessActivityFeed'] = { getEntryCopy: () => ({}) };
  const Feed = loadComponent('components/BusinessDiscoveryFeed.js', modules);
  const tree = Feed({});
  assert.equal(tree.props.style.marginTop, 20);
  assert.equal(tree.props.style.marginBottom, 4);
  const heading = findElement(tree, (node) => node.type === 'View' && node.props.style?.marginHorizontal === 16);
  assert.equal(heading.props.style.marginBottom, 12);
  const cards = findElement(tree, (node) => node.type === 'FlatList');
  assert.equal(cards.props.contentContainerStyle.paddingHorizontal, 16);
  assert.equal(cards.props.contentContainerStyle.gap, 12);
});

for (const hasEntries of [true, false]) {
  test(`For you hides its loading indicator and renders only available cards (${hasEntries})`, () => {
    const modules = createModules();
    modules.react.useState = () => [hasEntries ? [{ _id: 'entry-1' }] : [], () => {}];
    modules['@react-navigation/native'] = { useFocusEffect: () => {} };
    modules['./BusinessActivityFeed'] = { getEntryCopy: () => ({}) };
    const Feed = loadComponent('components/BusinessDiscoveryFeed.js', modules);
    const tree = Feed({});
    assert.equal(findElement(tree, (node) => node.type === 'ActivityIndicator'), null);
    assert.equal(Boolean(findElement(tree, (node) => node.type === 'FlatList')), hasEntries);
  });
}

test('For you does not restart a focused load when identical location values get a new object', () => {
  const modules = createModules();
  const cache = [];
  let callbackIndex = 0;
  modules.react.useCallback = (callback, dependencies) => {
    const index = callbackIndex++;
    const previous = cache[index];
    if (previous && previous.dependencies.length === dependencies.length && dependencies.every((value, position) => Object.is(value, previous.dependencies[position]))) return previous.callback;
    cache[index] = { dependencies, callback };
    return callback;
  };
  const focusCallbacks = [];
  modules['@react-navigation/native'] = { useFocusEffect: (callback) => focusCallbacks.push(callback) };
  modules['./BusinessActivityFeed'] = { getEntryCopy: () => ({}) };
  const Feed = loadComponent('components/BusinessDiscoveryFeed.js', modules);
  const location = { latitude: 32.7, longitude: -97.1, city: 'Fort Worth', state: 'Texas', country: 'United States', respectServiceArea: true };
  Feed({ locationContext: { ...location } });
  callbackIndex = 0;
  Feed({ locationContext: { ...location } });
  assert.equal(focusCallbacks[0], focusCallbacks[1]);
});

for (const reduceMotion of [false, true]) {
  test(`featured avatars animate without moving their layout and respect reduced motion (${reduceMotion})`, () => {
    const modules = createModules();
    const entrances = [];
    const presses = [];
    class Value {
      constructor(initial) { this.value = initial; }
      setValue(value) { this.value = value; }
      interpolate(config) { return config; }
      stopAnimation() {}
    }
    modules['react-native'].Animated = {
      Value, View: 'AnimatedView',
      timing: (value, config) => { entrances.push(config); return { start: () => {}, stop: () => {} }; },
      spring: (value, config) => { presses.push(config); return { start: () => {} }; },
    };
    modules['lucide-react-native'].ArrowUpRight = 'ArrowUpRight';
    modules.react.useEffect = (effect) => effect();
    const Avatar = loadComponent('components/FeaturedBusinessAvatar.js', modules);
    let opened = false;
    const tree = Avatar({ item: { name: 'Atelier Maison', color: '#8B2FC9', logo: 'https://example.test/logo.png' }, index: 3, reduceMotion, onPress: () => { opened = true; } });
    const button = findElement(tree, (node) => node.type === 'Pressable');
    button.props.onPressIn();
    button.props.onPressOut();
    button.props.onHoverIn();
    button.props.onHoverOut();
    button.props.onFocus();
    button.props.onBlur();
    button.props.onPress();
    assert.equal(opened, true);
    assert.equal(button.props.style.width, 78);
    assert.equal(button.props.style.height, 104);
    assert.equal(button.props.accessibilityLabel, 'Atelier Maison');
    const companyName = findElement(tree, (node) => node.type === 'Text' && node.children.includes('Atelier Maison'));
    assert.equal(companyName.props.numberOfLines, 1);
    assert.equal(companyName.props.ellipsizeMode, 'tail');
    const logo = findElement(tree, (node) => node.type === 'Image');
    assert.equal(logo.props.resizeMode, 'cover');
    assert.equal(logo.props.style[0].width, '100%');
    assert.equal(logo.props.style[0].height, '100%');
    assert.equal(entrances.length, reduceMotion ? 0 : 1);
    assert.equal(presses.length, reduceMotion ? 0 : 5);
    const avatar = findElement(tree, (node) => Array.isArray(node.props.style) && node.props.style[0]?.borderRadius === 33);
    assert.equal(avatar.props.style[0].width, 66);
    assert.equal(avatar.props.style[0].height, 66);
    if (!reduceMotion) {
      assert.equal(entrances[0].delay, 135);
      assert.equal(entrances[0].useNativeDriver, true);
      assert.equal(presses[0].toValue, 0.96);
      assert.equal(presses[2].toValue, 1.025);
      assert.equal(presses[4].toValue, 1);
    }
  });
}

test('featured carousel has identical cycles long enough for small lists and wide screens', () => {
  const modules = createModules();
  modules['@react-navigation/native'] = { useFocusEffect: () => {} };
  modules['./FeaturedBusinessAvatar'] = { __esModule: true, default: 'FeaturedAvatar' };
  const build = loadComponent('components/FeaturedBusinessCarousel.js', modules, 'createFeaturedLoop');
  const items = [{ id: 'shop-1' }, { id: 'shop-2' }];
  const loop = build(items, 1440);
  assert.ok(loop.periodWidth >= 1472);
  const count = loop.data.length / 3;
  assert.deepEqual(Array.from(loop.data.slice(0, count), (entry) => entry.item.id), Array.from(loop.data.slice(count, count * 2), (entry) => entry.item.id));
  assert.equal(loop.data.filter((entry) => !entry.hidden).length, items.length);
  assert.equal(build([], 390).data.length, 0);
  assert.equal(build([{ id: 'single' }], 390).periodWidth, 0);
});

test('featured carousel recenters without changing the visible position in its cycle', () => {
  const modules = createModules();
  modules['@react-navigation/native'] = { useFocusEffect: () => {} };
  modules['./FeaturedBusinessAvatar'] = { __esModule: true, default: 'FeaturedAvatar' };
  const center = loadComponent('components/FeaturedBusinessCarousel.js', modules, 'centerFeaturedOffset');
  const period = 528;
  for (const offset of [0, 17, period * 3 + 17, period * 4 + 200]) {
    assert.equal(center(offset, period) % period, offset % period);
    assert.ok(center(offset, period) >= period);
    assert.ok(center(offset, period) < period * 2);
  }
});

test('three carousel copies cover the viewport across both seams at mobile and desktop widths', () => {
  const modules = createModules();
  modules['@react-navigation/native'] = { useFocusEffect: () => {} };
  modules['./FeaturedBusinessAvatar'] = { __esModule: true, default: 'FeaturedAvatar' };
  const build = loadComponent('components/FeaturedBusinessCarousel.js', modules, 'createFeaturedLoop');
  const center = loadComponent('components/FeaturedBusinessCarousel.js', modules, 'centerFeaturedOffset');
  for (const viewport of [320, 390, 844, 1440]) {
    for (const itemCount of [2, 3, 8, 20]) {
      const items = Array.from({ length: itemCount }, (_unused, index) => ({ id: `shop-${index}` }));
      const loop = build(items, viewport);
      const count = loop.periodWidth / 88;
      assert.equal(loop.data.length, count * 3);
      assert.equal(loop.data.filter((entry) => !entry.hidden).length, itemCount);
      for (const position of [loop.periodWidth - 0.1, loop.periodWidth, loop.periodWidth * 2 - 0.1, loop.periodWidth * 2 + 0.1]) {
        const centered = center(position, loop.periodWidth);
        assert.ok(centered + viewport <= loop.periodWidth * 3, 'The viewport must fit completely inside the rendered track');
        const before = Math.floor((position - 16) / 88);
        const after = Math.floor((centered - 16) / 88);
        assert.equal(((before % itemCount) + itemCount) % itemCount, ((after % itemCount) + itemCount) % itemCount);
      }
    }
  }
});

test('featured carousel moves smoothly, pauses for hover and keeps clone actions correct', () => {
  const modules = createModules();
  modules['react-native'].Platform.OS = 'web';
  const effects = [];
  const focusEffects = [];
  let appStateListener;
  let removedListener = false;
  modules['react-native'].AppState = { currentState: 'active', addEventListener: (event, listener) => {
    appStateListener = listener;
    return { remove: () => { removedListener = true; } };
  } };
  modules.react.useState = (initial) => [initial === 0 ? 390 : initial, () => {}];
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['@react-navigation/native'] = { useFocusEffect: (effect) => focusEffects.push(effect) };
  modules['./FeaturedBusinessAvatar'] = { __esModule: true, default: 'FeaturedAvatar' };
  const frames = new Map();
  let frameId = 0;
  let clock = 1000;
  const Carousel = loadComponent('components/FeaturedBusinessCarousel.js', modules, 'default', {
    requestAnimationFrame: (callback) => { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame: (id) => frames.delete(id),
    Date: { now: () => clock },
  });
  const items = [{ id: 'shop-1' }, { id: 'shop-2' }];
  let opened;
  const tree = Carousel({ items, reduceMotion: false, onOpenCompany: (id) => { opened = id; } });
  const row = findElement(tree, (node) => node.type === 'ScrollView');
  const positions = [];
  row.props.ref.current = { scrollTo: ({ x }) => positions.push(x) };
  effects[0]();
  const stop = focusEffects[0]();
  row.props.onContentSizeChange(1616);
  frames.get(1)();
  frames.get(2)(0);
  frames.get(3)(16);
  assert.ok(Math.abs(positions[1] - positions[0] - 1.024) < 0.001);
  row.props.onScroll({ nativeEvent: { contentOffset: { x: Math.round(positions[1]) } } });
  row.props.onScroll({ nativeEvent: { contentOffset: { x: 1583 } } });
  tree.props.onPointerEnter({ nativeEvent: { pointerType: 'mouse' } });
  const beforePause = positions.length;
  frames.get(4)(32);
  assert.equal(positions.length, beforePause);
  assert.equal(findElement(tree, (node) => node.props.testID === 'featured-business-playback'), null);
  tree.props.onPointerLeave({ nativeEvent: { pointerType: 'mouse' } });
  frames.get(5)(48);
  assert.equal(positions.length, beforePause);
  clock = 2100;
  frames.get(6)(64);
  assert.equal(positions.length, beforePause + 1);
  const avatar = findElement(tree, (node) => node.type === 'FeaturedAvatar');
  avatar.props.onPress();
  assert.equal(opened, 'shop-1');
  assert.equal(avatar.props.animateEntrance, false);
  appStateListener('background');
  assert.equal(frames.has(frameId), false);
  const beforeBackground = positions.length;
  appStateListener('active');
  frames.get(frameId)(10000);
  assert.equal(positions.length, beforeBackground);
  clock = 3200;
  frames.get(frameId)(10016);
  assert.equal(positions.length, beforeBackground + 1);
  assert.ok(Math.abs(positions.at(-1) - positions.at(-2) - 1.024) < 0.001);
  stop();
  assert.equal(frames.has(frameId), false);
  assert.equal(removedListener, true);
});

test('native carousel animates its transform directly without per-frame scroll commands', () => {
  const modules = createModules();
  const effects = [];
  const focusEffects = [];
  modules.react.useState = (initial) => [initial === 0 ? 390 : initial, () => {}];
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['react-native'].AppState = { currentState: 'active', addEventListener: () => ({ remove: () => {} }) };
  modules['@react-navigation/native'] = { useFocusEffect: (effect) => focusEffects.push(effect) };
  modules['./FeaturedBusinessAvatar'] = { __esModule: true, default: 'FeaturedAvatar' };
  let nativeFrame;
  const reanimated = modules['react-native-reanimated'];
  let releaseVelocity;
  reanimated.withDecay = (config, done) => {
    releaseVelocity = config.velocity;
    assert.deepEqual(Array.from(config.clamp), [32, 1056]);
    done(true);
    return 700;
  };
  reanimated.useFrameCallback = (callback) => { nativeFrame = callback; };
  reanimated.scrollTo = () => { throw new Error('Native animation must not issue scroll commands'); };
  const jsFrames = [];
  let clock = 2000;
  const Carousel = loadComponent('components/FeaturedBusinessCarousel.js', modules, 'default', {
    requestAnimationFrame: (callback) => { jsFrames.push(callback); return jsFrames.length; },
    cancelAnimationFrame: () => {},
    Date: { now: () => clock },
  });
  const tree = Carousel({ items: [{ id: 'one' }, { id: 'two' }], reduceMotion: false });
  const track = findElement(tree, (node) => node.props.testID === 'featured-business-native-track');
  const trackStyle = track.props.style[2];
  const gesture = findElement(tree, (node) => node.type === 'GestureDetector').props.gesture.handlers;
  assert.deepEqual(Array.from(gesture.activeOffsetX), [-8, 8]);
  assert.deepEqual(Array.from(gesture.failOffsetY), [-12, 12]);
  effects[0]();
  const cleanup = focusEffects[0]();
  assert.equal(jsFrames.length, 1, 'Only initialization should run on the JS frame clock');
  jsFrames[0]();
  const start = 528;
  assert.equal(trackStyle().transform[0].translateX, -start);
  nativeFrame({ timeSincePreviousFrame: 1000 / 120 });
  assert.ok(Math.abs(-trackStyle().transform[0].translateX - start - 64 / 120) < 0.001);
  nativeFrame({ timeSincePreviousFrame: 1000 / 120 });
  assert.ok(Math.abs(-trackStyle().transform[0].translateX - start - 128 / 120) < 0.001);
  gesture.onTouchesDown();
  const beforePause = trackStyle().transform[0].translateX;
  nativeFrame({ timeSincePreviousFrame: 16 });
  assert.equal(trackStyle().transform[0].translateX, beforePause);
  gesture.onTouchesUp();
  clock = 3100;
  nativeFrame({ timeSincePreviousFrame: 500 });
  assert.equal(trackStyle().transform[0].translateX, beforePause, 'Skip delayed frames rather than jumping');
  nativeFrame({ timeSincePreviousFrame: 16 });
  assert.ok(trackStyle().transform[0].translateX < beforePause);
  gesture.onTouchesDown();
  gesture.onStart();
  const dragStart = trackStyle().transform[0].translateX;
  gesture.onUpdate({ translationX: 24 });
  const visualDragDelta = ((trackStyle().transform[0].translateX - dragStart) % 528 + 528) % 528;
  assert.ok(Math.abs(visualDragDelta - 24) < 0.001);
  gesture.onFinalize({}, false);
  gesture.onTouchesDown();
  gesture.onStart();
  gesture.onEnd({ velocityX: -300 });
  assert.equal(releaseVelocity, 300);
  gesture.onFinalize({}, true);
  clock = 4200;
  const beforeResume = trackStyle().transform[0].translateX;
  nativeFrame({ timeSincePreviousFrame: 16 });
  assert.ok(trackStyle().transform[0].translateX < beforeResume);
  for (const refreshRate of [60, 120]) {
    const before = -trackStyle().transform[0].translateX;
    for (let frame = 0; frame < refreshRate; frame += 1) nativeFrame({ timeSincePreviousFrame: 1000 / refreshRate });
    const distance = ((-trackStyle().transform[0].translateX - before) % 528 + 528) % 528;
    assert.ok(Math.abs(distance - 64) < 0.001, `Expected 64 points per second at ${refreshRate} Hz`);
  }
  assert.equal(findElement(tree, (node) => node.props.testID === 'featured-business-playback'), null);
  const beforeReturn = trackStyle().transform[0].translateX;
  cleanup();
  const stopAfterReturn = focusEffects[0]();
  clock = 7000;
  nativeFrame({ timeSincePreviousFrame: 16 });
  assert.ok(trackStyle().transform[0].translateX < beforeReturn, 'Autoplay resumes when returning to Home');
  gesture.onTouchesDown();
  gesture.onStart();
  const beforeDrag = trackStyle().transform[0].translateX;
  gesture.onUpdate({ translationX: -18 });
  assert.notEqual(trackStyle().transform[0].translateX, beforeDrag, 'Manual gestures stay available');
  gesture.onFinalize({}, false);
  clock = 8000;
  const resumedAt = trackStyle().transform[0].translateX;
  nativeFrame({ timeSincePreviousFrame: 16 });
  assert.ok(trackStyle().transform[0].translateX < resumedAt);
  stopAfterReturn();
  const beforeCleanup = trackStyle().transform[0].translateX;
  nativeFrame({ timeSincePreviousFrame: 16 });
  assert.equal(trackStyle().transform[0].translateX, beforeCleanup);
});

test('only keyboard focus pauses an avatar, not touch or mouse focus', () => {
  const modules = createModules();
  class Value { interpolate(value) { return value; } }
  modules['react-native'].Platform.OS = 'web';
  modules['react-native'].Animated = { Value, View: 'AnimatedView' };
  modules['lucide-react-native'].ArrowUpRight = 'ArrowUpRight';
  const Avatar = loadComponent('components/FeaturedBusinessAvatar.js', modules);
  const pauses = [];
  const tree = Avatar({ item: { id: 'one', name: 'Shop' }, reduceMotion: true, onInteractionStart: (reason) => pauses.push(reason) });
  const button = findElement(tree, (node) => node.type === 'Pressable');
  button.props.onFocus({ target: { matches: () => false } });
  assert.equal(pauses.length, 0);
  button.props.onFocus({ target: { matches: () => true } });
  assert.deepEqual(pauses, ['focus']);
});

test('screen reader mode exposes each business once and disables automatic movement', () => {
  const modules = createModules();
  modules.react.useState = (initial) => [initial === 0 ? 390 : initial, () => {}];
  modules['@react-navigation/native'] = { useFocusEffect: (effect) => effect() };
  modules['./FeaturedBusinessAvatar'] = { __esModule: true, default: 'FeaturedAvatar' };
  const refs = [];
  modules.react.useRef = (initial) => { const ref = { current: initial }; refs.push(ref); return ref; };
  const Carousel = loadComponent('components/FeaturedBusinessCarousel.js', modules);
  const items = [{ id: 'one' }, { id: 'two' }, { id: 'three' }];
  let selected;
  const tree = Carousel({ items, reduceMotion: false, screenReaderEnabled: true, onOpenCompany: (id) => { selected = id; } });
  const row = findElement(tree, (node) => node.type === 'ScrollView');
  assert.ok(row);
  assert.equal(findElement(tree, (node) => node.type === 'GestureDetector'), null);
  const entries = row.children[0];
  assert.equal(entries.length, 3);
  for (const entry of entries) {
    const avatar = findElement(entry, (node) => node.type === 'FeaturedAvatar');
    assert.equal(avatar.props.accessibilityHidden, false);
    assert.equal(avatar.props.reduceMotion, true);
  }
  findElement(entries[1], (node) => node.type === 'FeaturedAvatar').props.onPress();
  assert.equal(selected, 'two');
});

test('refreshing the same businesses does not reset the native carousel position', () => {
  const modules = createModules();
  const refs = [];
  const shared = [];
  const callbacks = [];
  const effectDependencies = [];
  const effects = [];
  let refIndex = 0;
  let sharedIndex = 0;
  let callbackIndex = 0;
  let effectIndex = 0;
  const same = (left, right) => left?.length === right.length && right.every((value, index) => Object.is(value, left[index]));
  modules.react.useState = (initial) => [initial === 0 ? 390 : initial, () => {}];
  modules.react.useRef = (initial) => {
    const index = refIndex++;
    if (!refs[index]) refs[index] = { current: initial };
    return refs[index];
  };
  modules.react.useCallback = (callback, dependencies) => {
    const index = callbackIndex++;
    if (!same(callbacks[index]?.dependencies, dependencies)) callbacks[index] = { callback, dependencies };
    return callbacks[index].callback;
  };
  modules.react.useEffect = (effect, dependencies) => {
    const index = effectIndex++;
    if (!same(effectDependencies[index], dependencies)) {
      effectDependencies[index] = dependencies;
      effects.push(effect);
    }
  };
  modules['react-native-reanimated'].useSharedValue = (initial) => {
    const index = sharedIndex++;
    if (!shared[index]) shared[index] = { value: initial };
    return shared[index];
  };
  let nativeFrame;
  modules['react-native-reanimated'].useFrameCallback = (callback) => { nativeFrame = callback; };
  modules['react-native'].AppState = { currentState: 'active', addEventListener: () => ({ remove: () => {} }) };
  let lastFocus;
  modules['@react-navigation/native'] = { useFocusEffect: (effect) => { if (lastFocus !== effect) { lastFocus = effect; effect(); } } };
  modules['./FeaturedBusinessAvatar'] = { __esModule: true, default: 'FeaturedAvatar' };
  const frames = [];
  const Carousel = loadComponent('components/FeaturedBusinessCarousel.js', modules, 'default', {
    requestAnimationFrame: (callback) => { frames.push(callback); return frames.length; },
    cancelAnimationFrame: () => {},
  });
  const items = [{ id: 'one', name: 'First' }, { id: 'two', name: 'Second' }];
  const first = Carousel({ items, reduceMotion: false });
  effects[0]();
  frames[0]();
  nativeFrame({ timeSincePreviousFrame: 16 });
  const firstStyle = findElement(first, (node) => node.props.testID === 'featured-business-native-track').props.style[2];
  const before = firstStyle().transform[0].translateX;
  refIndex = 0;
  sharedIndex = 0;
  callbackIndex = 0;
  effectIndex = 0;
  effects.length = 0;
  const refreshed = Carousel({ items: items.map((item) => ({ ...item, name: `${item.name} updated` })), reduceMotion: false });
  assert.equal(effects.length, 0, 'Identical business IDs should not reinitialize the track');
  const refreshedStyle = findElement(refreshed, (node) => node.props.testID === 'featured-business-native-track').props.style[2];
  assert.equal(refreshedStyle().transform[0].translateX, before);
  nativeFrame({ timeSincePreviousFrame: 16 });
  assert.ok(refreshedStyle().transform[0].translateX < before);
});

test('native carousel ignores gesture events from before a navigation or background interruption', () => {
  const modules = createModules();
  const effects = [];
  const focused = [];
  let appStateListener;
  modules.react.useState = (initial) => [initial === 0 ? 390 : initial, () => {}];
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['react-native'].AppState = { currentState: 'active', addEventListener: (_event, listener) => {
    appStateListener = listener;
    return { remove: () => {} };
  } };
  modules['@react-navigation/native'] = { useFocusEffect: (effect) => focused.push(effect) };
  modules['./FeaturedBusinessAvatar'] = { __esModule: true, default: 'FeaturedAvatar' };
  let decays = 0;
  let nativeFrame;
  modules['react-native-reanimated'].useFrameCallback = (callback) => { nativeFrame = callback; };
  modules['react-native-reanimated'].withDecay = () => { decays += 1; return 650; };
  const frames = [];
  let clock = 2000;
  const Carousel = loadComponent('components/FeaturedBusinessCarousel.js', modules, 'default', {
    requestAnimationFrame: (callback) => { frames.push(callback); return frames.length; },
    cancelAnimationFrame: () => {},
    Date: { now: () => clock },
  });
  const tree = Carousel({ items: [{ id: 'one' }, { id: 'two' }], reduceMotion: false });
  effects[0]();
  frames[0]();
  const stop = focused[0]();
  const gesture = findElement(tree, (node) => node.type === 'GestureDetector').props.gesture.handlers;
  const track = findElement(tree, (node) => node.props.testID === 'featured-business-native-track').props.style[2];
  gesture.onTouchesDown();
  gesture.onStart();
  gesture.onUpdate({ translationX: -20 });
  const beforeExit = track().transform[0].translateX;
  stop();
  gesture.onEnd({ velocityX: -500 });
  assert.equal(decays, 0);
  const stopAfterReturn = focused[0]();
  gesture.onUpdate({ translationX: -100 });
  gesture.onEnd({ velocityX: -500 });
  assert.equal(track().transform[0].translateX, beforeExit);
  assert.equal(decays, 0);
  gesture.onTouchesDown();
  gesture.onStart();
  appStateListener('background');
  appStateListener('active');
  gesture.onUpdate({ translationX: -100 });
  gesture.onEnd({ velocityX: -500 });
  assert.equal(track().transform[0].translateX, beforeExit);
  assert.equal(decays, 0);
  gesture.onTouchesDown();
  gesture.onStart();
  gesture.onUpdate({ translationX: -20 });
  assert.notEqual(track().transform[0].translateX, beforeExit);
  gesture.onEnd({ velocityX: -100 });
  assert.equal(decays, 1, 'A fresh gesture must still work after interruption');
  gesture.onTouchesDown();
  gesture.onStart();
  effects[0]();
  frames.at(-1)();
  const resetPosition = track().transform[0].translateX;
  gesture.onUpdate({ translationX: -200 });
  assert.equal(track().transform[0].translateX, resetPosition, 'Reinitializing invalidates the active gesture');
  gesture.onFinalize({}, false);
  clock = 4000;
  nativeFrame({ timeSincePreviousFrame: 16 });
  assert.notEqual(track().transform[0].translateX, resetPosition, 'A reset must not leave the dragging flag stuck');
  stopAfterReturn();
});

test('native carousel opens the touched business but never opens one after a swipe or stale tap', () => {
  const modules = createModules();
  const effects = [];
  const focused = [];
  modules.react.useState = (initial) => [initial === 0 ? 390 : initial, () => {}];
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['react-native'].AppState = { currentState: 'active', addEventListener: () => ({ remove: () => {} }) };
  modules['@react-navigation/native'] = { useFocusEffect: (effect) => focused.push(effect) };
  modules['./FeaturedBusinessAvatar'] = { __esModule: true, default: 'FeaturedAvatar' };
  const frames = [];
  const Carousel = loadComponent('components/FeaturedBusinessCarousel.js', modules, 'default', {
    requestAnimationFrame: (callback) => { frames.push(callback); return frames.length; },
    cancelAnimationFrame: () => {},
  });
  const opened = [];
  const tree = Carousel({ items: [{ id: 'one' }, { id: 'two' }], reduceMotion: false, onOpenCompany: (id) => opened.push(id) });
  effects[0]();
  frames[0]();
  const stop = focused[0]();
  const gesture = findElement(tree, (node) => node.type === 'GestureDetector').props.gesture.handlers;
  const first = findElement(tree, (node) => node.type === 'FeaturedAvatar' && node.props.item.id === 'one');
  const second = findElement(tree, (node) => node.type === 'FeaturedAvatar' && node.props.item.id === 'two');
  gesture.onTouchesDown();
  gesture.onTouchesUp();
  gesture.onFinalize({}, false);
  second.props.onPress();
  assert.deepEqual(opened, ['two']);
  gesture.onTouchesDown();
  gesture.onStart();
  gesture.onUpdate({ translationX: -50 });
  gesture.onTouchesUp();
  gesture.onFinalize({}, true);
  first.props.onPress();
  assert.deepEqual(opened, ['two'], 'A swipe must not open the business under the released finger');
  gesture.onTouchesDown();
  gesture.onTouchesUp();
  gesture.onFinalize({}, false);
  first.props.onPress();
  assert.deepEqual(opened, ['two', 'one'], 'A fresh tap works immediately after swiping');
  stop();
  second.props.onPress();
  assert.deepEqual(opened, ['two', 'one'], 'A delayed tap after leaving Home must be ignored');
});

test('featured logos keep the initial while loading, on failure and when a new URL replaces the old logo', () => {
  const modules = createModules();
  class Value { interpolate(value) { return value; } }
  modules['react-native'].Animated = { Value, View: 'AnimatedView' };
  modules['lucide-react-native'].ArrowUpRight = 'ArrowUpRight';
  const state = [];
  const refs = [];
  let stateIndex = 0;
  let refIndex = 0;
  modules.react.useRef = (initial) => {
    const index = refIndex++;
    if (!refs[index]) refs[index] = { current: initial };
    return refs[index];
  };
  modules.react.useState = (initial) => {
    const index = stateIndex++;
    if (!(index in state)) state[index] = initial;
    return [state[index], (next) => { state[index] = next; }];
  };
  const Avatar = loadComponent('components/FeaturedBusinessAvatar.js', modules);
  const render = (logo) => {
    stateIndex = 0;
    refIndex = 0;
    return Avatar({ item: { id: 'one', name: 'Maison', color: '#8B2FC9', logo }, reduceMotion: true });
  };
  const initial = (tree) => findElement(tree, (node) => node.type === 'Text' && node.children.includes('M'));
  const image = (tree) => findElement(tree, (node) => node.type === 'Image');
  const loading = render('https://example.test/first.png');
  assert.ok(initial(loading));
  assert.equal(image(loading).props.style[1].opacity, 0);
  image(loading).props.onLoad();
  const loaded = render('https://example.test/first.png');
  assert.equal(initial(loaded), null);
  assert.equal(image(loaded).props.style[1], false);
  assert.equal(image(loaded).props.fadeDuration, 0);
  const replacing = render('https://example.test/second.png');
  assert.ok(initial(replacing));
  assert.equal(image(replacing).props.style[1].opacity, 0);
  image(loading).props.onLoad();
  assert.ok(initial(render('https://example.test/second.png')), 'An old load event must not reveal a different logo');
  image(replacing).props.onLoad();
  assert.equal(initial(render('https://example.test/second.png')), null);
  image(loading).props.onLoad();
  image(loading).props.onError();
  assert.equal(initial(render('https://example.test/second.png')), null, 'Stale image events must not hide a replacement that already loaded');
  image(replacing).props.onError();
  const failed = render('https://example.test/second.png');
  assert.ok(initial(failed));
  assert.equal(image(failed), null);
  assert.ok(initial(render('')));
  assert.equal(loading.props.style[0].width, failed.props.style[0].width);
  assert.equal(loading.props.style[0].height, failed.props.style[0].height);
});

test('Home company circles request server popularity ranking without location filters', () => {
  const source = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  const traverse = require('@babel/traverse').default;
  let request;
  traverse(ast, { VariableDeclarator(declaration) {
    if (declaration.node.id.name !== 'loadFeaturedCompanies') return;
    declaration.traverse({ CallExpression(call) {
      if (call.node.callee.name === 'discoverCompanies') request = call.node.arguments[0];
    } });
  } });
  assert.ok(request);
  const params = Object.fromEntries(request.properties.map((property) => [property.key.name, property.value.value]));
  assert.deepEqual(params, { section: 'trending', limit: 20 });
});

test('Home company circles retain the server ranking instead of re-sorting recent businesses', () => {
  const source = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  const traverse = require('@babel/traverse').default;
  let normalizeNode;
  traverse(ast, { VariableDeclarator(declaration) {
    if (declaration.node.id.name === 'normalizeFeaturedCompanies') normalizeNode = declaration.node.init;
  } });
  assert.ok(normalizeNode);
  const normalize = vm.runInNewContext(`(${source.slice(normalizeNode.start, normalizeNode.end)})`, {
    getCompanyPrimaryId: (company) => company._id || '',
    getCompanyDisplayName: (company) => company.name,
    resolveCompanyLogo: (logo) => logo,
    FEATURED_COLORS: ['#8B2FC9'],
  });
  const ranked = [
    { _id: 'popular', name: 'Most followed', createdAt: '2025-01-01', followerCount: 100 },
    { _id: '', name: 'Invalid' },
    { _id: 'recent', name: 'Newest', createdAt: '2026-12-02', followerCount: 2, likesCount: 999 },
  ];
  assert.deepEqual(Array.from(normalize(ranked), (company) => company.id), ['popular', 'recent']);
  assert.equal(ranked.length, 3);
});

for (const { freshData, offline } of [
  { freshData: [{ id: 'most-popular' }], offline: false },
  { freshData: [], offline: false },
  { freshData: [], offline: true },
]) {
  test(`Home prioritizes fresh rankings but retains its offline cache (${freshData.length} businesses, offline=${offline})`, async () => {
    const source = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
    const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
    const traverse = require('@babel/traverse').default;
    const callbacks = {};
    traverse(ast, { VariableDeclarator(declaration) {
      if (declaration.node.id.name === 'loadFeaturedCompanies') callbacks.load = declaration.node.init.arguments[0];
      if (declaration.node.id.name === 'hydrateCachedCompanies') callbacks.hydrate = declaration.node.init;
    } });
    let resolveCache;
    const updates = [];
    const context = {
      featuredResponseVersion: { current: 0 },
      isMounted: true,
      FEATURED_COMPANIES_CACHE_KEY: 'popular-test-cache',
      AsyncStorage: {
        getItem: () => new Promise((resolve) => { resolveCache = resolve; }),
        setItem: async () => {},
      },
      discoverCompanies: async () => {
        if (offline) throw new Error('Offline');
        return { data: freshData };
      },
      normalizeFeaturedCompanies: (data) => data,
      downloadFeaturedCompanyLogos: () => {},
      setFeaturedCompanies: (data) => updates.push(Array.from(data, (company) => company.id)),
      console: { warn: () => {} },
    };
    const load = vm.runInNewContext(`(${source.slice(callbacks.load.start, callbacks.load.end)})`, context);
    const hydrate = vm.runInNewContext(`(${source.slice(callbacks.hydrate.start, callbacks.hydrate.end)})`, context);
    const pendingCache = hydrate();
    await load();
    resolveCache(JSON.stringify([{ id: 'old-ranking' }]));
    await pendingCache;
    assert.deepEqual(updates, offline ? [['old-ranking']] : [freshData.map((company) => company.id)]);
  });
}

test('Discover puts search before follows and distinguishes a failed request from an empty section', async () => {
  const modules = createModules();
  const state = [];
  const effects = [];
  let stateIndex = 0;
  modules.react.useState = (initial) => {
    const index = stateIndex++;
    if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
    return [state[index], (next) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
  };
  modules.react.useEffect = (effect) => effects.push(effect);
  modules['../services/api'].discoverCompanies = async (params) => {
    if (params.section === 'new' || params.section === 'trending') throw new Error('HTTP 503');
    return { data: [] };
  };
  const Overview = loadComponent('components/BusinessDiscoveryHomeSection.js', modules);
  const first = Overview({});
  assert.equal(first.children[0].props.accessibilityLabel, 'Search businesses or a city');
  assert.equal(first.children[1].type, 'FollowedBusinessStrip');
  effects[2]();
  await new Promise((resolve) => setImmediate(resolve));
  stateIndex = 0;
  const updated = Overview({});
  const failed = findElement(updated, (node) => node.props.title === 'New businesses');
  const empty = findElement(updated, (node) => node.props.title === 'Nationwide & worldwide');
  const trending = findElement(updated, (node) => node.props.title === 'Trending');
  assert.equal(failed.props.failed, true);
  assert.equal(empty.props.failed, false);
  assert.equal(trending.props.failed, true);
  assert.equal(failed.props.compactWhenEmpty, true);
  assert.equal(empty.props.compactWhenEmpty, true);
  assert.equal(typeof failed.props.onRetry, 'function');
  const beforeRetry = [...state];
  failed.props.onRetry();
  assert.ok(state.some((value, index) => typeof value === 'number' && value === beforeRetry[index] + 1));
});

for (const [radius, expected] of [[5, 10], [10, 25], [25, 50], [50, 100], [100, null]]) {
  test(`nearby empty action expands from ${radius} km to the next available radius`, () => {
    const modules = createModules();
    const updates = [];
    modules.react.useState = (initial) => [initial === null ? { latitude: 32.7, longitude: -97.1 }
      : initial === 25 ? radius : initial, (value) => updates.push(value)];
    const Overview = loadComponent('components/BusinessDiscoveryHomeSection.js', modules);
    const nearby = findElement(Overview({}), (node) => node.props.title === 'Near you');
    if (expected === null) assert.equal(nearby.props.onEmptyAction, undefined);
    else {
      assert.equal(nearby.props.emptyActionLabel, `Expand to ${expected} km`);
      nearby.props.onEmptyAction();
      assert.deepEqual(updates, [expected]);
    }
  });
}