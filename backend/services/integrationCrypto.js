'use strict';

const crypto = require('crypto');

const API_KEY_PATTERN = /^goon_(sandbox|live)_([a-f0-9]{12})_([a-f0-9]{48})$/;
const SIGNATURE_PATTERN = /^t=(\d{9,12}),v1=([a-f0-9]{64})$/;

function isProduction() {
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production';
}

function normalizeEncryptionKey(rawValue) {
  // Dashboards often paste the value with quotes, spaces or a trailing newline.
  let configured = String(rawValue || '').trim();
  if (configured.length > 1 && (configured[0] === '"' || configured[0] === "'")) {
    const quote = configured[0];
    if (configured[configured.length - 1] === quote) configured = configured.slice(1, -1).trim();
  }
  configured = configured.replace(/\s+/g, '');
  return configured;
}

function configuredEncryptionKey() {
  const configured = normalizeEncryptionKey(process.env.INTEGRATIONS_ENCRYPTION_KEY);
  if (!configured) return null;
  if (/^[a-f0-9]{64}$/i.test(configured)) return Buffer.from(configured, 'hex');
  // Hex keys pasted without an even length still decode to 32 bytes only when valid.
  const padded = configured.replace(/-/g, '+').replace(/_/g, '/');
  const withPadding = padded.length % 4 === 0 ? padded : padded + '='.repeat(4 - (padded.length % 4));
  const decoded = Buffer.from(withPadding, 'base64');
  if (decoded.length === 32) return decoded;
  // Last resort: a 32-character passphrase, used as raw bytes.
  const raw = Buffer.from(configured, 'utf8');
  if (raw.length === 32) return raw;
  throw new Error(
    `INTEGRATIONS_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters or base64. Received ${configured.length} characters.`
  );
}

function assertEncryptionConfigured() {
  const key = configuredEncryptionKey();
  if (!key && isProduction()) {
    throw new Error('INTEGRATIONS_ENCRYPTION_KEY is required in production. Generate it with: openssl rand -hex 32');
  }
  return Boolean(key);
}

function encryptionKey() {
  const configured = configuredEncryptionKey();
  if (configured) return configured;
  if (isProduction()) assertEncryptionConfigured();
  // Development and test fallback only. Production startup rejects a missing key.
  return crypto.createHash('sha256').update('goon-development:integrations').digest();
}

function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const plaintext = Buffer.from(JSON.stringify(value ?? {}), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decrypt(value) {
  const parts = String(value || '').split('.');
  if (parts.length !== 3) throw new Error('Configuration chiffrée invalide.');
  const [iv, tag, payload] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(payload, 'base64url')), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey || '')).digest('hex');
}

function generateApiKey({ environment = 'sandbox', name = 'Default key' } = {}) {
  const env = environment === 'live' ? 'live' : 'sandbox';
  const prefix = crypto.randomBytes(6).toString('hex');
  const secret = crypto.randomBytes(24).toString('hex');
  const rawKey = `goon_${env}_${prefix}_${secret}`;
  return {
    rawKey,
    prefix,
    name,
    environment: env,
    keyHash: hashApiKey(rawKey),
    last4: rawKey.slice(-4),
  };
}

function parseApiKey(rawKey) {
  const match = String(rawKey || '').trim().match(API_KEY_PATTERN);
  if (!match) return null;
  return { environment: match[1], prefix: match[2], rawKey: String(rawKey).trim() };
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateWebhookSecret() {
  return `whsec_${crypto.randomBytes(24).toString('hex')}`;
}

function signWebhook(secret, timestamp, body) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body || ''), 'utf8');
  return crypto.createHmac('sha256', String(secret)).update(`${timestamp}.`).update(payload).digest('hex');
}

function webhookSignature(secret, timestamp, body) {
  return `t=${timestamp},v1=${signWebhook(secret, timestamp, body)}`;
}

function verifyWebhookSignature(secret, header, body, { toleranceSeconds = 300, now = Date.now() } = {}) {
  const match = String(header || '').trim().match(SIGNATURE_PATTERN);
  if (!match) return false;
  const timestamp = Number(match[1]);
  if (!Number.isFinite(timestamp)) return false;
  if (Math.abs(Math.floor(now / 1000) - timestamp) > Math.max(1, toleranceSeconds)) return false;
  return safeEqual(signWebhook(secret, timestamp, body), match[2]);
}

function maskSecret(secret) {
  const value = String(secret || '');
  return value.length > 4 ? `••••••${value.slice(-4)}` : '••••';
}

module.exports = {
  API_KEY_PATTERN,
  SIGNATURE_PATTERN,
  assertEncryptionConfigured,
  decrypt,
  encrypt,
  generateApiKey,
  generateWebhookSecret,
  hashApiKey,
  maskSecret,
  parseApiKey,
  safeEqual,
  signWebhook,
  verifyWebhookSignature,
  webhookSignature,
};
