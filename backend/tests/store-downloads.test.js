const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const zlib = require('zlib');
const {
  clearStoreDownloadsCache,
  getStoreDownloadConfig,
  getStoreDownloads,
  normalizePrivateKey,
  parseAppleDownloads,
  parseGoogleCountries,
  parseGoogleInstalls,
} = require('../services/storeDownloadService');

const APPLE_ENV_KEYS = ['APP_STORE_ISSUER_ID', 'APP_STORE_KEY_ID', 'APP_STORE_PRIVATE_KEY', 'APP_STORE_PRIVATE_KEY_PATH', 'APP_STORE_APP_ID', 'APP_STORE_BUNDLE_ID'];
const GOOGLE_ENV_KEYS = ['GOOGLE_PLAY_SERVICE_ACCOUNT_JSON', 'GOOGLE_PLAY_SERVICE_ACCOUNT_PATH', 'GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL', 'GOOGLE_PLAY_PRIVATE_KEY', 'GOOGLE_PLAY_REPORTS_BUCKET', 'GOOGLE_PLAY_PACKAGE_NAME'];

function clearStoreEnv(context) {
  const previous = {};
  for (const key of [...APPLE_ENV_KEYS, ...GOOGLE_ENV_KEYS]) {
    previous[key] = process.env[key];
    delete process.env[key];
  }
  context.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    clearStoreDownloadsCache();
  });
}

function appleKeyPair() {
  return crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
}

function googleKeyPair() {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
}

test('Apple downloads parser counts first-time downloads and redownloads but not updates', () => {
  const tsv = [
    'Date\tApp Apple Identifier\tDownload Type\tCounts',
    '2026-12-01\t6783525610\tFirst-time Download\t10',
    '2026-12-01\t6783525610\tRedownload\t3',
    '2026-12-01\t6783525610\tAuto-update\t100',
    '2026-12-02\t6783525610\tFirst-time Download\t5',
    '2026-12-02\t6783525610\tRestore\t2',
  ].join('\n');
  const parsed = parseAppleDownloads([[tsv]]);
  assert.equal(parsed.totalDownloads, 18);
  assert.equal(parsed.firstTimeDownloads, 15);
  assert.equal(parsed.redownloads, 3);
  assert.deepEqual(parsed.daily.map((day) => day.date), ['2026-12-01', '2026-12-02']);
});

test('Google Play installs parser reads UTF-16 reports and sums daily installs', () => {
  const header = 'Date,Package Name,Current Device Installs,Installs on active devices,Daily Device Installs,Daily Device Uninstalls,Daily Device Upgrades,Current User Installs,Total User Installs,Daily User Installs,Daily User Uninstalls';
  const csv = [
    header,
    '2026-11-01,com.notificationapp.test,100,80,12,1,2,90,95,11,1',
    '2026-11-02,com.notificationapp.test,110,90,8,2,0,100,103,7,2',
  ].join('\n');
  const parsed = parseGoogleInstalls([csv]);
  assert.equal(parsed.totalInstalls, 20);
  assert.equal(parsed.totalUserInstalls, 18);
  assert.equal(parsed.totalUninstalls, 3);
});

test('Apple downloads parser aggregates downloads by territory without updates', () => {
  const tsv = [
    'Date\tApp Apple Identifier\tDownload Type\tTerritory\tCounts',
    '2026-12-01\t6783525610\tFirst-time Download\tFRA\t6',
    '2026-12-01\t6783525610\tRedownload\tFRA\t2',
    '2026-12-01\t6783525610\tAuto-update\tFRA\t90',
    '2026-12-01\t6783525610\tFirst-time Download\tUSA\t5',
    '2026-12-02\t6783525610\tFirst-time Download\tUSA\t7',
  ].join('\n');
  const parsed = parseAppleDownloads([[tsv], [tsv]]);
  assert.equal(parsed.totalDownloads, 20);
  assert.equal(parsed.countryCount, 2);
  assert.deepEqual(parsed.countries, [
    { country: 'USA', downloads: 12 },
    { country: 'FRA', downloads: 8 },
  ]);
});

test('Google Play country parser sums installs per country from UTF-16 CSV', () => {
  const csv = [
    'Date,Package Name,Country,Daily Device Installs,Daily User Installs',
    '2026-11-01,com.notificationapp.test,France,12,11',
    '2026-11-02,com.notificationapp.test,France,5,4',
    '2026-11-02,com.notificationapp.test,Canada,3,3',
  ].join('\r\n');
  const utf16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(csv, 'utf16le')]);
  const { decodeReportBuffer } = require('../services/storeDownloadService');
  const parsed = parseGoogleCountries([decodeReportBuffer(utf16)]);
  assert.deepEqual(parsed, [
    { country: 'France', installs: 17 },
    { country: 'Canada', installs: 3 },
  ]);
});

test('store configuration reports missing credentials without exposing secrets', (context) => {
  clearStoreEnv(context);
  const config = getStoreDownloadConfig();
  assert.equal(config.apple.configured, false);
  assert.deepEqual(config.apple.missing, ['APP_STORE_ISSUER_ID', 'APP_STORE_KEY_ID', 'APP_STORE_PRIVATE_KEY']);
  assert.equal(config.google.configured, false);
  assert.deepEqual(config.google.missing, ['GOOGLE_PLAY_SERVICE_ACCOUNT_JSON', 'GOOGLE_PLAY_REPORTS_BUCKET']);
});

test('private key normalization accepts escaped newlines, spaces and body-only keys', () => {
  const { privateKey } = appleKeyPair();
  const bodyOnly = privateKey.split('\n').filter((line) => !line.includes('-----')).join('');
  const base64Pem = Buffer.from(privateKey, 'utf8').toString('base64');
  const withoutFooter = privateKey.split('\n').filter((line) => !line.includes('-----END')).join('\n');
  const variants = [
    privateKey,
    privateKey.replace(/\n/g, '\\n'),
    `"${privateKey.replace(/\n/g, '\\n')}"`,
    privateKey.replace(/\n/g, ' '),
    privateKey.replace(/\n/g, '\\r\\n'),
    bodyOnly,
    `\uFEFF${privateKey}`,
    `Préambule\n${privateKey}\nFin`,
    base64Pem,
    base64Pem.replace(/(.{64})/g, '$1\n'),
    withoutFooter,
    privateKey.split('\n').map((line) => (line.includes('-----') ? line : line.replace(/(.{4})/g, '$1 '))).join('\n'),
  ];
  for (const variant of variants) {
    const normalized = normalizePrivateKey(variant);
    assert.match(normalized, /^-----BEGIN PRIVATE KEY-----\n/);
    assert.doesNotThrow(() => crypto.sign('sha256', Buffer.from('test'), { key: normalized, dsaEncoding: 'ieee-p1363' }));
  }
});

test('Apple integration reads the App Downloads analytics report with an ES256 token', async (context) => {
  clearStoreEnv(context);
  const { privateKey } = appleKeyPair();
  process.env.APP_STORE_ISSUER_ID = 'issuer-test';
  process.env.APP_STORE_KEY_ID = 'KEY1234567';
  process.env.APP_STORE_PRIVATE_KEY = privateKey;
  process.env.APP_STORE_APP_ID = '6783525610';
  const tsv = [
    'Date\tApp Apple Identifier\tDownload Type\tCounts',
    '2026-12-01\t6783525610\tFirst-time Download\t10',
    '2026-12-01\t6783525610\tRedownload\t3',
    '2026-12-01\t6783525610\tAuto-update\t100',
  ].join('\n');
  const called = [];
  const fetchImpl = async (url, options = {}) => {
    const textUrl = String(url);
    called.push({ url: textUrl, method: options.method || 'GET', headers: options.headers || {} });
    if (textUrl.includes('/analyticsReportRequests?limit')) return { ok: true, status: 200, json: async () => ({ data: [{ id: 'request-1', attributes: { accessType: 'ONGOING' } }] }) };
    if (textUrl.includes('/reports?limit')) return { ok: true, status: 200, json: async () => ({ data: [{ id: 'report-1', attributes: { name: 'App Downloads Standard' } }] }) };
    if (textUrl.includes('/instances?')) return { ok: true, status: 200, json: async () => ({ data: [{ id: 'instance-1', attributes: { granularity: 'DAILY', processingDate: '2026-12-13' } }] }) };
    if (textUrl.includes('/segments')) return { ok: true, status: 200, json: async () => ({ data: [{ id: 'segment-1', attributes: { url: 'https://download.example.test/segment-1' } }] }) };
    if (textUrl === 'https://download.example.test/segment-1') {
      const gz = zlib.gzipSync(Buffer.from(tsv));
      return { ok: true, status: 200, arrayBuffer: async () => gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength) };
    }
    throw new Error(`Unexpected URL: ${textUrl}`);
  };
  const data = await getStoreDownloads({ refresh: true, fetchImpl });
  assert.equal(data.apple.status, 'ok');
  assert.equal(data.apple.totalDownloads, 13);
  assert.equal(data.apple.firstTimeDownloads, 10);
  assert.equal(data.apple.redownloads, 3);
  assert.equal(data.apple.periodStart, '2026-12-01');
  assert.equal(data.google.status, 'not_configured');
  const firstCall = called[0];
  const token = String(firstCall.headers.Authorization || '').replace(/^Bearer /, '');
  const header = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
  assert.equal(header.alg, 'ES256');
  assert.equal(header.kid, 'KEY1234567');
});

test('Google Play integration reads UTF-16 installs reports from Cloud Storage', async (context) => {
  clearStoreEnv(context);
  const { privateKey } = googleKeyPair();
  process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = JSON.stringify({
    type: 'service_account',
    client_email: 'goon-reports@example.iam.gserviceaccount.com',
    private_key: privateKey,
  });
  process.env.GOOGLE_PLAY_REPORTS_BUCKET = 'pubsite_prod_rev_123456789';
  process.env.GOOGLE_PLAY_PACKAGE_NAME = 'com.notificationapp.test';
  const header = 'Date,Package Name,Current Device Installs,Installs on active devices,Daily Device Installs,Daily Device Uninstalls,Daily Device Upgrades,Current User Installs,Total User Installs,Daily User Installs,Daily User Uninstalls';
  const csv = [
    header,
    '2026-11-01,com.notificationapp.test,100,80,12,1,2,90,95,11,1',
    '2026-11-02,com.notificationapp.test,110,90,8,2,0,100,103,7,2',
  ].join('\r\n');
  const utf16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(csv, 'utf16le')]);
  const countryCsv = [
    'Date,Package Name,Country,Daily Device Installs,Daily User Installs',
    '2026-11-01,com.notificationapp.test,France,9,8',
    '2026-11-01,com.notificationapp.test,Belgique,3,3',
  ].join('\r\n');
  const countryUtf16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(countryCsv, 'utf16le')]);
  const fetchImpl = async (url, options = {}) => {
    const textUrl = String(url);
    if (textUrl === 'https://oauth2.googleapis.com/token') {
      assert.equal(options.method, 'POST');
      assert.match(String(options.body), /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/);
      return { ok: true, status: 200, json: async () => ({ access_token: 'google-token' }) };
    }
    if (textUrl.includes('storage.googleapis.com/storage/v1/b/')) {
      assert.equal(options.headers.Authorization, 'Bearer google-token');
      if (textUrl.includes('alt=media')) {
        const body = decodeURIComponent(textUrl).includes('_country.csv') ? countryUtf16 : utf16;
        return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
      }
      if (textUrl.includes('/o?')) {
        return { ok: true, status: 200, json: async () => ({ items: [
          { name: 'stats/installs/installs_com.notificationapp.test_202611_overview.csv' },
          { name: 'stats/installs/installs_com.notificationapp.test_202611_country.csv' },
        ] }) };
      }
    }
    throw new Error(`Unexpected URL: ${textUrl}`);
  };
  const data = await getStoreDownloads({ refresh: true, fetchImpl });
  assert.equal(data.google.status, 'ok');
  assert.equal(data.google.totalInstalls, 20);
  assert.equal(data.google.totalUserInstalls, 18);
  assert.equal(data.google.totalUninstalls, 3);
  assert.equal(data.google.periodStart, '2026-11-01');
  assert.equal(data.google.reportMonth, '202611');
  assert.equal(data.google.countryMonths, 1);
  assert.deepEqual(data.google.countries, [
    { country: 'France', installs: 9 },
    { country: 'Belgique', installs: 3 },
  ]);
  assert.equal(data.apple.status, 'not_configured');
});
