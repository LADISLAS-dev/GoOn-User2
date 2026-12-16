'use strict';

const crypto = require('crypto');
const fs = require('fs');
const zlib = require('zlib');

const APP_STORE_DEFAULT_APP_ID = '6783525610';
const APP_STORE_DEFAULT_BUNDLE_ID = 'com.ladislasbibang.goon';
const GOOGLE_PLAY_DEFAULT_PACKAGE_NAME = 'com.notificationapp.test';
const CACHE_TTL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_APPLE_INSTANCES = 7;
const MAX_GOOGLE_MONTHS = 36;

let downloadsCache = null;

function envValue(name) {
  return String(process.env[name] || '').trim();
}

function readSecret(envName, pathEnvName) {
  const direct = envValue(envName);
  if (direct) return direct;
  const filePath = envValue(pathEnvName);
  if (!filePath) return '';
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (_) {
    return '';
  }
}

function wrapPem(label, body) {
  const lines = body.match(/.{1,64}/g) || [body];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
}

function normalizePrivateKey(value) {
  let raw = String(value || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return '';
  while ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    raw = raw.slice(1, -1).trim();
  }
  raw = raw.replace(/\\+r\\+n/g, '\n').replace(/\\+n/g, '\n').replace(/\\+r/g, '\n');
  const pemMatch = raw.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/);
  if (pemMatch) {
    const label = pemMatch[1];
    const body = pemMatch[2].replace(/[^A-Za-z0-9+/=]/g, '');
    if (!body) return raw;
    return wrapPem(label, body);
  }
  const beginMatch = raw.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*)$/);
  if (beginMatch) {
    const label = beginMatch[1];
    const body = beginMatch[2].split(/-----END/)[0].replace(/[^A-Za-z0-9+/=]/g, '');
    if (body.length > 40) return wrapPem(label, body);
  }
  const compact = raw.replace(/[^A-Za-z0-9+/=]/g, '');
  if (compact.length > 100 && /^[A-Za-z0-9+/=]+$/.test(raw.replace(/\s+/g, ''))) {
    try {
      const decoded = Buffer.from(compact, 'base64').toString('utf8').trim();
      if (decoded.includes('-----BEGIN')) return normalizePrivateKey(decoded);
    } catch (_) {}
    return wrapPem('PRIVATE KEY', compact);
  }
  return raw;
}

function normalizeBucketName(value) {
  return String(value || '').trim().replace(/^gs:\/\//i, '').split('/')[0].trim();
}

function parseGoogleServiceAccount(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.client_email || !parsed.private_key) return null;
    return { client_email: String(parsed.client_email), private_key: normalizePrivateKey(parsed.private_key) };
  } catch (_) {
    return null;
  }
}

function getStoreDownloadConfig() {
  const apple = {
    issuerId: envValue('APP_STORE_ISSUER_ID'),
    keyId: envValue('APP_STORE_KEY_ID'),
    privateKey: normalizePrivateKey(readSecret('APP_STORE_PRIVATE_KEY', 'APP_STORE_PRIVATE_KEY_PATH')),
    appId: envValue('APP_STORE_APP_ID') || APP_STORE_DEFAULT_APP_ID,
    bundleId: envValue('APP_STORE_BUNDLE_ID') || APP_STORE_DEFAULT_BUNDLE_ID,
  };
  const appleMissing = [];
  if (!apple.issuerId) appleMissing.push('APP_STORE_ISSUER_ID');
  if (!apple.keyId) appleMissing.push('APP_STORE_KEY_ID');
  if (!apple.privateKey) appleMissing.push('APP_STORE_PRIVATE_KEY');
  apple.configured = appleMissing.length === 0;
  apple.missing = appleMissing;

  const rawServiceAccount = readSecret('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON', 'GOOGLE_PLAY_SERVICE_ACCOUNT_PATH');
  let serviceAccount = parseGoogleServiceAccount(rawServiceAccount);
  if (!serviceAccount && (envValue('GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL') || envValue('GOOGLE_PLAY_PRIVATE_KEY'))) {
    const email = envValue('GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL');
    const privateKey = normalizePrivateKey(envValue('GOOGLE_PLAY_PRIVATE_KEY'));
    if (email && privateKey) serviceAccount = { client_email: email, private_key: privateKey };
  }
  const google = {
    serviceAccount,
    bucket: normalizeBucketName(envValue('GOOGLE_PLAY_REPORTS_BUCKET')),
    packageName: envValue('GOOGLE_PLAY_PACKAGE_NAME') || GOOGLE_PLAY_DEFAULT_PACKAGE_NAME,
  };
  const googleMissing = [];
  if (!serviceAccount) googleMissing.push('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON');
  if (!google.bucket) googleMissing.push('GOOGLE_PLAY_REPORTS_BUCKET');
  google.configured = googleMissing.length === 0;
  google.missing = googleMissing;

  return { apple, google };
}

function base64Url(value) {
  return Buffer.from(value).toString('base64url');
}

async function fetchWithTimeout(fetchImpl, url, options = {}) {
  return fetchImpl(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

function createAppleToken(config) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'ES256', kid: config.keyId, typ: 'JWT' }));
  const payload = base64Url(JSON.stringify({
    iss: config.issuerId,
    iat: now,
    exp: now + 900,
    aud: 'appstoreconnect-v1',
  }));
  const signingInput = `${header}.${payload}`;
  const signature = crypto.sign('sha256', Buffer.from(signingInput), {
    key: config.privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${signature.toString('base64url')}`;
}

function createGoogleAssertion(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: 'https://www.googleapis.com/auth/devstorage.read_only',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  return `${signingInput}.${signer.sign(serviceAccount.private_key).toString('base64url')}`;
}

function extractAppleError(json, fallback) {
  const detail = json?.errors?.[0]?.detail || json?.errors?.[0]?.title || '';
  return detail ? `${fallback}: ${String(detail).slice(0, 240)}` : fallback;
}

async function appleApi(fetchImpl, token, pathOrUrl, options = {}) {
  const url = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : `https://api.appstoreconnect.apple.com${pathOrUrl}`;
  const response = await fetchWithTimeout(fetchImpl, url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  let json = null;
  try { json = await response.json(); } catch (_) {}
  if (!response.ok) {
    throw Object.assign(new Error(extractAppleError(json, `Apple API ${response.status}`)), { status: response.status });
  }
  return json;
}

async function appleList(fetchImpl, token, path) {
  const results = [];
  let next = path;
  let pages = 0;
  while (next && pages < 5) {
    const json = await appleApi(fetchImpl, token, next);
    if (Array.isArray(json?.data)) results.push(...json.data);
    next = json?.links?.next || '';
    pages += 1;
  }
  return results;
}

function splitDelimitedLine(line, delimiter) {
  const values = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values;
}

function parseDelimited(text, delimiter) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((line) => line.length > 0);
  if (lines.length < 2) return [];
  const headers = splitDelimitedLine(lines[0], delimiter).map((header) => header.trim());
  return lines.slice(1).map((line) => {
    const values = splitDelimitedLine(line, delimiter);
    const row = {};
    headers.forEach((header, index) => { row[header] = values[index] ?? ''; });
    return row;
  });
}

function pickField(row, candidates) {
  const keys = Object.keys(row);
  for (const candidate of candidates) {
    const match = keys.find((key) => key.toLowerCase().replace(/\s+/g, ' ').trim() === candidate);
    if (match) return row[match];
  }
  return '';
}

function toCount(value) {
  const number = Number(String(value || '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function normalizeCountry(value) {
  const label = String(value || '').replace(/\s+/g, ' ').trim();
  if (!label || /^(unknown|inconnu|n\/a|none|-)$/i.test(label)) return '';
  return label.slice(0, 80);
}

function topCountries(totals, valueKey) {
  return [...totals.entries()]
    .filter(([, count]) => count > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 12)
    .map(([country, count]) => ({ country, [valueKey]: count }));
}

function decodeReportBuffer(buffer) {
  if (buffer.length >= 2 && buffer[0] === 0xFF && buffer[1] === 0xFE) {
    return buffer.subarray(2).toString('utf16le');
  }
  if (buffer.length >= 4 && buffer.subarray(0, 200).includes(0)) {
    return buffer.toString('utf16le').replace(/^\uFEFF/, '');
  }
  if (buffer.length >= 2 && buffer[0] === 0xFE && buffer[1] === 0xFF) {
    const swapped = Buffer.from(buffer.subarray(2));
    for (let index = 0; index + 1 < swapped.length; index += 2) {
      const first = swapped[index];
      swapped[index] = swapped[index + 1];
      swapped[index + 1] = first;
    }
    return swapped.toString('utf16le');
  }
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

function parseAppleDownloads(instancesText) {
  const byDate = new Map();
  const countryTotals = new Map();
  for (const entry of instancesText || []) {
    const texts = Array.isArray(entry) ? entry : [entry];
    const instanceDates = new Map();
    for (const text of texts) {
      for (const row of parseDelimited(text, '\t')) {
        const date = String(pickField(row, ['date']) || '').trim();
        if (!date) continue;
        const downloadType = String(pickField(row, ['download type']) || '').toLowerCase();
        const counts = toCount(pickField(row, ['counts', 'count']));
        const country = normalizeCountry(pickField(row, ['territory', 'country', 'country/region', 'store territory']));
        const current = instanceDates.get(date) || { firstTime: 0, redownloads: 0, updates: 0, countries: new Map() };
        if (downloadType.includes('first-time') || downloadType.includes('first time')) {
          current.firstTime += counts;
          if (country && counts) current.countries.set(country, (current.countries.get(country) || 0) + counts);
        } else if (downloadType.includes('redownload')) {
          current.redownloads += counts;
          if (country && counts) current.countries.set(country, (current.countries.get(country) || 0) + counts);
        } else current.updates += counts;
        instanceDates.set(date, current);
      }
    }
    for (const [date, totals] of instanceDates.entries()) {
      if (byDate.has(date)) continue;
      byDate.set(date, totals);
      for (const [country, count] of totals.countries.entries()) {
        countryTotals.set(country, (countryTotals.get(country) || 0) + count);
      }
    }
  }
  const daily = [...byDate.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, totals]) => ({
      date,
      firstTimeDownloads: totals.firstTime,
      redownloads: totals.redownloads,
      downloads: totals.firstTime + totals.redownloads,
    }));
  return {
    daily,
    firstTimeDownloads: daily.reduce((sum, entry) => sum + entry.firstTimeDownloads, 0),
    redownloads: daily.reduce((sum, entry) => sum + entry.redownloads, 0),
    totalDownloads: daily.reduce((sum, entry) => sum + entry.downloads, 0),
    countries: topCountries(countryTotals, 'downloads'),
    countryCount: countryTotals.size,
  };
}

async function fetchAppleDownloads(config, fetchImpl) {
  if (!config.configured) {
    return {
      status: 'not_configured',
      configured: false,
      appId: config.appId,
      bundleId: config.bundleId,
      missing: config.missing,
      message: 'Identifiants App Store Connect manquants.',
    };
  }
  try {
    const token = createAppleToken(config);
    const appId = config.appId || APP_STORE_DEFAULT_APP_ID;
    const requests = await appleList(fetchImpl, token, `/v1/apps/${encodeURIComponent(appId)}/analyticsReportRequests?limit=20`);
    let request = requests.find((item) => item.attributes?.accessType === 'ONGOING') || requests.find((item) => item.attributes?.accessType === 'ONE_TIME_SNAPSHOT') || requests[0];
    if (!request) {
      await appleApi(fetchImpl, token, '/v1/analyticsReportRequests', {
        method: 'POST',
        body: JSON.stringify({
          data: {
            type: 'analyticsReportRequests',
            attributes: { accessType: 'ONGOING' },
            relationships: { app: { data: { type: 'apps', id: String(appId) } } },
          },
        }),
      });
      return {
        status: 'pending',
        configured: true,
        appId,
        bundleId: config.bundleId,
        message: 'Demande de rapports Apple créée. Les premiers rapports arrivent sous 24 à 48 heures.',
      };
    }

    const reports = await appleList(fetchImpl, token, `/v1/analyticsReportRequests/${encodeURIComponent(request.id)}/reports?limit=200`);
    const downloadReports = reports.filter((report) => /downloads/i.test(report.attributes?.name || ''));
    const report = downloadReports.find((item) => /standard/i.test(item.attributes?.name || ''))
      || downloadReports.find((item) => !/detailed/i.test(item.attributes?.name || ''))
      || downloadReports[0];
    if (!report) {
      return {
        status: 'pending',
        configured: true,
        appId,
        bundleId: config.bundleId,
        message: 'Rapports Apple en préparation. Réessaie plus tard.',
      };
    }

    const instances = await appleList(fetchImpl, token, `/v1/analyticsReports/${encodeURIComponent(report.id)}/instances?filter%5Bgranularity%5D=DAILY&limit=200`);
    const dailyInstances = instances
      .filter((instance) => String(instance.attributes?.granularity || 'DAILY').toUpperCase() === 'DAILY')
      .sort((left, right) => String(right.attributes?.processingDate || '').localeCompare(String(left.attributes?.processingDate || '')))
      .slice(0, MAX_APPLE_INSTANCES);
    if (!dailyInstances.length) {
      return {
        status: 'pending',
        configured: true,
        appId,
        bundleId: config.bundleId,
        reportName: report.attributes?.name || '',
        message: 'Aucune instance de rapport Apple disponible pour le moment.',
      };
    }

    const segmentsByInstance = await Promise.all(dailyInstances.map(async (instance) => {
      const segments = await appleList(fetchImpl, token, `/v1/analyticsReportInstances/${encodeURIComponent(instance.id)}/segments?limit=50`);
      const texts = await Promise.all((segments || []).map(async (segment) => {
        const url = segment.attributes?.url;
        if (!url) return '';
        const response = await fetchWithTimeout(fetchImpl, url);
        if (!response.ok) throw new Error(`Téléchargement du segment Apple impossible (${response.status}).`);
        const buffer = Buffer.from(await response.arrayBuffer());
        try {
          return zlib.gunzipSync(buffer).toString('utf8');
        } catch (_) {
          return buffer.toString('utf8');
        }
      }));
      return texts;
    }));
    const parsed = parseAppleDownloads(segmentsByInstance);
    if (!parsed.daily.length) {
      return {
        status: 'pending',
        configured: true,
        appId,
        bundleId: config.bundleId,
        reportName: report.attributes?.name || '',
        message: 'Le rapport Apple ne contient pas encore de téléchargements.',
      };
    }
    return {
      status: 'ok',
      configured: true,
      appId,
      bundleId: config.bundleId,
      reportName: report.attributes?.name || '',
      periodStart: parsed.daily[0].date,
      periodEnd: parsed.daily[parsed.daily.length - 1].date,
      totalDownloads: parsed.totalDownloads,
      firstTimeDownloads: parsed.firstTimeDownloads,
      redownloads: parsed.redownloads,
      daily: parsed.daily.slice(-30),
      countries: parsed.countries,
      countryCount: parsed.countryCount,
    };
  } catch (error) {
    const status = Number(error?.status || 0);
    let message = String(error?.message || 'Impossible de charger les téléchargements App Store.');
    if (status === 401 || status === 403) {
      message = 'Identifiants App Store Connect refusés. Vérifie l’Issuer ID, le Key ID, la clé .p8 et le rôle Admin.';
    } else if (/invalid|PEM|key|DECODER|unsupported|routines|asn1|base64|ERR_OSSL/i.test(message) && !status) {
      message = 'Clé privée Apple invalide. Copie tout le contenu du fichier .p8 (lignes BEGIN et END incluses) dans APP_STORE_PRIVATE_KEY.';
    }
    return {
      status: 'error',
      configured: true,
      appId: config.appId,
      bundleId: config.bundleId,
      message: message.slice(0, 320),
    };
  }
}

async function getGoogleAccessToken(serviceAccount, fetchImpl) {
  const assertion = createGoogleAssertion(serviceAccount);
  const response = await fetchWithTimeout(fetchImpl, 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  let json = null;
  try { json = await response.json(); } catch (_) {}
  if (!response.ok || !json?.access_token) {
    const detail = json?.error_description || json?.error || `Google OAuth ${response.status}`;
    throw Object.assign(new Error(String(detail).slice(0, 240)), { status: response.status });
  }
  return json.access_token;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseGoogleInstalls(texts) {
  const byDate = new Map();
  for (const text of texts) {
    for (const row of parseDelimited(text, ',')) {
      const date = String(pickField(row, ['date']) || '').trim();
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const installs = toCount(pickField(row, ['daily device installs', 'daily user installs']));
      const userInstalls = toCount(pickField(row, ['daily user installs']));
      const uninstalls = toCount(pickField(row, ['daily device uninstalls', 'daily user uninstalls']));
      const current = byDate.get(date) || { installs: 0, userInstalls: 0, uninstalls: 0 };
      current.installs += installs;
      current.userInstalls += userInstalls;
      current.uninstalls += uninstalls;
      byDate.set(date, current);
    }
  }
  const daily = [...byDate.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, totals]) => ({ date, ...totals }));
  return {
    daily,
    totalInstalls: daily.reduce((sum, entry) => sum + entry.installs, 0),
    totalUserInstalls: daily.reduce((sum, entry) => sum + entry.userInstalls, 0),
    totalUninstalls: daily.reduce((sum, entry) => sum + entry.uninstalls, 0),
  };
}

function parseGoogleCountries(texts) {
  const totals = new Map();
  for (const text of texts || []) {
    for (const row of parseDelimited(text, ',')) {
      const date = String(pickField(row, ['date']) || '').trim();
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const country = normalizeCountry(pickField(row, ['country', 'country/region', 'country or region']));
      if (!country) continue;
      const installs = toCount(pickField(row, ['daily device installs', 'daily user installs']));
      if (!installs) continue;
      totals.set(country, (totals.get(country) || 0) + installs);
    }
  }
  return topCountries(totals, 'installs');
}

async function fetchGoogleDownloads(config, fetchImpl) {
  if (!config.configured) {
    return {
      status: 'not_configured',
      configured: false,
      packageName: config.packageName,
      bucket: config.bucket,
      missing: config.missing,
      message: 'Identifiants Google Play manquants.',
    };
  }
  try {
    const token = await getGoogleAccessToken(config.serviceAccount, fetchImpl);
    const headers = { Authorization: `Bearer ${token}` };
    const escapedPackage = escapeRegExp(config.packageName);
    const prefix = `stats/installs/installs_${config.packageName}_`;
    const objects = [];
    let pageToken = '';
    let pages = 0;
    while (pages < 5) {
      const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(config.bucket)}/o?prefix=${encodeURIComponent(prefix)}&maxResults=1000&fields=${encodeURIComponent('nextPageToken,items(name,updated,size)')}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const response = await fetchWithTimeout(fetchImpl, url, { headers });
      let json = null;
      try { json = await response.json(); } catch (_) {}
      if (!response.ok) {
        const googleMessage = json?.error?.message || `Google Storage ${response.status}`;
        throw Object.assign(new Error(String(googleMessage).slice(0, 220)), { status: response.status });
      }
      if (Array.isArray(json?.items)) objects.push(...json.items);
      pageToken = json?.nextPageToken || '';
      pages += 1;
      if (!pageToken) break;
    }
    const pattern = new RegExp(`^stats/installs/installs_${escapedPackage}_(\\d{6})(?:_overview)?\\.csv$`, 'i');
    const reportFiles = objects
      .filter((item) => pattern.test(String(item.name || '')))
      .sort((left, right) => String(right.name).localeCompare(String(left.name)))
      .slice(0, MAX_GOOGLE_MONTHS);
    if (!reportFiles.length) {
      return {
        status: 'pending',
        configured: true,
        packageName: config.packageName,
        bucket: config.bucket,
        message: 'Aucun rapport d’installation disponible dans le bucket Google Play.',
      };
    }
    const downloadReport = async (file) => {
      const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(config.bucket)}/o/${encodeURIComponent(file.name)}?alt=media`;
      const response = await fetchWithTimeout(fetchImpl, url, { headers });
      if (!response.ok) {
        throw Object.assign(new Error(`Téléchargement du rapport Google Play impossible (${response.status}).`), { status: response.status });
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      return decodeReportBuffer(buffer);
    };
    const countryPattern = new RegExp(`^stats/installs/installs_${escapedPackage}_(\\d{6})_country\\.csv$`, 'i');
    const countryFiles = objects
      .filter((item) => countryPattern.test(String(item.name || '')))
      .sort((left, right) => String(right.name).localeCompare(String(left.name)))
      .slice(0, 12);
    const texts = await Promise.all(reportFiles.map(downloadReport));
    const countryTexts = await Promise.all(countryFiles.map((file) => downloadReport(file).catch(() => '')));
    const parsed = parseGoogleInstalls(texts);
    if (!parsed.daily.length) {
      return {
        status: 'pending',
        configured: true,
        packageName: config.packageName,
        bucket: config.bucket,
        message: 'Les rapports Google Play ne contiennent pas encore d’installation.',
      };
    }
    const latestReport = reportFiles[0];
    const monthMatch = String(latestReport.name).match(/_(\d{6})_/);
    return {
      status: 'ok',
      configured: true,
      packageName: config.packageName,
      bucket: config.bucket,
      reportMonth: monthMatch ? monthMatch[1] : '',
      reportCount: reportFiles.length,
      periodStart: parsed.daily[0].date,
      periodEnd: parsed.daily[parsed.daily.length - 1].date,
      totalInstalls: parsed.totalInstalls,
      totalUserInstalls: parsed.totalUserInstalls,
      totalUninstalls: parsed.totalUninstalls,
      daily: parsed.daily.slice(-30),
      countries: parseGoogleCountries(countryTexts),
      countryMonths: countryFiles.length,
    };
  } catch (error) {
    const status = Number(error?.status || 0);
    let message = String(error?.message || 'Impossible de charger les téléchargements Google Play.');
    if (status === 401 || status === 403) {
      message = 'Accès Google Play refusé. Ajoute le compte de service dans Play Console avec « Afficher les informations sur l’application et télécharger les rapports en masse ».';
    } else if (status === 404) {
      message = 'Bucket Google Play introuvable. Vérifie GOOGLE_PLAY_REPORTS_BUCKET.';
    }
    return {
      status: 'error',
      configured: true,
      packageName: config.packageName,
      bucket: config.bucket,
      message: message.slice(0, 320),
    };
  }
}

async function getStoreDownloads({ refresh = false, fetchImpl = globalThis.fetch } = {}) {
  const config = getStoreDownloadConfig();
  const cacheKey = JSON.stringify({
    appleIssuer: config.apple.issuerId,
    appleKeyId: config.apple.keyId,
    appleAppId: config.apple.appId,
    appleBundleId: config.apple.bundleId,
    googleEmail: config.google.serviceAccount?.client_email || '',
    googleBucket: config.google.bucket,
    googlePackage: config.google.packageName,
  });
  if (!refresh && downloadsCache && downloadsCache.key === cacheKey && downloadsCache.expiresAt > Date.now()) {
    return downloadsCache.data;
  }
  const [apple, google] = await Promise.all([
    fetchAppleDownloads(config.apple, fetchImpl),
    fetchGoogleDownloads(config.google, fetchImpl),
  ]);
  const data = {
    generatedAt: new Date().toISOString(),
    apple,
    google,
  };
  downloadsCache = { key: cacheKey, expiresAt: Date.now() + CACHE_TTL_MS, data };
  return data;
}

function clearStoreDownloadsCache() {
  downloadsCache = null;
}

module.exports = {
  APP_STORE_DEFAULT_APP_ID,
  GOOGLE_PLAY_DEFAULT_PACKAGE_NAME,
  clearStoreDownloadsCache,
  createAppleToken,
  createGoogleAssertion,
  decodeReportBuffer,
  getStoreDownloadConfig,
  getStoreDownloads,
  normalizePrivateKey,
  parseAppleDownloads,
  parseDelimited,
  parseGoogleCountries,
  parseGoogleInstalls,
};
