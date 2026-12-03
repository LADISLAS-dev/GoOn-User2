const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

for (const scenario of [
  { route: 'ProHome', active: true, expectedMode: 'pro', expectedReset: null },
  { route: 'ProHome', active: false, expectedMode: 'user', expectedReset: 'SubscriptionPlan' },
  { route: 'ProHome', error: true, expectedMode: 'user', expectedReset: 'UserHome' },
  { route: 'UserHome', active: true, expectedMode: null, expectedReset: null },
  { route: 'UserHome', error: true, expectedMode: null, expectedReset: null },
  { route: 'Settings', active: false, expectedMode: null, expectedReset: null },
  { route: 'Settings', error: true, expectedMode: null, expectedReset: null },
]) {
  test(`Pro route guard ignores late checks outside its flow: ${scenario.route}, error=${Boolean(scenario.error)}, active=${Boolean(scenario.active)}`, async () => {
    const source = fs.readFileSync(path.join(__dirname, '../navigation/AppNavigator.js'), 'utf8');
    const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
    const traverse = require('@babel/traverse').default;
    let callback;
    traverse(ast, { VariableDeclarator(declaration) {
      if (declaration.node.id.name === 'handleNavigationStateChange') callback = declaration.node.init;
    } });
    let currentRoute = 'ProHome';
    let resolveAccess;
    let rejectAccess;
    const changes = [];
    const resets = [];
    const writes = [];
    const inFlight = { current: false };
    const run = vm.runInNewContext(`(${source.slice(callback.start, callback.end)})`, {
      navigationRef: { getCurrentRoute: () => ({ name: currentRoute }), resetRoot: (state) => resets.push(state.routes[0].name) },
      appMode: 'user', proAccessValidated: false,
      PROTECTED_PRO_ROUTE_NAMES: new Set(['ProHome']),
      proAccessCheckInFlightRef: inFlight,
      getMyProAccess: () => new Promise((resolve, reject) => { resolveAccess = resolve; rejectAccess = reject; }),
      setAppMode: (mode) => changes.push(mode),
      setProAccessValidated: () => {}, setProCompanyId: () => {},
      AsyncStorage: { setItem: async (...args) => writes.push(args) },
      APP_MODE_STORAGE_KEY: '@goon:app-mode',
    });
    run();
    assert.equal(inFlight.current, true);
    currentRoute = scenario.route;
    if (scenario.error) rejectAccess(new Error('HTTP 503'));
    else resolveAccess({ companyId: 'company-1', hasActiveSubscription: scenario.active });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(changes, scenario.expectedMode ? [scenario.expectedMode] : []);
    assert.deepEqual(resets, scenario.expectedReset ? [scenario.expectedReset] : []);
    assert.equal(writes.length, scenario.expectedMode ? 1 : 0);
    assert.equal(inFlight.current, false);
  });
}

for (const scenario of [
  { name: 'active account without company', access: { companyId: '', hasActiveSubscription: true }, expected: 'ProHome' },
  { name: 'active company subscription', access: { companyId: 'company-1', hasActiveSubscription: true }, expected: 'ProHome' },
  { name: 'no subscription without company', access: { companyId: '', hasActiveSubscription: false }, expected: 'SubscriptionPlan' },
  { name: 'expired company subscription', access: { companyId: 'company-1', hasActiveSubscription: false }, expected: 'SubscriptionPlan' },
  { name: 'verification network failure', error: true, expected: null },
  { name: 'guest', guest: true, expected: 'Login' },
]) {
  test(`switch to Pro uses the navigator access policy: ${scenario.name}`, async () => {
    const source = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
    const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
    const traverse = require('@babel/traverse').default;
    let callback;
    traverse(ast, { VariableDeclarator(declaration) {
      if (declaration.node.id.name === 'handleSwitchToProSpace') callback = declaration.node.init.arguments[0];
    } });
    assert.ok(callback);
    const navigations = [];
    const alerts = [];
    const writes = [];
    const timers = [];
    let accessCalls = 0;
    const run = vm.runInNewContext(`(${source.slice(callback.start, callback.end)})`, {
      isGuest: Boolean(scenario.guest), isSwitchingMode: false, isProMode: false, activeLanguage: 'en',
      closeDrawer: () => {}, setIsSwitchingMode: () => {},
      navigation: { navigate: (...args) => navigations.push(args) },
      getMyProAccess: async () => { accessCalls += 1; if (scenario.error) throw new Error('HTTP 503'); return scenario.access; },
      AsyncStorage: { setItem: async (...args) => writes.push(args) },
      APP_MODE_STORAGE_KEY: '@goon:app-mode', MODE_SWITCH_GIF_DURATION_MS: 500,
      modeSwitchTimeoutRef: { current: null },
      setTimeout: (callback) => { timers.push(callback); return timers.length; },
      Alert: { alert: (...args) => alerts.push(args) },
    });
    await run();
    for (const timer of timers) timer();
    assert.equal(navigations[0]?.[0] || null, scenario.expected);
    assert.equal(navigations.some(([route]) => route === 'CreateCompany'), false);
    assert.equal(accessCalls, scenario.guest ? 0 : 1);
    assert.equal(alerts.length, scenario.error ? 1 : 0);
    assert.equal(writes.length, scenario.expected === 'ProHome' ? 1 : 0);
    if (scenario.expected === 'SubscriptionPlan' && scenario.access.companyId) assert.equal(navigations[0][1].companyId, scenario.access.companyId);
  });
}

for (const switching of [false, true]) {
  test(`switching back from Pro returns to UserHome and ignores an ongoing switch (${switching})`, () => {
    const source = fs.readFileSync(path.join(__dirname, '../screens/ProHomeScreen.js'), 'utf8');
    const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
    const traverse = require('@babel/traverse').default;
    let callback;
    traverse(ast, { VariableDeclarator(declaration) { if (declaration.node.id.name === 'handleSwitchToUserSpace') callback = declaration.node.init.arguments[0]; } });
    const navigations = [];
    const writes = [];
    const drawer = [];
    const timers = [];
    const run = vm.runInNewContext(`(${source.slice(callback.start, callback.end)})`, {
      isSwitchingMode: switching,
      setDrawerOpen: (value) => drawer.push(value),
      setIsSwitchingMode: () => {},
      AsyncStorage: { setItem: async (...args) => writes.push(args) },
      APP_MODE_STORAGE_KEY: '@goon:app-mode',
      modeSwitchTimeoutRef: { current: null }, MODE_SWITCH_GIF_DURATION_MS: 500,
      setTimeout: (callback) => { timers.push(callback); return timers.length; },
      navigation: { navigate: (route) => navigations.push(route) },
    });
    run();
    assert.equal(navigations.length, 0);
    for (const timer of timers) timer();
    assert.deepEqual(navigations, switching ? [] : ['UserHome']);
    assert.deepEqual(drawer, switching ? [] : [false]);
    assert.deepEqual(writes, switching ? [] : [['@goon:app-mode', 'user']]);
  });
}

for (const scenario of [
  { name: 'active account', account: { status: 'active' }, expectedActive: true, companyCalls: 0 },
  { name: 'trial account', account: { status: 'trialing' }, expectedActive: true, companyCalls: 0 },
  { name: 'legacy active company', account: null, company: { _id: 'company-1' }, subscription: { status: 'active' }, expectedActive: true, companyCalls: 1 },
  { name: 'legacy trial company', account: null, company: { _id: 'company-1' }, subscription: { status: 'trialing' }, expectedActive: true, companyCalls: 1 },
  { name: 'expired subscription', account: null, company: { _id: 'company-1' }, subscription: { status: 'canceled' }, expectedActive: false, companyCalls: 1 },
  { name: 'no company', account: null, companyError: { response: { status: 404 } }, expectedActive: false, companyCalls: 1 },
  { name: 'account HTTP 503', accountError: { response: { status: 503 } }, rejects: true, companyCalls: 0 },
  { name: 'account HTTP 401', accountError: { response: { status: 401 } }, rejects: true, companyCalls: 0 },
  { name: 'account timeout', accountError: { code: 'ECONNABORTED' }, rejects: true, companyCalls: 0 },
  { name: 'company network failure', account: null, companyError: { response: { status: 503 } }, rejects: true, companyCalls: 1 },
]) {
  test(`shared Pro access distinguishes subscription status from errors: ${scenario.name}`, async () => {
    const source = fs.readFileSync(path.join(__dirname, '../services/api.js'), 'utf8');
    const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { sourceType: 'module', plugins: ['jsx'] } });
    const traverse = require('@babel/traverse').default;
    let callback;
    traverse(ast, { VariableDeclarator(declaration) { if (declaration.node.id.name === 'getMyProAccess') callback = declaration.node.init; } });
    let companyCalls = 0;
    const run = vm.runInNewContext(`(${source.slice(callback.start, callback.end)})`, {
      getAccountSubscription: async () => { if (scenario.accountError) throw scenario.accountError; return scenario.account; },
      getMyCompany: async () => { companyCalls += 1; if (scenario.companyError) throw scenario.companyError; return scenario.company; },
      getCompanySubscription: async () => scenario.subscription,
    });
    if (scenario.rejects) await assert.rejects(run());
    else {
      const result = await run();
      assert.equal(result.hasActiveSubscription, scenario.expectedActive);
      if (scenario.company) assert.equal(result.companyId, scenario.company._id);
    }
    assert.equal(companyCalls, scenario.companyCalls);
  });
}

for (const file of ['HomeScreen.js', 'ProHomeScreen.js']) {
  test(`${file} keeps Settings in the drawer without a duplicate Profile entry`, () => {
    const source = fs.readFileSync(path.join(__dirname, '../screens', file), 'utf8');
    const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { sourceType: 'module', plugins: ['jsx'] } });
    const traverse = require('@babel/traverse').default;
    const keys = [];
    traverse(ast, { ObjectProperty(node) {
      if (node.node.key.name === 'key' && node.node.value.type === 'StringLiteral') keys.push(node.node.value.value);
    } });
    assert.ok(keys.includes('settings'));
    assert.equal(keys.includes('profile'), false);
  });
}

test('user drawer opens the searchable Help center and keeps support actions reachable', () => {
  const homeSource = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
  const supportSource = fs.readFileSync(path.join(__dirname, '../screens/SupportCenterScreen.js'), 'utf8');
  assert.match(homeSource, /key: 'support-center'/);
  assert.match(homeSource, /openScreenFromDrawer\('SupportCenter', \{ audience: 'client' \}\)/);
  assert.match(supportSource, /const HELP_ARTICLES =/);
  assert.match(supportSource, /value=\{helpSearch\}/);
  assert.match(supportSource, /openSupportView\('new-ticket'\)/);
  assert.match(supportSource, /openSupportView\('tickets'\)/);
});

function load(file, modules) {
  const code = babel.transformSync(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    babelrc: false, configFile: false,
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs'), require.resolve('@babel/plugin-transform-react-jsx')],
  }).code;
  const moduleUnderTest = { exports: {} };
  class TestFormData {
    constructor() { this.values = new Map(); }
    append(key, value) { this.values.set(key, value); }
    get(key) { return this.values.get(key); }
  }
  vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, console, FormData: TestFormData, require: (name) => {
    assert.ok(name in modules, `Missing module: ${name}`);
    return modules[name];
  } });
  return moduleUnderTest.exports.default;
}

function elements(node, predicate, found = []) {
  if (Array.isArray(node)) node.forEach((child) => elements(child, predicate, found));
  else if (node && typeof node === 'object') {
    if (predicate(node)) found.push(node);
    elements(node.children, predicate, found);
  }
  return found;
}

function modulesForTest() {
  const user = { name: 'Test User', email: 'test@example.test', firebaseUid: 'firebase-1' };
  return {
    react: { createElement: (type, props, ...children) => ({ type, props: props || {}, children }), useState: (initial) => [initial, () => {}], useEffect: () => {} },
    'react-native': { ...Object.fromEntries(['ActivityIndicator', 'Alert', 'Image', 'ScrollView', 'SafeAreaView', 'Text', 'TextInput', 'TouchableOpacity', 'View'].map((name) => [name, name])), Alert: { alert: () => {} }, StyleSheet: { create: (styles) => styles } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-status-bar': { StatusBar: 'StatusBar' },
    'expo-constants': { expoConfig: { version: '1.0.0' } },
    'expo-image-picker': {},
    'lucide-react-native': Object.fromEntries(['ArrowLeft', 'Check', 'ChevronDown', 'ChevronRight', 'Globe', 'Info', 'Palette', 'UserRound'].map((name) => [name, name])),
    '@react-navigation/native': { useNavigation: () => ({ navigate: () => {}, replace: () => {}, goBack: () => {} }) },
    '../context/UserContext': { useUser: () => ({ user, isGuest: false, updateUserProfile: async () => {}, refreshUserProfile: async () => null }) },
    '../context/LanguageContext': { useLanguage: () => ({ language: 'en', activeLanguage: 'en', languagePreference: 'system', supportedLanguages: ['fr', 'en', 'es', 'pt', 'zh', 'hi', 'ar', 'bn', 'ru', 'ja', 'de', 'id', 'ur'], setLanguage: () => {}, t: (key, fallback) => ({ settingsTitle: 'Settings', language: 'Language', english: 'English', profileTitle: 'Edit profile' })[key] || fallback || key }) },
    '../context/ThemeContext': { THEMES: { goon: { label: { en: 'GoOn', fr: 'GoOn' } } }, useTheme: () => ({ themeKey: 'goon', isDark: false, colors: { pink: '#8B2FC9', tint: '#EADCFB', tintText: '#5B1C8A' } }) },
    '../constants/designTokens': { GOON_DESIGN_TOKENS: { color: { light: { background: '#F6F5F7', surface: '#FFFFFF', surfaceRaised: '#F0EEF2', text: '#19171D', textMuted: '#68636F', border: '#E3E0E7' } } } },
    '../components/ThemePicker': { __esModule: true, default: 'ThemePicker' },
    '../components/AuthPromptModal': { __esModule: true, default: 'AuthPromptModal' },
    '../components/UserLocationSelector': { __esModule: true, default: 'UserLocationSelector' },
    '../services/firebase': { auth: { currentUser: { uid: 'firebase-1' } } },
    '../services/api': { updateMyProfile: async () => user },
    '../env': { API_URL: 'https://api.example' },
    '../utils/profileUtils': { resolveAvatarUri: () => '', isLocalAssetUri: () => false, sanitizeAvatarForServer: () => null, inferAvatarFileName: () => '', inferAvatarMimeType: () => '' },
  };
}

test('settings opens the existing Profile route', () => {
  const modules = modulesForTest();
  const calls = [];
  modules['@react-navigation/native'].useNavigation = () => ({ navigate: (...args) => calls.push(args) });
  const Screen = load('screens/SettingsScreen.js', modules);
  const profile = elements(Screen({}), (node) => node.props.accessibilityLabel === 'Profile')[0];
  assert.ok(profile);
  profile.props.onPress();
  assert.equal(calls[0][0], 'Profile');
});

test('settings preserves all supported languages and the system preference', () => {
  const modules = modulesForTest();
  let stateIndex = 0;
  modules.react.useState = (initial) => [[false, true, true][stateIndex++] ?? initial, () => {}];
  const calls = [];
  const language = modules['../context/LanguageContext'].useLanguage();
  modules['../context/LanguageContext'].useLanguage = () => ({ ...language, setLanguage: (code) => calls.push(code) });
  const Screen = load('screens/SettingsScreen.js', modules);
  const tree = Screen({});
  const options = elements(tree, (node) => node.props.accessibilityRole === 'radio');
  assert.equal(options.length, 14);
  assert.equal(options.filter((node) => node.props.accessibilityState.checked).length, 1);
  options.find((node) => node.props.accessibilityLabel === 'English').props.onPress();
  assert.deepEqual(calls, ['en']);
  assert.equal(elements(tree, (node) => node.type === 'ThemePicker')[0].props.embedded, true);
});

test('professional settings uses the same organized screen in professional mode', () => {
  const modules = modulesForTest();
  modules['./SettingsScreen'] = { __esModule: true, default: 'SettingsScreen' };
  const Screen = load('screens/ProSettingsScreen.js', modules);
  assert.equal(Screen().props.professional, true);
});

for (const professional of [false, true]) {
  test(`settings preserves its existing guest access rule (${professional})`, () => {
    const modules = modulesForTest();
    const updates = [];
    const userContext = modules['../context/UserContext'].useUser();
    modules['../context/UserContext'].useUser = () => ({ ...userContext, isGuest: true });
    modules.react.useEffect = (effect) => effect();
    modules.react.useState = (initial) => [initial, (next) => updates.push(next)];
    const Screen = load('screens/SettingsScreen.js', modules);
    Screen({ professional });
    assert.equal(updates.includes(true), !professional);
  });
}

for (const embedded of [false, true]) {
  test(`theme picker preserves every theme and selection (${embedded})`, () => {
    const modules = modulesForTest();
    const themeContext = modules['../context/ThemeContext'];
    const colors = { background: '#100D13', border: '#302B35', surface: '#19151D', pink: '#8B2FC9', muted: '#A8A1AA' };
    themeContext.THEMES = Object.fromEntries(['goon', 'light', 'forest'].map((key) => [key, { label: { en: key, fr: key }, colors }]));
    const theme = themeContext.useTheme();
    const choices = [];
    themeContext.useTheme = () => ({ ...theme, setThemeKey: (key) => choices.push(key) });
    const Picker = load('components/ThemePicker.js', modules);
    const options = elements(Picker({ embedded }), (node) => node.type === 'TouchableOpacity');
    assert.equal(options.length, Object.keys(themeContext.THEMES).length);
    options.find((node) => node.props.accessibilityLabel === 'forest').props.onPress();
    assert.deepEqual(choices, ['forest']);
  });
}

for (const file of ['ProfileScreen.js', 'ProProfileScreen.js']) {
  test(`${file} includes location without adding GPS to the profile save payload`, async () => {
    const modules = modulesForTest();
    const values = ['Test User', 'test@example.test', 'Bio', ''];
    let stringIndex = 0;
    modules.react.useState = (initial) => [typeof initial === 'string' ? values[stringIndex++] : initial, () => {}];
    let payload;
    modules['../services/api'].updateMyProfile = async (value) => { payload = value; return { name: value.name }; };
    const Screen = load(`screens/${file}`, modules);
    const tree = Screen();
    assert.ok(elements(tree, (node) => node.type === 'UserLocationSelector')[0]);
    const save = elements(tree, (node) => node.type === 'TouchableOpacity' && node.props.disabled === false)[0];
    await save.props.onPress();
    assert.equal(payload.name, 'Test User');
    assert.equal(payload.email, 'test@example.test');
    assert.equal(payload.bio, 'Bio');
    assert.equal('latitude' in payload, false);
    assert.equal('longitude' in payload, false);
  });

  test(`${file} preserves the avatar multipart upload`, async () => {
    const modules = modulesForTest();
    const values = ['Test User', 'test@example.test', 'Bio', 'file:///avatar.jpg'];
    let stringIndex = 0;
    modules.react.useState = (initial) => [typeof initial === 'string' ? values[stringIndex++] : initial, () => {}];
    modules['../utils/profileUtils'].isLocalAssetUri = () => true;
    modules['../utils/profileUtils'].inferAvatarFileName = () => 'avatar.jpg';
    modules['../utils/profileUtils'].inferAvatarMimeType = () => 'image/jpeg';
    let payload;
    modules['../services/api'].updateMyProfile = async (value) => { payload = value; return { name: value.get('name') }; };
    const Screen = load(`screens/${file}`, modules);
    const save = elements(Screen(), (node) => node.type === 'TouchableOpacity' && node.props.disabled === false)[0];
    await save.props.onPress();
    assert.equal(payload.get('name'), 'Test User');
    assert.equal(payload.get('email'), 'test@example.test');
    assert.equal(payload.get('avatarFile').uri, 'file:///avatar.jpg');
    assert.equal(payload.get('avatarFile').type, 'image/jpeg');
    assert.equal(payload.get('latitude'), undefined);
  });

  test(`${file} provides a back action to return to settings`, () => {
    const modules = modulesForTest();
    let returned = false;
    modules['@react-navigation/native'].useNavigation = () => ({ goBack: () => { returned = true; } });
    const Screen = load(`screens/${file}`, modules);
    elements(Screen(), (node) => node.props.accessibilityLabel === 'Back')[0].props.onPress();
    assert.equal(returned, true);
  });
}
test('admin grace form confirms the selected plan and sends a bounded duration without Stripe actions', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../admin-web/src/App.jsx'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  let component;
  require('@babel/traverse').default(ast, { FunctionDeclaration(declaration) {
    if (declaration.node.id?.name === 'SubscriptionsPage') component = declaration.node;
  } });
  const code = babel.transformSync(`${source.slice(component.start, component.end)}; module.exports = SubscriptionsPage;`, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-react-jsx')] }).code;
  const moduleUnderTest = { exports: {} };
  const state = [];
  let index = 0;
  let confirmed = false;
  let refreshed = 0;
  const calls = [];
  const scope = {
    module: moduleUnderTest, React: { createElement: (type, props, ...children) => ({ type, props: props || {}, children }) },
    useState: (initial) => { const position = index++; if (!(position in state)) state[position] = initial; return [state[position], (next) => { state[position] = typeof next === 'function' ? next(state[position]) : next; }]; },
    useEffect: () => {}, useReload: () => [0, () => { refreshed += 1; }], previewMode: false,
    PageHeading: 'PageHeading', MetricCard: 'MetricCard', ErrorBanner: 'ErrorBanner', EmptyState: 'EmptyState', LoadingLine: 'LoadingLine', StatusTag: 'StatusTag',
    Plus: 'Plus', RefreshCw: 'RefreshCw', X: 'X', Save: 'Save', Search: 'Search', Activity: 'Activity', Check: 'Check', Clock3: 'Clock3', CreditCard: 'CreditCard',
    number: String, humanize: String, shortDate: String, window: { confirm: () => confirmed },
    apiRequest: async (...args) => { calls.push(args); return { success: true }; },
  };
  vm.runInNewContext(code, scope);
  const tokenUser = { getIdToken: async () => 'test-token' };
  const render = () => { index = 0; return moduleUnderTest.exports({ tokenUser }); };
  let tree = render();
  const heading = elements(tree, (node) => node.type === 'PageHeading')[0];
  elements(heading.props.action, (node) => node.type === 'button' && node.children.includes(' Accorder une période de grâce'))[0].props.onClick();
  const form = elements(render(), (node) => node.type === 'form')[0];
  const update = (label, value) => {
    const node = elements(elements(render(), (node) => node.type === 'form')[0], (node) => node.type === 'label' && node.children.includes(label))[0];
    elements(node, (child) => child.type === 'input' || child.type === 'select')[0].props.onChange({ target: { value } });
  };
  assert.ok(form);
  update('E-mail du compte GoOn', 'owner@example.test');
  update('Formule', 'business');
  update('Durée en jours', '14');
  update('Motif administratif', 'Assistance commerciale');
  const duration = elements(render(), (node) => node.type === 'input' && node.props.type === 'number')[0];
  assert.equal(duration.props.min, 1);
  assert.equal(duration.props.max, 90);
  await elements(render(), (node) => node.type === 'form')[0].props.onSubmit({ preventDefault() {} });
  assert.equal(calls.length, 0);
  confirmed = true;
  await elements(render(), (node) => node.type === 'form')[0].props.onSubmit({ preventDefault() {} });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/admin/subscriptions/grace');
  assert.equal(calls[0][1].body.plan, 'business');
  assert.equal(calls[0][1].body.days, 14);
  assert.equal(calls[0][1].body.email, 'owner@example.test');
  assert.equal(calls[0][1].method, 'POST');
  assert.equal(refreshed, 1);
  assert.equal(elements(render(), (node) => node.type === 'form').length, 0);
});
