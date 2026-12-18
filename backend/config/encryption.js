const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const DEFAULT_VERSION = 1;
const MAX_VERSION = 9999;

function configError(message, code = 'ENCRYPTION_CONFIG_INVALID') {
  const error = new Error(message);
  error.status = 500;
  error.code = code;
  return error;
}

function parseVersion(value, fallback = DEFAULT_VERSION) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = typeof value === 'string' ? Number(value.trim()) : value;
  if (!Number.isInteger(number) || number < 1 || number > MAX_VERSION) {
    throw configError(`Version de clé de chiffrement invalide : ${value}`);
  }
  return number;
}

// Accepts a 64-char hex key, a 32-byte base64 key, or derives a 32-byte key from a passphrase.
function normalizeKey(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (/^[a-f0-9]{64}$/i.test(value)) return Buffer.from(value, 'hex');
  if (/^[A-Za-z0-9+/]{43}=?$/.test(value)) {
    const decoded = Buffer.from(value, 'base64');
    if (decoded.length === KEY_BYTES) return decoded;
  }
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function generateKeyId(version = DEFAULT_VERSION) {
  return `meeting-k${parseVersion(version)}`;
}

function loadEncryptionConfig(env = process.env) {
  const source = env || {};
  const currentVersion = parseVersion(source.MEETING_ENCRYPTION_VERSION);
  const keys = new Map();

  const primaryKey = normalizeKey(source.MEETING_ENCRYPTION_KEY);
  if (primaryKey) keys.set(currentVersion, primaryKey);

  // Future rotation: MEETING_ENCRYPTION_KEY_V2, MEETING_ENCRYPTION_KEY_V3, ...
  for (const [name, value] of Object.entries(source)) {
    const match = /^MEETING_ENCRYPTION_KEY_V(\d+)$/.exec(name);
    if (!match) continue;
    const version = parseVersion(match[1]);
    const key = normalizeKey(value);
    if (key) keys.set(version, key);
  }

  const versions = [...keys.keys()].sort((a, b) => a - b);
  const highestVersion = versions.length ? versions[versions.length - 1] : currentVersion;

  return {
    algorithm: ALGORITHM,
    keyBytes: KEY_BYTES,
    ivBytes: IV_BYTES,
    version: keys.has(currentVersion) ? currentVersion : highestVersion,
    configured: keys.size > 0,
    keys,
    keyId: generateKeyId(keys.has(currentVersion) ? currentVersion : highestVersion),
  };
}

function getEncryptionKey(version, env = process.env) {
  const config = loadEncryptionConfig(env);
  const key = config.keys.get(parseVersion(version));
  if (!key) {
    const error = new Error(`Clé de chiffrement indisponible pour la version ${version}.`);
    error.status = 500;
    error.code = 'ENCRYPTION_KEY_MISSING';
    throw error;
  }
  return key;
}

module.exports = {
  ALGORITHM,
  DEFAULT_VERSION,
  IV_BYTES,
  KEY_BYTES,
  MAX_VERSION,
  generateKeyId,
  getEncryptionKey,
  loadEncryptionConfig,
  normalizeKey,
  parseVersion,
};
