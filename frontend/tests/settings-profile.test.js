const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

test('home banners wait 6 seconds and restart the timer when the displayed banner changes', () => {
  const source = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  const traverse = require('@babel/traverse').default;
  let duration;
  let effect;
  let dependencies;
  traverse(ast, {
    VariableDeclarator(declaration) {
      if (declaration.node.id.name === 'BANNER_AUTO_SCROLL_MS') duration = declaration.node.init.value;
    },
    CallExpression(call) {
      if (call.node.callee.name !== 'useFocusEffect') return;
      const callback = call.node.arguments[0];
      if (callback?.callee?.name !== 'useCallback' || !source.slice(callback.start, callback.end).includes('BANNER_AUTO_SCROLL_MS')) return;
      effect = callback.arguments[0];
      dependencies = callback.arguments[1].elements;
    },
  });
  assert.equal(duration, 6000);
  assert.ok(dependencies.some((dependency) => dependency.name === 'bannerIndex'));
  let tick;
  let delay;
  const transitions = [];
  const run = vm.runInNewContext(`(${source.slice(effect.start, effect.end)})`, {
    activeBanners: [{}, {}], bannerIsDraggingRef: { current: false }, bannerIsAnimatingRef: { current: false },
    bannerCurrentOffsetRef: { current: 0 }, bannerUserInteractedAtRef: { current: 0 }, BANNER_SNAP_INTERVAL: 100, BANNER_AUTO_SCROLL_MS: duration,
    animateBannerToIndex: (index) => transitions.push(index),
    setInterval: (callback, interval) => { tick = callback; delay = interval; return 1; },
    clearInterval: () => {}, bannerAutoAnimRef: { current: null }, bannerAutoDriver: { stopAnimation: () => {} },
  });
  const cleanup = run();
  assert.equal(delay, 6000);
  tick();
  assert.deepEqual(transitions, [1]);
  cleanup();
});

test('home banners ignore intermediate momentum events during automatic animation', () => {
  const source = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  const traverse = require('@babel/traverse').default;
  let handler;
  traverse(ast, { JSXOpeningElement(element) {
    if (element.node.name.type !== 'JSXMemberExpression' || element.node.name.object.name !== 'Animated' || element.node.name.property.name !== 'FlatList') return;
    const attribute = element.node.attributes.find((entry) => entry.name?.name === 'onMomentumScrollEnd');
    if (attribute && !handler) handler = attribute.value.expression;
  } });
  assert.ok(handler);
  const indices = [];
  const animating = { current: true };
  const offset = { current: 0 };
  const run = vm.runInNewContext(`(${source.slice(handler.start, handler.end)})`, {
    bannerIsAnimatingRef: animating, bannerCurrentOffsetRef: offset,
    BANNER_SNAP_INTERVAL: 100, activeBanners: [{}, {}, {}], setBannerIndex: (index) => indices.push(index),
  });
  run({ nativeEvent: { contentOffset: { x: 45 } } });
  assert.deepEqual(indices, []);
  animating.current = false;
  run({ nativeEvent: { contentOffset: { x: 100 } } });
  assert.deepEqual(indices, [1]);
  assert.equal(offset.current, 100);
});

test('home banners complete smooth transitions and honor reduced motion', () => {
  const source = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  const traverse = require('@babel/traverse').default;
  let callback;
  traverse(ast, { VariableDeclarator(declaration) {
    if (declaration.node.id.name === 'animateBannerToIndex') callback = declaration.node.init.arguments[0];
  } });
  assert.ok(callback);
  for (const reduceMotion of [false, true]) {
    const indices = [];
    const offsets = [];
    let animationConfig;
    const driver = { stopAnimation: () => {}, setValue: () => {} };
    const run = vm.runInNewContext(`(${source.slice(callback.start, callback.end)})`, {
      activeBanners: [{}, {}], BANNER_SNAP_INTERVAL: 100, reduceMotion,
      bannerCurrentOffsetRef: { current: 0 }, bannerIsAnimatingRef: { current: false }, bannerAutoAnimRef: { current: null },
      bannerListRef: { current: { scrollToOffset: (value) => offsets.push(value.offset) } }, bannerAutoDriver: driver,
      setBannerIndex: (index) => indices.push(index), Easing: { cubic: () => {}, inOut: () => () => {} },
      Animated: { timing: (_driver, config) => { animationConfig = config; return { start: (done) => done({ finished: true }) }; } },
    });
    run(1);
    assert.deepEqual(indices, [1]);
    if (reduceMotion) {
      assert.deepEqual(offsets, [100]);
      assert.equal(animationConfig, undefined);
    } else {
      assert.equal(animationConfig.toValue, 100);
      assert.equal(animationConfig.duration, 560);
    }
  }
});

test('home banner button stays anchored to the bottom when its text is hidden', () => {
  const source = fs.readFileSync(path.join(__dirname, '../screens/HomeScreen.js'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  const layout = {};
  require('@babel/traverse').default(ast, { ObjectProperty(property) {
    const name = property.node.key.name;
    if (['bannerContent', 'bannerBottomRow'].includes(name) && property.node.value.type === 'ObjectExpression') {
      layout[name] = Object.fromEntries(property.node.value.properties.map((entry) => [entry.key.name, entry.value.value]));
    }
  } });
  assert.equal(layout.bannerContent.flex, 1);
  assert.equal(layout.bannerBottomRow.marginTop, 'auto');
});

for (const screen of ['HomeScreen.js', 'ProHomeScreen.js']) {
  test(`${screen} expands ad media in one native modal and returns to the detail sheet`, () => {
    const source = fs.readFileSync(path.join(__dirname, '../screens', screen), 'utf8');
    const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
    const modals = [];
    require('@babel/traverse').default(ast, { JSXOpeningElement(element) {
      if (element.node.name.name !== 'Modal') return;
      const visible = element.node.attributes.find((attribute) => attribute.name?.name === 'visible')?.value?.expression;
      if (visible && /bannerDetails|bannerMediaViewer/.test(source.slice(visible.start, visible.end))) modals.push(element.node);
    } });
    assert.equal(modals.length, 1);
    const visible = modals[0].attributes.find((attribute) => attribute.name?.name === 'visible').value.expression;
    const close = modals[0].attributes.find((attribute) => attribute.name?.name === 'onRequestClose').value.expression;
    const sheet = { title: 'Ad' };
    const closeViewer = () => {};
    const closeDetails = () => {};
    for (const [bannerDetails, bannerMediaViewer, expected] of [[null, null, false], [sheet, null, true], [sheet, { url: 'image.jpg' }, true], [null, { url: 'image.jpg' }, true]]) {
      const context = { bannerDetails, bannerMediaViewer, closeBannerMediaViewer: closeViewer, closeBannerDetails: closeDetails };
      assert.equal(vm.runInNewContext(source.slice(visible.start, visible.end), context), expected);
      assert.equal(vm.runInNewContext(source.slice(close.start, close.end), context), bannerMediaViewer ? closeViewer : closeDetails);
    }
  });

  test(`${screen} hides banner preview elements independently and preserves legacy defaults`, () => {
    const source = fs.readFileSync(path.join(__dirname, '../screens', screen), 'utf8');
    const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
    let component;
    require('@babel/traverse').default(ast, { FunctionDeclaration(declaration) {
      if (declaration.node.id?.name === 'BannerCard') component = declaration.node;
    } });
    assert.ok(component);
    const code = babel.transformSync(`${source.slice(component.start, component.end)}; module.exports = BannerCard;`, {
      babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-react-jsx')],
    }).code;
    const moduleUnderTest = { exports: {} };
    const animatedValue = { interpolate: () => 0 };
    vm.runInNewContext(code, {
      module: moduleUnderTest,
      React: { createElement: (type, props, ...children) => ({ type, props: props || {}, children }) },
      Animated: {
        View: 'AnimatedView',
        Value: class { interpolate() { return 0; } },
        timing: () => ({ start: (callback) => callback?.({ finished: true }) }),
        multiply: () => 1,
      },
      Easing: { out: (value) => value, inOut: (value) => value, cubic: 'cubic', quad: 'quad', linear: 'linear' },
      useRef: () => ({ current: animatedValue }), useEffect: () => {},
      View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity', Pressable: 'Pressable', Image: 'Image', ImageBackground: 'ImageBackground', BannerVideo: 'BannerVideo', ArrowRight: 'ArrowRight',
      styles: {}, StyleSheet: { absoluteFill: {} }, GOON_LOGO_ICON: 'goon-logo', BannerScrim: 'BannerScrim', BANNER_CARD_WIDTH: 320, BANNER_SNAP_INTERVAL: 100, INLINE_BANNER_VIDEO_ENABLED: true, API_URL: 'https://api.example',
      resolveAvatarUri: (uri) => uri, isSafeHttpUrl: () => true, getCachedBannerMediaUri: () => '',
    });
    const BannerCard = moduleUnderTest.exports;
    const item = { title: 'Banner title', subtitle: 'Banner subtitle', price: '$400', mediaUrl: 'https://api.example/banner.jpg', mediaType: 'image' };
    const render = (displayOptions) => BannerCard({ item: { ...item, displayOptions }, index: 0, scrollX: animatedValue, canManage: false, ctaLabel: 'Discover' });
    const hasText = (tree, value) => elements(tree, (node) => node.type === 'Text' && node.children.includes(value)).length > 0;
    const fields = { title: item.title, subtitle: item.subtitle, price: item.price, button: 'Discover' };
    // A banner with a poster only shows the poster: no text and no button on top of it.
    const poster = render(undefined);
    assert.equal(elements(poster, (node) => node.type === 'ImageBackground').length, 1);
    // App Store style card: title, subtitle and button sit on the poster, the price does not.
    for (const value of [fields.title, fields.subtitle, fields.button]) assert.equal(hasText(poster, value), true);
    assert.equal(hasText(poster, fields.price), false);
    // Without a poster, the colored card keeps title, subtitle, price and button.
    const noPoster = (displayOptions = {}) => render({ media: false, ...displayOptions });
    for (const value of Object.values(fields)) assert.equal(hasText(noPoster(), value), true);
    for (const field of ['title', 'subtitle', 'price', 'button']) {
      const tree = noPoster({ [field]: false });
      for (const [textField, value] of Object.entries(fields)) assert.equal(hasText(tree, value), textField !== field);
      assert.equal(elements(tree, (node) => node.type === 'ImageBackground').length, 0);
    }
    const hidden = noPoster({ title: false, subtitle: false, price: false, button: false });
    assert.equal(elements(hidden, (node) => node.type === 'Text' || node.type === 'TouchableOpacity' || node.type === 'ImageBackground').length, 0);
  });

  test(`${screen} starts banner video when ready and stops retrying when inactive`, () => {
    const source = fs.readFileSync(path.join(__dirname, '../screens', screen), 'utf8');
    const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
    const traverse = require('@babel/traverse').default;
    let effect;
    let playsInline = false;
    traverse(ast, { FunctionDeclaration(component) {
      if (component.node.id?.name !== 'BannerVideo') return;
      component.traverse({
        CallExpression(call) {
          if (call.node.callee.name === 'useEffect' && source.slice(call.node.start, call.node.end).includes("addListener('statusChange'")) effect = call.node.arguments[0];
        },
        JSXOpeningElement(element) {
          if (element.node.name.name === 'VideoView') playsInline = element.node.attributes.some((attribute) => attribute.name?.name === 'playsInline');
        },
      });
    } });
    assert.ok(effect);
    assert.equal(playsInline, true);
    for (const isActive of [true, false]) {
      let callback;
      let plays = 0;
      let pauses = 0;
      let removed = false;
      const player = {
        addListener: (_event, listener) => { callback = listener; return { remove: () => { removed = true; } }; },
        play: () => { plays += 1; },
        pause: () => { pauses += 1; },
      };
      const run = vm.runInNewContext(`(${source.slice(effect.start, effect.end)})`, {
        uri: 'https://example.com/video.mp4', player, looping: true, muted: true, autoPlay: true, isActive, startAtBeginning: false, safePlayerCall: (operation) => operation(),
      });
      const cleanup = run();
      callback({ status: 'readyToPlay' });
      assert.equal(plays, isActive ? 2 : 0);
      assert.equal(pauses, isActive ? 0 : 1);
      assert.equal(player.loop, true);
      assert.equal(player.muted, true);
      cleanup();
      assert.equal(removed, true);
    }
  });
}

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
    const validatedAccess = [];
    let accessCalls = 0;
    const run = vm.runInNewContext(`(${source.slice(callback.start, callback.end)})`, {
      isGuest: Boolean(scenario.guest), isSwitchingMode: false, isProMode: false, activeLanguage: 'en',
      closeDrawer: () => {}, setIsSwitchingMode: () => {},
      navigation: { navigate: (...args) => navigations.push(args) },
      getMyProAccess: async () => { accessCalls += 1; if (scenario.error) throw new Error('HTTP 503'); return scenario.access; },
      onProAccessValidated: (access) => validatedAccess.push(access),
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
    assert.equal(validatedAccess.length, scenario.expected === 'ProHome' ? 1 : 0);
    if (scenario.expected === 'ProHome') assert.equal(validatedAccess[0].companyId, scenario.access.companyId);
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
    PageHeading: 'PageHeading', MetricCard: 'MetricCard', ErrorBanner: 'ErrorBanner', EmptyState: 'EmptyState', LoadingLine: 'LoadingLine', StatusTag: 'StatusTag', FilterDropdown: 'FilterDropdown',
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
    const control = elements(node, (child) => child.type === 'input' || child.type === 'select' || child.type === 'FilterDropdown')[0]
    if (control.type === 'FilterDropdown') control.props.onChange(value)
    else control.props.onChange({ target: { value } })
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

test('admin Rewards fields stay labeled and the live example respects the points cap', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../admin-web/src/App.jsx'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  let component;
  require('@babel/traverse').default(ast, { FunctionDeclaration(declaration) {
    if (declaration.node.id?.name === 'RewardsPage') component = declaration.node;
  } });
  const code = babel.transformSync(`${source.slice(component.start, component.end)}; module.exports = RewardsPage;`, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-react-jsx')] }).code;
  const moduleUnderTest = { exports: {} };
  const state = [];
  let index = 0;
  const scope = {
    module: moduleUnderTest, React: { createElement: (type, props, ...children) => ({ type, props: props || {}, children }) },
    useState: (initial) => { const position = index++; if (!(position in state)) state[position] = initial; return [state[position], (next) => { state[position] = typeof next === 'function' ? next(state[position]) : next; }]; },
    useEffect: () => {}, useReload: () => [0, () => {}], previewMode: false,
    PageHeading: 'PageHeading', ErrorBanner: 'ErrorBanner', EmptyState: 'EmptyState', RewardsRecoveryPanel: 'RewardsRecoveryPanel', RewardsClaimsPanel: 'RewardsClaimsPanel',
    RefreshCw: 'RefreshCw', Save: 'Save', Users: 'Users', Gift: 'Gift', ArrowUpRight: 'ArrowUpRight', ShoppingBag: 'ShoppingBag',
  };
  vm.runInNewContext(code, scope);
  const render = () => { index = 0; return moduleUnderTest.exports({ tokenUser: {} }); };
  const field = (tree, id) => elements(tree, (node) => node.type === 'input' && node.props.id === id)[0];
  let tree = render();
  assert.equal(elements(tree, (node) => node.type === 'label' && node.props.htmlFor === 'rewards-rate').length, 1);
  assert.equal(elements(tree, (node) => node.type === 'label' && node.props.htmlFor === 'rewards-cap').length, 1);
  assert.equal(field(tree, 'rewards-rate').props['aria-describedby'], 'rewards-rate-help');
  assert.ok(elements(tree, (node) => node.type === 'strong' && node.children.includes('10 currency units = 10 points')).length);
  field(tree, 'rewards-rate').props.onChange({ target: { value: '5' } });
  tree = render();
  field(tree, 'rewards-cap').props.onChange({ target: { value: '12' } });
  tree = render();
  assert.ok(elements(tree, (node) => node.type === 'strong' && node.children.includes('10 currency units = 12 points')).length);
  field(tree, 'rewards-rate').props.onChange({ target: { value: '' } });
  tree = render();
  assert.ok(elements(tree, (node) => node.type === 'strong' && node.children.includes('Enter valid values to see an example.')).length);
});

test('admin support ticket header keeps the mobile back action separate and labels its status', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../admin-web/src/App.jsx'), 'utf8');
  const styles = fs.readFileSync(path.join(__dirname, '../../admin-web/src/App.css'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  let heading;
  let backButton;
  require('@babel/traverse').default(ast, { JSXElement(element) {
    const attributes = element.node.openingElement.attributes;
    const className = attributes.find((attribute) => attribute.name?.name === 'className')?.value?.value;
    if (className === 'support-detail-heading') heading = element.node;
    if (className === 'mobile-detail-back support-detail-back') backButton = element.node;
  } });
  assert.ok(heading);
  assert.ok(backButton);
  assert.ok(backButton.end < heading.start);
  assert.match(source.slice(heading.start, heading.end), /SUPPORT_STATUS_LABELS\[selectedTicket\.status\]/);
  assert.match(source, /awaiting_support: 'À traiter'/);
  assert.match(styles, /\.mobile-detail-back\s*\{\s*display:\s*none/);
  assert.match(styles, /\.mobile-detail-back\s*\{[^}]*display:\s*inline-flex/);
  assert.match(styles, /\.support-detail-heading\s*\{\s*flex-direction:\s*column/);
});

test('admin account and order details use the responsive back action and readable statuses', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../admin-web/src/App.jsx'), 'utf8');
  const styles = fs.readFileSync(path.join(__dirname, '../../admin-web/src/App.css'), 'utf8');
  const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  const components = {};
  require('@babel/traverse').default(ast, { FunctionDeclaration(declaration) {
    if (['OrdersPage', 'UsersPage'].includes(declaration.node.id?.name)) components[declaration.node.id.name] = source.slice(declaration.node.start, declaration.node.end);
  } });
  assert.match(components.OrdersPage, /className="mobile-detail-back"/);
  assert.match(components.OrdersPage, /ORDER_STATUS_LABELS\[selectedOrder\.status\]/);
  assert.match(components.OrdersPage, /ORDER_CHANNEL_LABELS\[selectedOrder\.channel\]/);
  assert.match(components.UsersPage, /className="mobile-detail-back"/);
  assert.match(components.UsersPage, /ACCOUNT_STATUS_LABELS\[selectedUser\.adminAccessStatus \|\| 'active'\]/);
  assert.match(styles, /\.mobile-detail-back\s*\{\s*display:\s*none/);
  assert.match(styles, /\.order-detail-heading\s*\{\s*flex-direction:\s*column/);
  assert.match(styles, /\.user-detail-head\s*\{\s*flex-wrap:\s*wrap/);
});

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
  vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, console, URL, FormData: TestFormData, require: (name) => {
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
    react: { createElement: (type, props, ...children) => ({ type, props: props || {}, children }), useState: (initial) => [initial, () => {}], useEffect: () => {}, useRef: (initial) => ({ current: initial }) },
    'react-native': { ...Object.fromEntries(['ActivityIndicator', 'Alert', 'Image', 'ScrollView', 'SafeAreaView', 'Text', 'TextInput', 'TouchableOpacity', 'View', 'RefreshControl'].map((name) => [name, name])), Alert: { alert: () => {} }, Animated: { View: 'AnimatedView', Value: class { constructor(value) { this.value = value; } setValue(value) { this.value = value; } }, timing: () => ({ start: () => {} }) }, Easing: { out: () => () => {}, cubic: () => {} }, StyleSheet: { create: (styles) => styles } },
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
    '../components/TopStrip': { __esModule: true, default: 'TopStrip' },
    '../components/UserLocationSelector': { __esModule: true, default: 'UserLocationSelector' },
    '../services/firebase': { auth: { currentUser: { uid: 'firebase-1' } } },
    '../services/api': { updateMyProfile: async () => user, uploadMediaAssetIfEnabled: async () => null },
    '../env': { API_URL: 'https://api.example' },
    '../utils/profileUtils': { resolveAvatarUri: () => '', isLocalAssetUri: () => false, sanitizeAvatarForServer: () => null, inferAvatarFileName: () => '', inferAvatarMimeType: () => '' },
    '../utils/bannerMediaCache': { getCachedBannerMediaUri: () => '', videoPosterUrl: () => '' },
  };
}

function supportFixture({ language = 'en', guest = false, dark } = {}) {
  const modules = modulesForTest();
  const tokenSource = fs.readFileSync(path.join(__dirname, '../constants/designTokens.js'), 'utf8');
  const tokenCode = babel.transformSync(tokenSource, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
  const tokenModule = { exports: {} };
  vm.runInNewContext(tokenCode, { module: tokenModule, exports: tokenModule.exports });
  modules['../constants/designTokens'] = tokenModule.exports;
  if (dark !== undefined) {
    const tokens = tokenModule.exports.GOON_DESIGN_TOKENS;
    const palette = tokens.color[dark ? 'dark' : 'light'];
    modules['../context/ThemeContext'].useTheme = () => ({ isDark: dark, colors: {
      background: palette.background, surface: palette.surface, surfaceRaised: palette.surfaceRaised,
      border: palette.border, text: palette.text, muted: palette.textMuted,
      pink: tokens.color.brand, tint: palette.surfaceRaised, tintText: dark ? palette.text : tokens.color.brandPressed,
    } });
  }
  const state = [];
  let stateIndex = 0;
  const destinations = [];
  Object.assign(modules.react, {
    useMemo: (callback) => callback(), useCallback: (callback) => callback,
    useState: (initial) => {
      const index = stateIndex++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    },
  });
  modules['@react-navigation/native'].useFocusEffect = () => {};
  modules['../context/UserContext'].useUser = () => ({ user: { _id: 'user' }, isGuest: guest });
  modules['../context/LanguageContext'].useLanguage = () => ({ activeLanguage: language });
  Object.assign(modules['react-native'], { Pressable: 'Pressable', Linking: {} });
  modules['expo-document-picker'] = {};
  modules['expo-file-system/legacy'] = {};
  modules['expo-sharing'] = {};
  modules['lucide-react-native'] = Object.fromEntries(['ArrowLeft', 'Bell', 'Building2', 'ChevronRight', 'ClipboardList', 'Compass', 'CreditCard', 'LifeBuoy', 'MessageCircle', 'Minus', 'PackageCheck', 'Paperclip', 'Plus', 'Search', 'SearchX', 'Send', 'UserRound', 'X'].map((name) => [name, name]));
  const Screen = load('screens/SupportCenterScreen.js', modules);
  const navigation = { navigate: (name) => destinations.push(name), canGoBack: () => true, goBack: () => destinations.push('back') };
  return { render: () => { stateIndex = 0; return Screen({ navigation, route: {} }); }, destinations };
}

for (const language of ['fr', 'en']) {
  test(`Pro loyalty shows a collapsible rewards guide by default (${language})`, () => {
    const modules = modulesForTest();
    const tokenSource = fs.readFileSync(path.join(__dirname, '../constants/designTokens.js'), 'utf8');
    const tokenCode = babel.transformSync(tokenSource, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
    const tokenModule = { exports: {} };
    vm.runInNewContext(tokenCode, { module: tokenModule, exports: tokenModule.exports });
    modules['../constants/designTokens'] = tokenModule.exports;
    modules['../context/LanguageContext'].useLanguage = () => ({ activeLanguage: language });
    modules['@react-navigation/native'].useFocusEffect = () => {};
    Object.assign(modules.react, { useCallback: (callback) => callback, useMemo: (callback) => callback() });
    const state = [{ recentTransactions: [] }, [], null, '', false, false, '', true];
    let stateIndex = 0;
    modules.react.useState = () => {
      const index = stateIndex++;
      return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    };
    Object.assign(modules['react-native'], { FlatList: 'FlatList', Pressable: 'Pressable' });
    modules['lucide-react-native'] = Object.fromEntries(['Check', 'ChevronDown', 'Gift', 'Plus', 'Save', 'Trash2'].map((name) => [name, name]));
    const Screen = load('screens/ProLoyaltyScreen.js', modules);
    const header = (business = {}) => {
      stateIndex = 0;
      const tree = Screen({ companyId: 'company-1', ...business });
      return elements(tree, (node) => node.type === 'FlatList')[0].props.ListHeaderComponent;
    };
    let content = header();
    for (const [business, expected] of [
      [{ isRestaurantCompany: true }, language === 'fr' ? 'boisson ou un dessert' : 'drink or dessert'],
      [{ isRetailCompany: true }, language === 'fr' ? 'accessoire ou un produit' : 'accessory or product'],
      [{ isBeautyCompany: true }, language === 'fr' ? 'soin complémentaire' : 'complimentary treatment'],
      [{}, language === 'fr' ? 'produit ou un avantage' : 'product or benefit'],
    ]) {
      assert.ok(elements(header(business), (node) => node.type === 'Text' && node.children.some((child) => typeof child === 'string' && child.includes(expected))).length);
    }
    const toggle = elements(content, (node) => node.type === 'Pressable' && node.props.accessibilityState)[0];
    assert.equal(toggle.props.accessibilityState.expanded, true);
    assert.ok(elements(content, (node) => node.type === 'Text' && node.children.some((child) => typeof child === 'string' && child.includes('30 minutes'))).length);
    toggle.props.onPress();
    content = header();
    assert.equal(elements(content, (node) => node.type === 'Pressable' && node.props.accessibilityState)[0].props.accessibilityState.expanded, false);
    assert.equal(elements(content, (node) => node.type === 'Text' && node.children.some((child) => typeof child === 'string' && child.includes('30 minutes'))).length, 0);
  });

  test(`GoOn Rewards explains the redemption flow and displays each offer once (${language})`, () => {
    const modules = modulesForTest();
    const tokenSource = fs.readFileSync(path.join(__dirname, '../constants/designTokens.js'), 'utf8');
    const tokenCode = babel.transformSync(tokenSource, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
    const tokenModule = { exports: {} };
    vm.runInNewContext(tokenCode, { module: tokenModule, exports: tokenModule.exports });
    modules['../constants/designTokens'] = tokenModule.exports;
    modules['../context/LanguageContext'].useLanguage = () => ({ activeLanguage: language });
    modules['@react-navigation/native'].useFocusEffect = () => {};
    modules.react.useCallback = (callback) => callback;
    const state = [{ availablePoints: 100 }, false, '', [{ _id: 'offer-1', title: 'Reward', pointsCost: 50 }], '', false];
    let stateIndex = 0;
    modules.react.useState = () => {
      const index = stateIndex++;
      return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    };
    Object.assign(modules['react-native'], { FlatList: 'FlatList', Pressable: 'Pressable' });
    modules['lucide-react-native'] = Object.fromEntries(['ArrowDownLeft', 'ArrowLeft', 'ArrowUpRight', 'ChevronDown', 'Gift', 'Sparkles', 'WalletCards'].map((name) => [name, name]));
    modules['expo-crypto'] = {};
    const Screen = load('screens/GoOnRewardsScreen.js', modules);
    const header = () => {
      stateIndex = 0;
      const tree = Screen({ navigation: { goBack() {} } });
      return elements(tree, (node) => node.type === 'FlatList')[0].props.ListHeaderComponent;
    };
    let content = header();
    assert.equal(elements(content, (node) => node.type === 'Text' && node.children.includes('Reward')).length, 1);
    const toggle = elements(content, (node) => node.type === 'Pressable' && node.props.accessibilityState)[0];
    assert.equal(toggle.props.accessibilityState.expanded, false);
    toggle.props.onPress();
    content = header();
    assert.equal(elements(content, (node) => node.type === 'Pressable' && node.props.accessibilityState)[0].props.accessibilityState.expanded, true);
    assert.ok(elements(content, (node) => node.type === 'Text' && node.children.some((child) => typeof child === 'string' && child.includes('30 minutes'))).length);
  });
}

test('GoOn Rewards shows debits as negative, filters history and hides an expired reservation code', () => {
  const modules = modulesForTest();
  const tokenSource = fs.readFileSync(path.join(__dirname, '../constants/designTokens.js'), 'utf8');
  const tokenCode = babel.transformSync(tokenSource, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
  const tokenModule = { exports: {} };
  vm.runInNewContext(tokenCode, { module: tokenModule, exports: tokenModule.exports });
  modules['../constants/designTokens'] = tokenModule.exports;
  modules['../context/LanguageContext'].useLanguage = () => ({ activeLanguage: 'en' });
  modules['@react-navigation/native'].useFocusEffect = () => {};
  modules.react.useCallback = (callback) => callback;
  modules['expo-crypto'] = {};
  Object.assign(modules['react-native'], { FlatList: 'FlatList', Pressable: 'Pressable' });
  const now = new Date().toISOString();
  const state = [
    {
      availablePoints: 70, lifetimeEarnedPoints: 100, lifetimeSpentPoints: 30, lifetimeExpiredPoints: 0, earnedThisWeek: 0,
      transactions: [
        { _id: 'tx-1', type: 'earn', points: 100, balanceAfter: 100, sourceType: 'paid_order', description: 'Order', createdAt: now },
        { _id: 'tx-2', type: 'adjust', direction: 'debit', points: 30, balanceAfter: 70, sourceType: 'admin', description: 'Correction', createdAt: now },
      ],
      activeRedemptions: [{ _id: 'res-1', offerId: 'offer-1', offerTitle: 'Coffee', companyName: 'Cafe', pointsSpent: 30, expiresAt: new Date(Date.now() - 60000).toISOString(), redemptionCode: 'SECRETCODE' }],
    },
    false, '', [], false, false, '', 'all', '', null, null, false, false, '', 'all', '',
  ];
  // indexes: 0 overview, 1 loading, 2 error, 3 offers, 4 guideOpen, 5 refreshing, 6 offersError, 7 historyFilter, 8 historySearch
  let stateIndex = 0;
  modules.react.useState = () => {
    const index = stateIndex++;
    return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
  };
  const Screen = load('screens/GoOnRewardsScreen.js', modules);
  const screen = () => { stateIndex = 0; return Screen({ navigation: { goBack() {} } }); };
  let tree = screen();
  let list = elements(tree, (node) => node.type === 'FlatList')[0];
  assert.equal(list.props.data.length, 2);
  const debitRow = list.props.renderItem({ item: list.props.data[1] });
  assert.ok(elements({ children: [debitRow] }, (node) => node.type === 'Text' && node.children.join('') === '-30').length);
  const header = list.props.ListHeaderComponent;
  assert.equal(elements(header, (node) => node.type === 'Text' && node.children.includes('SECRETCODE')).length, 0);
  assert.ok(elements(header, (node) => node.type === 'Text' && node.children.includes('Reservation expired')).length);
  state[7] = 'spend';
  tree = screen();
  list = elements(tree, (node) => node.type === 'FlatList')[0];
  assert.equal(list.props.data.length, 0);
  state[7] = 'earn';
  tree = screen();
  list = elements(tree, (node) => node.type === 'FlatList')[0];
  assert.equal(list.props.data.length, 1);
  assert.equal(list.props.data[0]._id, 'tx-1');
});

test('reward detail page changes its main action with availability and shows the reservation code and timer', () => {
  const modules = modulesForTest();
  const tokenSource = fs.readFileSync(path.join(__dirname, '../constants/designTokens.js'), 'utf8');
  const tokenCode = babel.transformSync(tokenSource, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
  const tokenModule = { exports: {} };
  vm.runInNewContext(tokenCode, { module: tokenModule, exports: tokenModule.exports });
  modules['../constants/designTokens'] = tokenModule.exports;
  modules['../context/LanguageContext'].useLanguage = () => ({ activeLanguage: 'en' });
  modules['@react-navigation/native'].useFocusEffect = () => {};
  modules.react.useCallback = (callback) => callback;
  Object.assign(modules['react-native'], {
    ScrollView: 'ScrollView', Pressable: 'Pressable',
    Animated: { View: 'AnimatedView', Value: class { constructor(value) { this.value = value; } setValue(value) { this.value = value; } interpolate() { return 1; } }, spring: () => ({ start: () => {} }) },
    Easing: { out: () => () => {}, cubic: () => {} },
    Share: { share: async () => ({}) },
  });
  modules['@react-native-async-storage/async-storage'] = { __esModule: true, default: { getItem: async () => null, setItem: async () => {} } };
  modules['expo-crypto'] = {};
  modules['../services/api'] = { getGoOnRewardOffer: async () => ({}), cancelGoOnRewardRedemption: async () => ({}), redeemGoOnRewardOffer: async () => ({}) };
  const baseOffer = {
    _id: 'offer-1', title: 'Coffee', description: 'Fresh coffee', pointsCost: 50, quantityRemaining: 3, availablePoints: 100,
    company: { _id: 'company-1', name: 'Cafe', openingHours: '9-18', address: '1 Main St' }, similar: [],
  };
  const state = [baseOffer, false, '', Date.now(), false, null, false];
  let stateIndex = 0;
  modules.react.useState = () => {
    const index = stateIndex++;
    return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
  };
  const Screen = load('screens/GoOnRewardDetailScreen.js', modules);
  const render = () => { stateIndex = 0; return Screen({ route: { params: { offerId: 'offer-1' } }, navigation: { goBack() {}, navigate() {}, push() {} } }); };
  const primary = (tree) => elements(tree, (node) => node.type === 'Pressable' && node.props.accessibilityState)[0];
  let button = primary(render());
  assert.equal(button.props.accessibilityLabel, 'Reserve now');
  assert.equal(button.props.accessibilityState.disabled, false);
  state[0] = { ...baseOffer, availablePoints: 10 };
  button = primary(render());
  assert.equal(button.props.accessibilityLabel, 'Not enough points');
  assert.equal(button.props.accessibilityState.disabled, true);
  state[0] = { ...baseOffer, quantityRemaining: 0 };
  button = primary(render());
  assert.equal(button.props.accessibilityLabel, 'Sold out');
  state[0] = baseOffer;
  state[5] = { _id: 'res-1', pointsSpent: 50, expiresAt: new Date(Date.now() + 600000).toISOString(), redemptionCode: 'CODE123' };
  const tree = render();
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.join('') === 'CODE123').length);
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.some((child) => typeof child === 'string' && child.includes('Expires in'))).length);
  button = primary(tree);
  assert.equal(button.props.accessibilityLabel, 'Already reserved');
  assert.equal(button.props.accessibilityState.disabled, true);
});

test('Rewards notification centre lists categories, unread count, filters and preferences', () => {
  const modules = modulesForTest();
  const tokenSource = fs.readFileSync(path.join(__dirname, '../constants/designTokens.js'), 'utf8');
  const tokenCode = babel.transformSync(tokenSource, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
  const tokenModule = { exports: {} };
  vm.runInNewContext(tokenCode, { module: tokenModule, exports: tokenModule.exports });
  modules['../constants/designTokens'] = tokenModule.exports;
  modules['../context/LanguageContext'].useLanguage = () => ({ activeLanguage: 'en' });
  modules['@react-navigation/native'].useFocusEffect = () => {};
  modules.react.useCallback = (callback) => callback;
  Object.assign(modules['react-native'], {
    FlatList: 'FlatList', Pressable: 'Pressable', Switch: 'Switch', RefreshControl: 'RefreshControl',
  });
  // The screen uses the JS switch (GoonSwitch) instead of the native Switch.
  modules['../components/GoonSwitch'] = 'GoonSwitch';
  modules['../services/api'] = {
    getGoOnRewardsNotifications: async () => ({ notifications: [], unreadCount: 0, pagination: { page: 1, pages: 1 } }),
    markGoOnRewardsNotificationRead: async () => ({}), markAllGoOnRewardsNotificationsRead: async () => ({}),
    deleteGoOnRewardsNotification: async () => ({}), deleteGoOnRewardsNotifications: async () => ({}),
    getGoOnRewardsPreferences: async () => ({}), updateGoOnRewardsPreferences: async () => ({}),
  };
  const items = [
    { _id: 'n1', title: 'Points received', message: '60 points', category: 'points', read: false, createdAt: new Date().toISOString() },
    { _id: 'n2', title: 'Reward reserved', message: 'Coffee', category: 'rewards', read: true, createdAt: new Date().toISOString() },
  ];
  const state = [items, false, '', 'all', '', false, 1, 1, 1, false, null, false, [], ''];
  let stateIndex = 0;
  modules.react.useState = () => {
    const index = stateIndex++;
    return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
  };
  const Screen = load('screens/GoOnRewardsNotificationsScreen.js', modules);
  const render = () => { stateIndex = 0; return Screen({ navigation: { goBack() {}, navigate() {} } }); };
  let tree = render();
  let list = elements(tree, (node) => node.type === 'FlatList')[0];
  let header = list.props.ListHeaderComponent;
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.join('') === '1').length);
  assert.ok(elements(header, (node) => node.type === 'Text' && node.children.includes('Mark all as read')).length);
  assert.equal(elements(header, (node) => node.type === 'GoonSwitch').length, 0);
  assert.deepEqual(list.props.data.map((row) => row.title), ['Points received', 'Reward reserved']);
  const row = list.props.renderItem({ item: list.props.data[1] });
  assert.ok(elements({ children: [row] }, (node) => node.type === 'Text' && node.children.includes('Reward reserved')).length);
  assert.equal(elements({ children: [row] }, (node) => node.type === 'Text' && node.children.includes('Read')).length, 0);

  state[10] = { rewardsPush: true, rewardsInApp: true, rewardsPromotions: false };
  tree = render();
  header = elements(tree, (node) => node.type === 'FlatList')[0].props.ListHeaderComponent;
  assert.equal(elements(header, (node) => node.type === 'GoonSwitch').length, 6);

  state[0] = [];
  state[3] = 'points';
  tree = render();
  list = elements(tree, (node) => node.type === 'FlatList')[0];
  const empty = list.props.ListEmptyComponent;
  assert.ok(elements(empty, (node) => node.type === 'Text' && node.children.includes('No notification matches this filter.')).length);
  assert.ok(elements(empty, (node) => node.type === 'Text' && node.children.includes('Clear filters')).length);

  state[3] = 'all';
  state[2] = 'Network down';
  tree = render();
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.includes('Network down')).length);
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.includes('Retry')).length);
});

test('missing points screen shows source states, request tracking and history updates', () => {
  const modules = modulesForTest();
  const tokenSource = fs.readFileSync(path.join(__dirname, '../constants/designTokens.js'), 'utf8');
  const tokenCode = babel.transformSync(tokenSource, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
  const tokenModule = { exports: {} };
  vm.runInNewContext(tokenCode, { module: tokenModule, exports: tokenModule.exports });
  modules['../constants/designTokens'] = tokenModule.exports;
  modules['../context/LanguageContext'].useLanguage = () => ({ activeLanguage: 'en' });
  modules['@react-navigation/native'].useFocusEffect = () => {};
  modules.react.useCallback = (callback) => callback;
  Object.assign(modules['react-native'], { ScrollView: 'ScrollView', Pressable: 'Pressable', RefreshControl: 'RefreshControl' });
  modules['../services/api'] = {
    getGoOnRewardsClaimSources: async () => [],
    getGoOnRewardsClaims: async () => ({ claims: [], pagination: { pages: 1 } }),
    createGoOnRewardsClaim: async () => ({ created: true, check: { status: 'pending_award' } }),
  };
  const sources = [
    { sourceType: 'order', sourceId: 'order-1', reference: 'O-1', amountMinor: 3000, currency: 'USD', createdAt: new Date().toISOString(), hasPoints: true, points: 60 },
    { sourceType: 'order', sourceId: 'order-2', reference: 'O-2', amountMinor: 1000, currency: 'USD', createdAt: new Date().toISOString(), hasPoints: false, claimPending: true },
    { sourceType: 'appointment', sourceId: 'appointment-1', reference: 'A-1', amountMinor: 2000, currency: 'USD', createdAt: new Date().toISOString(), hasPoints: false, claimPending: false },
  ];
  const claims = [{
    _id: 'claim-1', reference: 'O-3', sourceId: 'order-3', status: 'resolved', outcome: 'points_added', createdAt: new Date().toISOString(),
    updates: [{ status: 'pending', message: 'Received', at: new Date().toISOString() }, { status: 'resolved', message: 'Points added', at: new Date().toISOString() }],
  }];
  const state = [sources, claims, false, false, '', '', '', null, 'claim-1'];
  let stateIndex = 0;
  modules.react.useState = () => {
    const index = stateIndex++;
    return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
  };
  const Screen = load('screens/GoOnRewardsClaimsScreen.js', modules);
  const render = () => { stateIndex = 0; return Screen({ navigation: { goBack() {} } }); };
  let tree = render();
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.includes('Points received')).length);
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.includes('Verification in progress')).length);
  assert.equal(elements(tree, (node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Check A-1').length, 1);
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.includes('Resolved')).length);
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.some((child) => typeof child === 'string' && child.includes('Points added'))).length);
  state[0] = [];
  state[1] = [];
  tree = render();
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.includes('No recent paid operation.')).length);
  assert.ok(elements(tree, (node) => node.type === 'Text' && node.children.includes('No request sent.')).length);
});

for (const language of ['fr', 'en']) {
  test(`Help center presents support actions before questions and all six topics (${language})`, () => {
    const fixture = supportFixture({ language });
    const tree = fixture.render();
    const scroll = elements(tree, (node) => node.type === 'ScrollView')[0];
    const actions = elements(scroll.children[1], (node) => node.type === 'Pressable');
    assert.equal(actions.length, 2);
    assert.equal(actions[0].props.accessibilityLabel, language === 'fr' ? 'Contacter le support' : 'Contact support');
    assert.equal(actions[1].props.accessibilityLabel, language === 'fr' ? 'Mes demandes' : 'My requests');
    const topics = elements(scroll.children[2], (node) => node.type === 'Pressable');
    assert.equal(topics.length, 7);
    assert.equal(elements(tree, (node) => node.type === 'ScrollView' && node.props.horizontal).length, 0);
    assert.equal(elements(tree, (node) => node.type === 'StatusBar')[0].props.style, 'dark');
    actions[0].props.onPress();
    const form = fixture.render();
    const subject = elements(form, (node) => node.type === 'TextInput' && node.props.placeholder === (language === 'fr' ? 'Sujet' : 'Subject'))[0];
    assert.ok(subject);
    subject.props.onChangeText('Order question');
    elements(form, (node) => node.type === 'TextInput' && node.props.placeholder === (language === 'fr' ? 'Décrivez votre problème' : 'Describe your issue'))[0].props.onChangeText('Please check the status of my order.');
    const submit = elements(fixture.render(), (node) => node.props.accessibilityLabel === (language === 'fr' ? 'Envoyer la demande' : 'Send request'))[0];
    assert.equal(submit.props.disabled, false);
  });
}

test('Help center filters questions, expands answers and resets an empty search', () => {
  const fixture = supportFixture();
  let tree = fixture.render();
  elements(tree, (node) => node.props.accessibilityLabel === 'Search help articles')[0].props.onChangeText('refund');
  tree = fixture.render();
  const question = elements(tree, (node) => node.props.accessibilityLabel === 'Question about a payment or refund')[0];
  assert.ok(question);
  question.props.onPress();
  tree = fixture.render();
  assert.equal(elements(tree, (node) => node.props.accessibilityState?.expanded === true).length, 1);
  assert.ok(elements(tree, (node) => node.type === 'Minus').length);
  elements(tree, (node) => node.props.accessibilityLabel === 'Clear search')[0].props.onPress();
  tree = fixture.render();
  elements(tree, (node) => node.props.accessibilityLabel === 'Account')[0].props.onPress();
  tree = fixture.render();
  assert.equal(elements(tree, (node) => node.props.accessibilityState?.expanded !== undefined).length, 1);
  elements(tree, (node) => node.props.accessibilityLabel === 'Search help articles')[0].props.onChangeText('no-matching-help-question');
  tree = fixture.render();
  elements(tree, (node) => node.props.accessibilityLabel === 'Reset search')[0].props.onPress();
  assert.equal(elements(fixture.render(), (node) => node.props.accessibilityState?.expanded !== undefined).length, 6);
});

test('Help center keeps guest support actions behind sign-in', () => {
  const fixture = supportFixture({ guest: true });
  const tree = fixture.render();
  for (const label of ['Contact support', 'My requests']) elements(tree, (node) => node.props.accessibilityLabel === label)[0].props.onPress();
  assert.deepEqual(fixture.destinations, ['Login', 'Login']);
});

for (const dark of [false, true]) {
  test(`Help center uses GoOn brand and readable active-theme surfaces (dark=${dark})`, () => {
    const fixture = supportFixture({ dark });
    const tree = fixture.render();
    const expected = dark
      ? { background: '#100D13', surface: '#19151D', text: '#F8F5F7', status: 'light' }
      : { background: '#F6F5F7', surface: '#FFFFFF', text: '#19171D', status: 'dark' };
    assert.equal(tree.props.style.backgroundColor, expected.background);
    assert.equal(elements(tree, (node) => node.type === 'StatusBar')[0].props.style, expected.status);
    const contact = elements(tree, (node) => node.props.accessibilityLabel === 'Contact support')[0];
    assert.equal(contact.props.style.backgroundColor, '#8B2FC9');
    assert.equal(contact.props.style.borderRadius, 8);
    const search = elements(tree, (node) => node.props.accessibilityLabel === 'Search help articles')[0];
    assert.equal(search.props.style.color, expected.text);
    assert.equal(search.props.style.fontSize, 15);
    const account = elements(tree, (node) => node.props.accessibilityLabel === 'Account')[0];
    assert.equal(account.props.style[0].backgroundColor, expected.surface);
    account.props.onPress();
    const selected = elements(fixture.render(), (node) => node.props.accessibilityLabel === 'Account')[0];
    assert.equal(selected.props.style[1].borderColor, '#8B2FC9');
  });
}

test('ad details prioritize content, expand media and replace raw URLs with a working action', async () => {
  const modules = modulesForTest();
  const links = [];
  modules['react-native'].Pressable = 'Pressable';
  modules['react-native'].Linking = { openURL: async (url) => links.push(url) };
  modules['lucide-react-native'] = Object.fromEntries(['ArrowUpRight', 'Expand', 'ImageOff', 'RefreshCw', 'X'].map((name) => [name, name]));
  modules['../utils/profileUtils'].resolveAvatarUri = (uri) => uri;
  const Details = load('components/BannerDetailsContent.js', modules);
  const banner = { title: 'Doncreati', subtitle: 'Graphic design', price: '$400', mediaUrl: 'https://cdn.example/ad.jpg', mediaType: 'image', ctaUrl: 'https://www.example.com/catalog?campaign=ad', description: 'Our catalogue.', ownerId: { name: 'Don' }, createdAt: '2026-12-03T05:00:00Z', displayOptions: { title: false, price: false } };
  let closed = false;
  let expanded;
  const tree = Details({ banner, onClose: () => { closed = true; }, onOpenImage: (url) => { expanded = url; } });
  const texts = elements(tree, (node) => node.type === 'Text').flatMap((node) => node.children);
  assert.ok(texts.includes(banner.title));
  assert.ok(texts.includes(banner.price));
  assert.ok(texts.includes('example.com'));
  assert.ok(!texts.includes(banner.ctaUrl));
  assert.ok(!texts.some((text) => String(text).includes('Media type')));
  elements(tree, (node) => node.props.accessibilityLabel === 'Close')[0].props.onPress();
  assert.equal(closed, true);
  elements(tree, (node) => node.props.accessibilityLabel === 'Expand image')[0].props.onPress();
  assert.equal(expanded, banner.mediaUrl);
  await elements(tree, (node) => node.props.accessibilityRole === 'link')[0].props.onPress();
  assert.deepEqual(links, ['https://www.example.com/catalog?campaign=ad']);
});

test('ad details retain video controls and hide unsafe links and invalid dates', () => {
  const modules = modulesForTest();
  modules['react-native'].Pressable = 'Pressable';
  modules['lucide-react-native'] = Object.fromEntries(['ArrowUpRight', 'Expand', 'ImageOff', 'RefreshCw', 'X'].map((name) => [name, name]));
  modules['../utils/profileUtils'].resolveAvatarUri = (uri) => uri;
  const Details = load('components/BannerDetailsContent.js', modules);
  let video;
  const tree = Details({ banner: { title: 'Publicité Josita', mediaType: 'video', mediaUrl: 'https://cdn.example/ad.mp4', ctaUrl: 'javascript:alert(1)', createdAt: 'invalid' }, language: 'fr', renderVideo: (props) => { video = props; return null; } });
  assert.equal(video.nativeControls, true);
  assert.equal(video.contentFit, 'contain');
  assert.equal(video.uri, 'https://cdn.example/ad.mp4');
  assert.equal(elements(tree, (node) => node.props.accessibilityRole === 'link').length, 0);
  assert.ok(!elements(tree, (node) => node.type === 'Text').some((node) => node.children.includes('Invalid Date')));
  assert.ok(elements(tree, (node) => node.props.accessibilityLabel === 'Fermer').length);
});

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
    const values = file === 'ProfileScreen.js'
      ? ['Test User', 'test@example.test', 'Bio', '', 'file:///avatar.jpg']
      : ['Test User', 'test@example.test', 'Bio', 'file:///avatar.jpg'];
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

  test(`${file} uses a READY S3 avatar only when the server enables the media pipeline`, async () => {
    const modules = modulesForTest();
    const values = file === 'ProfileScreen.js'
      ? ['Test User', 'test@example.test', 'Bio', '', 'file:///avatar.jpg']
      : ['Test User', 'test@example.test', 'Bio', 'file:///avatar.jpg'];
    const selectedAsset = { uri: 'file:///avatar.jpg', fileName: 'avatar.jpg', mimeType: 'image/jpeg', fileSize: 512 };
    let stringIndex = 0;
    modules.react.useState = (initial) => [
      typeof initial === 'string' ? values[stringIndex++] : initial === null ? selectedAsset : initial,
      () => {},
    ];
    modules['../utils/profileUtils'].isLocalAssetUri = () => true;
    modules['../utils/profileUtils'].inferAvatarFileName = () => 'avatar.jpg';
    modules['../utils/profileUtils'].inferAvatarMimeType = () => 'image/jpeg';
    let uploadRequest;
    let savedPayload;
    modules['../services/api'].uploadMediaAssetIfEnabled = async (request) => {
      uploadRequest = request;
      return { mediaAssetId: 'media-1', url: 'https://ik.imagekit.io/goon/public/avatar.jpg' };
    };
    modules['../services/api'].updateMyProfile = async (payload) => { savedPayload = payload; return payload; };
    const Screen = load(`screens/${file}`, modules);
    const save = elements(Screen(), (node) => node.type === 'TouchableOpacity' && node.props.disabled === false)[0];
    await save.props.onPress();
    assert.equal(uploadRequest.asset.uri, 'file:///avatar.jpg');
    assert.equal(uploadRequest.asset.fileSize, 512);
    assert.equal(uploadRequest.purpose, 'avatar');
    assert.equal(savedPayload.avatarMediaAssetId, 'media-1');
    assert.equal(savedPayload.avatar, 'https://ik.imagekit.io/goon/public/avatar.jpg');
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