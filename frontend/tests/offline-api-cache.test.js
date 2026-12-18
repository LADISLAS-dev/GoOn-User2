const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../services/offlineApiCache.js'), 'utf8');
const code = babel.transformSync(source, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports });
const { createOfflineCacheAdapter, subscribeOfflineApiCache } = moduleUnderTest.exports;

function secureStorageFixture(isNative = true) {
  const disk = new Map();
  const keys = new Map();
  const storage = {
    getItem: async (key) => disk.get(key) ?? null,
    setItem: async (key, value) => { disk.set(key, value); },
    removeItem: async (key) => { disk.delete(key); },
    getAllKeys: async () => [...disk.keys()],
    multiRemove: async (removed) => removed.forEach((key) => disk.delete(key)),
  };
  const keyStore = { getItemAsync: async (key) => keys.get(key) ?? null, setItemAsync: async (key, value) => { keys.set(key, value); }, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'device-only' };
  const randomBytes = async (size) => require('node:crypto').randomBytes(size);
  const dependencies = {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
    'expo-secure-store': keyStore,
    'expo-crypto': { getRandomBytesAsync: randomBytes },
    'react-native': { Platform: { OS: isNative ? 'ios' : 'web' } },
    '@noble/ciphers/aes.js': require('@noble/ciphers/aes.js'),
    '@noble/ciphers/utils.js': require('@noble/ciphers/utils.js'),
  };
  const secureSource = fs.readFileSync(path.join(__dirname, '../services/secureStorage.js'), 'utf8');
  const secureCode = babel.transformSync(secureSource, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
  const secureModule = { exports: {} };
  vm.runInNewContext(secureCode, { module: secureModule, exports: secureModule.exports, require: (name) => dependencies[name] });
  const create = () => secureModule.exports.createSecureStorage({ storage, keyStore, randomBytes, isNative });
  return { create, disk, keys };
}

test('private storage encrypts data, keeps the key separate and survives restart', async () => {
  const state = secureStorageFixture();
  await state.create().setItem('user', '{"email":"private@example.test"}');
  assert.ok(!state.disk.get('user').includes('private@example.test'));
  assert.equal(state.keys.size, 1);
  assert.equal(await state.create().getItem('user'), '{"email":"private@example.test"}');
});

test('encrypted records cannot be altered or copied to another cache key', async () => {
  const state = secureStorageFixture();
  const secure = state.create();
  await secure.setItem('user', '{"private":true}');
  state.disk.set('@goon:api-cache:v1:other-user', state.disk.get('user'));
  assert.equal(await secure.getItem('@goon:api-cache:v1:other-user'), null);
  const envelope = JSON.parse(state.disk.get('user'));
  envelope.data = (envelope.data[0] === '0' ? '1' : '0') + envelope.data.slice(1);
  state.disk.set('user', JSON.stringify(envelope));
  assert.equal(await secure.getItem('user'), null);
});

test('legacy plaintext is migrated and private caches are purged without removing preferences', async () => {
  const state = secureStorageFixture();
  state.disk.set('user', '{"name":"Existing user"}');
  state.disk.set('@goon:api-cache:v1:user', '{}');
  state.disk.set('company_cache_private', '{}');
  state.disk.set('firebase:authUser:project', '{}');
  state.disk.set('app_language', 'fr');
  const secure = state.create();
  assert.equal(await secure.getItem('user'), '{"name":"Existing user"}');
  assert.ok(!state.disk.get('user').includes('Existing user'));
  await secure.clearPrivateData();
  assert.deepEqual([...state.disk.keys()], ['app_language']);
});

test('web private storage is memory-only and does not persist plaintext', async () => {
  const state = secureStorageFixture(false);
  state.disk.set('user', '{"legacy":true}');
  const secure = state.create();
  await secure.setItem('user', '{"private":true}');
  assert.equal(state.disk.has('user'), false);
  assert.equal(await secure.getItem('user'), '{"private":true}');
  assert.equal(await state.create().getItem('user'), null);
});

function setup() {
  const disk = new Map();
  let scope = 'user-a';
  let time = 1000;
  let network = async (config) => ({ data: '[{"name":"Last business"}]', status: 200, config });
  let calls = 0;
  const storage = { getItem: async (key) => disk.get(key) || null, setItem: async (key, value) => { disk.set(key, value); } };
  const create = () => createOfflineCacheAdapter({
    adapter: (config) => { calls += 1; return network(config); },
    storage,
    getScope: () => scope,
    getUri: (config) => `${config.url}?${new URLSearchParams(config.params || {})}`,
    now: () => time,
  });
  return { create, disk, setScope: (value) => { scope = value; }, setNetwork: (value) => { network = value; }, advance: () => { time += 16000; }, calls: () => calls };
}

const config = { method: 'get', url: '/companies/discover', timeout: 60000 };
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('last successful data survives app restart and an unreachable backend', async () => {
  const state = setup();
  await state.create()(config);
  state.setNetwork(async () => { throw new Error('Network Error'); });
  const response = await state.create()(config);
  assert.equal(response.fromCache, true);
  assert.equal(JSON.parse(response.data)[0].name, 'Last business');
  await flush();
  assert.equal(state.disk.size, 1);
});

test('cached data is immediate and revalidation replaces it when the backend returns', async () => {
  const state = setup();
  const read = state.create();
  await read(config);
  state.advance();
  let finish;
  state.setNetwork((request) => new Promise((resolve) => { finish = () => resolve({ data: '[]', status: 200, config: request }); }));
  assert.equal((await read(config)).fromCache, true);
  assert.equal(JSON.parse((await read(config)).data).length, 1);
  finish();
  await flush();
  assert.equal((await read(config)).data, '[]');
  assert.equal(state.calls(), 2);
});

test('cache is isolated by account and query parameters', async () => {
  const state = setup();
  const read = state.create();
  await read({ ...config, params: { category: 'one' } });
  state.setNetwork(async () => { throw new Error('offline'); });
  await assert.rejects(read({ ...config, params: { category: 'two' } }), /offline/);
  state.setScope('user-b');
  await assert.rejects(read({ ...config, params: { category: 'one' } }), /offline/);
});

test('writes, payments, permissions, and media processing never use offline cache', async () => {
  const state = setup();
  const read = state.create();
  for (const request of [{ ...config, method: 'post' }, { ...config, url: '/admin/access' }, { ...config, url: '/payment-methods' }, { ...config, url: '/appointments/public/company/id/payment-options' }, { ...config, url: '/media/id' }]) {
    await read(request);
    state.setNetwork(async () => { throw new Error('offline'); });
    await assert.rejects(read(request), /offline/);
    state.setNetwork(async (next) => ({ data: '{}', status: 200, config: next }));
  }
  assert.equal(state.disk.size, 0);
});

test('authorization failures and deleted resources evict their cached data', async () => {
  for (const status of [401, 403, 404, 410]) {
    const state = setup();
    const read = state.create();
    await read(config);
    state.advance();
    state.setNetwork(async () => { throw Object.assign(new Error('rejected'), { response: { status } }); });
    await read(config);
    await flush();
    await assert.rejects(read(config), /rejected/);
  }
});

test('broken storage never prevents successful network reads', async () => {
  const read = createOfflineCacheAdapter({
    adapter: async (request) => ({ data: '[]', status: 200, config: request }),
    storage: { getItem: async () => { throw new Error('storage'); }, setItem: async () => { throw new Error('storage'); } },
    getScope: () => 'guest', getUri: (request) => request.url,
  });
  assert.equal((await read(config)).data, '[]');
});

test('successful writes require a fresh read without losing the offline fallback', async () => {
  const state = setup();
  const read = state.create();
  await read(config);
  await read({ ...config, method: 'patch' });
  state.setNetwork(async () => { throw new Error('offline'); });
  assert.equal((await read(config)).fromCache, true);
  state.setNetwork(async (request) => ({ data: '[]', status: 200, config: request }));
  assert.equal((await read(config)).fromCache, undefined);
  assert.equal((await read(config)).data, '[]');
});

test('periodic retries publish changed data and ignore other accounts', async () => {
  const state = setup();
  const read = state.create();
  await read(config);
  const updates = [];
  const unsubscribe = subscribeOfflineApiCache((update) => updates.push(update));
  try {
    state.advance();
    state.setNetwork(async (request) => ({ data: '[]', status: 200, config: request }));
    await read.revalidate();
    await flush();
    assert.equal(updates.length, 1);
    assert.equal(updates[0].url, config.url);
    assert.equal((await read(config)).data, '[]');
    state.setScope('user-b');
    state.advance();
    await read.revalidate();
    assert.equal(state.calls(), 2);
  } finally {
    unsubscribe();
  }
});

test('Axios transforms cached responses exactly like network responses', async () => {
  const axios = require('axios');
  const state = setup();
  const client = axios.create({ adapter: state.create() });
  const first = await client.get(config.url);
  const cached = await client.get(config.url);
  assert.deepEqual(cached.data, first.data);
  assert.equal(cached.fromCache, true);
  assert.equal(cached.data[0].name, 'Last business');
});

test('retry transport can refresh authorization through the request interceptors', async () => {
  const state = setup();
  const read = state.create();
  await read(config);
  let retried = false;
  await read.revalidate(async (request) => {
    retried = true;
    return read({ ...request, headers: { Authorization: 'Bearer fresh' } });
  });
  assert.equal(retried, true);
});

test('an account change while storage loads cannot expose the previous account cache', async () => {
  let scope = 'user-a';
  let release;
  const read = createOfflineCacheAdapter({
    adapter: async () => { throw new Error('network should not run'); },
    storage: { getItem: () => new Promise((resolve) => { release = resolve; }), setItem: async () => {} },
    getScope: () => scope, getUri: (request) => request.url,
  });
  const response = read(config);
  scope = 'user-b';
  release(null);
  await assert.rejects(response, /Account changed/);
});

test('malformed cache entries are discarded instead of breaking network reads', async () => {
  const read = createOfflineCacheAdapter({
    adapter: async (request) => ({ data: '[]', status: 200, config: request }),
    storage: { getItem: async () => '{"version":1,"entries":{"broken":null}}', setItem: async () => {} },
    getScope: () => 'guest', getUri: (request) => request.url,
  });
  assert.equal((await read(config)).data, '[]');
});

test('logout clears in-memory data and rejects requests that could restore private cache', async () => {
  const state = setup();
  const read = state.create();
  await read(config);
  let finish;
  state.setNetwork((request) => new Promise((resolve) => { finish = () => resolve({ data: '[{"private":true}]', status: 200, config: request }); }));
  const request = read({ ...config, params: { page: 2 } });
  await flush();
  await read.clear();
  state.disk.clear();
  finish();
  await assert.rejects(request, /Account changed/);
  assert.equal(state.disk.size, 0);
  state.setNetwork(async () => { throw new Error('offline'); });
  await assert.rejects(read(config), /offline/);
  const calls = state.calls();
  await read.clear();
  await read.revalidate();
  assert.equal(state.calls(), calls);
});

test('native profile and Firebase persistence use encrypted storage and logout purges it', () => {
  const userSource = fs.readFileSync(path.join(__dirname, '../context/UserContext.js'), 'utf8');
  const firebaseSource = fs.readFileSync(path.join(__dirname, '../services/firebase.js'), 'utf8');
  assert.match(userSource, /profileStorage as AsyncStorage/);
  assert.match(firebaseSource, /getReactNativePersistence\(secureStorage\)/);
  assert.match(userSource, /clearLocalSession = useCallback\(async \(\) => \{\s*refreshSeqRef.current \+= 1;[\s\S]{0,600}?await clearPrivateOfflineCache\(\)/);
  assert.match(userSource, /removePushToken\(user\._id, user\.expoPushToken\)\.catch/);
  // A failed Firebase signOut must not keep the local session alive.
  assert.match(userSource, /await logoutUser\(\);[\s\S]{0,300}?await clearLocalSession\(\);/);
});

test('release Babel configuration strips logs while development retains diagnostics', () => {
  const configure = require('../babel.config.js');
  const sample = "console.log('private'); console.warn('token'); console.error('profile'); const retained = 1;";
  for (const [production, release] of [[true, false], [false, true], [false, false]]) {
    const configuration = configure({ env: () => production, caller: (callback) => callback({ isDev: !release }) });
    const result = babel.transformSync(sample, { babelrc: false, configFile: false, plugins: configuration.plugins }).code;
    assert.equal(result.includes('console.'), !production && !release);
    assert.ok(result.includes('retained'));
  }
});

test('release profiles use HTTPS Render and remote signing credentials', () => {
  const eas = JSON.parse(fs.readFileSync(path.join(__dirname, '../eas.json'), 'utf8'));
  const app = JSON.parse(fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8'));
  for (const profile of ['production', 'preview']) {
    assert.equal(eas.build[profile].credentialsSource, 'remote');
    assert.equal(eas.build[profile].env.EXPO_PUBLIC_API_URL, 'https://goon-user.onrender.com');
  }
  assert.equal(app.expo.extra.debugApiLogs, false);
  assert.equal(app.expo.android.allowBackup, false);
  assert.ok(app.expo.plugins.includes('expo-secure-store'));
});

test('Android manifest disables private backup and encrypted cache stays within the cursor budget', async () => {
  const { AndroidConfig } = require('@expo/config-plugins');
  const manifest = await AndroidConfig.Manifest.readAndroidManifestAsync(path.join(__dirname, '../android/app/src/main/AndroidManifest.xml'));
  assert.equal(manifest.manifest.application[0].$['android:allowBackup'], 'false');
  const source = fs.readFileSync(path.join(__dirname, '../services/offlineApiCache.js'), 'utf8');
  const limit = Number(source.match(/MAX_CACHE_BYTES = (\d+)/)[1]);
  assert.ok(limit * 2 + 1000 < 2 * 1024 * 1024);
});

test('video meetings require trusted HTTPS origins and move legacy Talky and Jitsi rooms to Framatalk', () => {
  const source = fs.readFileSync(path.join(__dirname, '../utils/videoMeetingUrl.js'), 'utf8');
  const code = babel.transformSync(source, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
  const meetingModule = { exports: {} };
  vm.runInNewContext(code, { module: meetingModule, exports: meetingModule.exports, URL, Math, process: { env: {} } });
  const { normalizeMeetingUrl, isAllowedMeetingNavigation, isTrustedMeetingUrl, createCallRoomUrl } = meetingModule.exports;
  const joinOptions = '#config.disableDeepLinking=true';
  assert.equal(normalizeMeetingUrl('https://framatalk.org/goon-room'), `https://meet.systemli.org/goon-room${joinOptions}`);
  assert.equal(normalizeMeetingUrl('https://meet.ffmuc.net/goon-room'), `https://meet.systemli.org/goon-room${joinOptions}`);
  assert.equal(normalizeMeetingUrl('https://meet.systemli.org/goon-room'), `https://meet.systemli.org/goon-room${joinOptions}`);
  assert.equal(normalizeMeetingUrl('https://meet.jit.si/goon-room'), `https://meet.systemli.org/goon-room${joinOptions}`);
  assert.equal(normalizeMeetingUrl('org.jitsi.meet://goon-room'), `https://meet.systemli.org/goon-room${joinOptions}`);
  assert.equal(normalizeMeetingUrl('talky.io/room/goon-room'), `https://meet.systemli.org/goon-room${joinOptions}`);
  assert.equal(normalizeMeetingUrl('https://talky.io/room/goon-room'), `https://meet.systemli.org/goon-room${joinOptions}`);
  for (const value of ['http://talky.io/room/test', 'https://talky.io.evil.test/room/test', 'https://evil.test/', 'https://user:password@talky.io/', 'javascript:alert(1)', 'file:///etc/passwd']) {
    assert.equal(normalizeMeetingUrl(value), '', value);
    assert.equal(isAllowedMeetingNavigation(value), false, value);
  }
  assert.equal(isAllowedMeetingNavigation('about:blank'), true);
  assert.equal(isTrustedMeetingUrl('https://calls.example.test/room', ['https://calls.example.test']), true);
  assert.equal(isTrustedMeetingUrl('http://calls.example.test/room', ['http://calls.example.test']), false);
  const roomUrl = createCallRoomUrl('507f1f77bcf86cd799439011', () => 0);
  assert.equal(roomUrl, 'https://meet.systemli.org/goon-507f1f77bcf86cd799439011-aaaaaaaa');
  assert.equal(normalizeMeetingUrl(roomUrl), `${roomUrl}${joinOptions}`);
});

test('chat screens start a video call in the conversation header and show a join card', () => {
  for (const screen of ['ChatScreen.js', 'ProChatScreen.js']) {
    const source = fs.readFileSync(path.join(__dirname, '../screens', screen), 'utf8');
    assert.match(source, /createCallRoomUrl\((?:companyId|effectiveCompanyId)\)/);
    assert.match(source, /sendMessageApi\(\{[\s\S]*?callUrl,[\s\S]*?\}\)/);
    assert.match(source, /navigateRoot\('VideoCall', \{[\s\S]*?meetingUrl: callUrl/);
    assert.match(source, /item\.callUrl/);
    assert.match(source, /videoCallJoin/);
  }
});

test('video screens validate every navigation and release signing never falls back to debug', () => {
  for (const screen of ['VideoCallScreen.js', 'ProVideoCallScreen.js']) {
    const source = fs.readFileSync(path.join(__dirname, '../screens', screen), 'utf8');
    assert.match(source, /normalizeMeetingUrl\(meetingUrl\)/);
    assert.match(source, /onShouldStartLoadWithRequest=\{\(request\) => isAllowedMeetingNavigation\(request\?\.url\)\}/);
    assert.ok(!source.includes('Linking.openURL(url).catch'));
  }
  const gradle = fs.readFileSync(path.join(__dirname, '../android/app/build.gradle'), 'utf8');
  assert.match(gradle, /signingConfig signingConfigs\.release/);
  assert.match(gradle, /throw new GradleException\('Release signing is required/);
  const release = gradle.slice(gradle.indexOf('buildTypes {')).split('release {')[1];
  assert.ok(!release.includes('signingConfigs.debug'));
});