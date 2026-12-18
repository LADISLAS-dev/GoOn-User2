const crypto = require('crypto');
const { normalizeExpiresIn, normalizeOperation, storageError, validateStorageKey } = require('./providerUtils');

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function awsEncode(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeKeyPath(key) {
  return key.split('/').map(awsEncode).join('/');
}

function formatAmzDate(date) {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function deriveSigningKey(secretKey, dateStamp, region, service) {
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, 'aws4_request');
}

function canonicalQueryString(params) {
  return params
    .slice()
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)))
    .map(([key, value]) => `${awsEncode(key)}=${awsEncode(value)}`)
    .join('&');
}

function normalizeMetadataHeaders(metadata) {
  const result = {};
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return result;
  for (const [rawKey, rawValue] of Object.entries(metadata)) {
    const key = String(rawKey || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
    if (!key) continue;
    const value = String(rawValue ?? '').replace(/[\r\n]/g, ' ').slice(0, 256);
    result[`x-amz-meta-${key}`] = value;
  }
  return result;
}

// Real S3-compatible provider using AWS Signature V4 (AWS S3 and Cloudflare R2).
// No public bucket is assumed: all reads/writes use authenticated requests or short-lived signed URLs.
function createS3CompatibleProvider(options = {}) {
  const name = options.name || 's3';
  const env = options.env && typeof options.env === 'object' ? options.env : process.env;
  const bucket = String(options.bucket || '').trim();
  const region = String(options.region || 'us-east-1').trim();
  const accessKeyId = String(options.accessKeyId || '').trim();
  const secretAccessKey = String(options.secretAccessKey || '').trim();
  const endpoint = String(options.endpoint || '').trim().replace(/\/$/, '');
  const forcePathStyle = Boolean(options.forcePathStyle);
  const serverSideEncryption = options.serverSideEncryption === false
    ? ''
    : String(options.serverSideEncryption || '').trim();
  const fetchFn = typeof options.fetch === 'function' ? options.fetch : globalThis.fetch;
  const nowFn = typeof options.now === 'function' ? options.now : () => new Date();
  const host = endpoint ? new URL(endpoint).host : `${bucket}.s3.${region}.amazonaws.com`;
  const baseUrl = endpoint || `https://${host}`;

  function isConfigured() {
    return Boolean(bucket && accessKeyId && secretAccessKey && fetchFn);
  }

  function ensureConfigured() {
    if (!isConfigured()) {
      throw storageError(
        `Le fournisseur de stockage ${name} n’est pas configuré.`,
        'STORAGE_PROVIDER_NOT_ENABLED',
        503
      );
    }
  }

  function buildPath(key) {
    const encodedKey = encodeKeyPath(key);
    const pathStyle = forcePathStyle || Boolean(endpoint);
    return pathStyle ? `/${awsEncode(bucket)}/${encodedKey}` : `/${encodedKey}`;
  }

  function signRequest({ method, key, body = null, headers = {}, now = nowFn() }) {
    const safeKey = validateStorageKey(key);
    const canonicalUri = buildPath(safeKey);
    const url = `${baseUrl}${canonicalUri}`;
    const payloadHash = sha256Hex(body || '');
    const { amzDate, dateStamp } = formatAmzDate(now);
    const scope = `${dateStamp}/${region}/s3/aws4_request`;
    const allHeaders = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      ...headers,
    };
    const lowerHeaders = {};
    for (const [headerName, headerValue] of Object.entries(allHeaders)) {
      lowerHeaders[String(headerName).toLowerCase()] = String(headerValue).trim();
    }
    const sortedNames = Object.keys(lowerHeaders).sort();
    const canonicalHeaders = sortedNames.map((headerName) => `${headerName}:${lowerHeaders[headerName]}\n`).join('');
    const signedHeaders = sortedNames.join(';');
    const canonicalRequest = `${method}\n${canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
    const signature = hmac(deriveSigningKey(secretAccessKey, dateStamp, region, 's3'), stringToSign).toString('hex');
    const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return {
      url,
      headers: { ...lowerHeaders, authorization },
      safeKey,
    };
  }

  function buildSignedUrl({ key, expiresInSec, operation, now = nowFn() }) {
    const safeKey = validateStorageKey(key);
    const ttl = normalizeExpiresIn(expiresInSec);
    const op = normalizeOperation(operation);
    const method = op === 'put' ? 'PUT' : 'GET';
    const canonicalUri = buildPath(safeKey);
    const url = `${baseUrl}${canonicalUri}`;
    const { amzDate, dateStamp } = formatAmzDate(now);
    const scope = `${dateStamp}/${region}/s3/aws4_request`;
    const query = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${accessKeyId}/${scope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(ttl)],
      ['X-Amz-SignedHeaders', 'host'],
    ];
    const canonicalQuery = canonicalQueryString(query);
    const canonicalRequest = `${method}\n${canonicalUri}\n${canonicalQuery}\nhost:${host}\n\nhost\nUNSIGNED-PAYLOAD`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
    const signature = hmac(deriveSigningKey(secretAccessKey, dateStamp, region, 's3'), stringToSign).toString('hex');
    return {
      provider: name,
      key: safeKey,
      url: `${url}?${canonicalQuery}&X-Amz-Signature=${signature}`,
      method,
      expiresAt: new Date(now.getTime() + ttl * 1000).toISOString(),
      expiresInSec: ttl,
      signed: true,
    };
  }

  async function request(method, key, { body = null, headers = {}, now = nowFn() } = {}) {
    ensureConfigured();
    const signed = signRequest({ method, key, body, headers, now });
    let response;
    try {
      response = await fetchFn(signed.url, {
        method,
        headers: signed.headers,
        body: method === 'GET' || method === 'HEAD' || method === 'DELETE' ? undefined : body,
      });
    } catch (_) {
      throw storageError(`Requête ${name} échouée.`, 'STORAGE_REQUEST_FAILED', 502);
    }
    return { response, safeKey: signed.safeKey };
  }

  async function upload({ key, body, buffer, contentType = 'application/octet-stream', metadata = {} } = {}) {
    ensureConfigured();
    const payload = body !== undefined ? body : buffer;
    let bytes;
    if (Buffer.isBuffer(payload)) bytes = payload;
    else if (typeof payload === 'string') bytes = Buffer.from(payload, 'utf8');
    else if (payload instanceof Uint8Array) bytes = Buffer.from(payload);
    else throw storageError('Contenu de fichier invalide.', 'STORAGE_INVALID_BODY', 400);

    const safeContentType = String(contentType || 'application/octet-stream').slice(0, 120);
    const safeMetadata = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
    const headers = {
      'content-type': safeContentType,
      ...normalizeMetadataHeaders(safeMetadata),
    };
    if (serverSideEncryption) headers['x-amz-server-side-encryption'] = serverSideEncryption;
    const { response, safeKey } = await request('PUT', key, { body: bytes, headers });
    if (!response || !response.ok) {
      throw storageError(`Upload ${name} échoué.`, 'STORAGE_UPLOAD_FAILED', 502);
    }
    return {
      provider: name,
      key: safeKey,
      size: bytes.length,
      contentType: safeContentType,
      etag: String(response.headers?.get?.('etag') || sha256Hex(bytes)).replace(/"/g, ''),
      metadata: safeMetadata,
      serverSideEncryption: serverSideEncryption || null,
      uploadedAt: nowFn().toISOString(),
    };
  }

  async function remove({ key } = {}) {
    const { response, safeKey } = await request('DELETE', key);
    if (!response || (!response.ok && response.status !== 404)) {
      throw storageError(`Suppression ${name} échouée.`, 'STORAGE_DELETE_FAILED', 502);
    }
    return { provider: name, key: safeKey, deleted: response.status !== 404 };
  }

  async function exists({ key } = {}) {
    const { response } = await request('HEAD', key);
    if (response?.status === 404) return false;
    if (!response || !response.ok) throw storageError(`Vérification ${name} échouée.`, 'STORAGE_REQUEST_FAILED', 502);
    return true;
  }

  async function getMetadata({ key } = {}) {
    const { response, safeKey } = await request('HEAD', key);
    if (response?.status === 404) return null;
    if (!response || !response.ok) throw storageError(`Métadonnées ${name} échouées.`, 'STORAGE_REQUEST_FAILED', 502);
    const headers = response.headers;
    const metadata = {};
    if (typeof headers?.forEach === 'function') {
      headers.forEach((value, headerName) => {
        const lower = String(headerName).toLowerCase();
        if (lower.startsWith('x-amz-meta-')) metadata[lower.slice('x-amz-meta-'.length)] = value;
      });
    }
    return {
      provider: name,
      key: safeKey,
      size: Number(headers?.get?.('content-length') || 0),
      contentType: String(headers?.get?.('content-type') || 'application/octet-stream'),
      etag: String(headers?.get?.('etag') || '').replace(/"/g, ''),
      metadata,
      updatedAt: headers?.get?.('last-modified') || null,
    };
  }

  async function download({ key } = {}) {
    const signed = buildSignedUrl({ key, expiresInSec: 60, operation: 'get' });
    let response;
    try {
      response = await fetchFn(signed.url, { method: 'GET' });
    } catch (_) {
      throw storageError(`Téléchargement ${name} échoué.`, 'STORAGE_REQUEST_FAILED', 502);
    }
    if (!response || !response.ok) {
      throw storageError(`Téléchargement ${name} échoué.`, 'STORAGE_DOWNLOAD_FAILED', 502);
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async function createSignedUrl({ key, expiresInSec = 300, operation = 'get' } = {}) {
    ensureConfigured();
    return buildSignedUrl({ key, expiresInSec, operation });
  }

  return {
    name,
    bucket,
    region,
    endpoint: baseUrl,
    isConfigured,
    upload,
    delete: remove,
    exists,
    getMetadata,
    createSignedUrl,
    download,
  };
}

module.exports = {
  awsEncode,
  canonicalQueryString,
  createS3CompatibleProvider,
  deriveSigningKey,
  formatAmzDate,
  sha256Hex,
};
