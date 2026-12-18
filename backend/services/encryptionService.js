const crypto = require('crypto');
const {
  ALGORITHM,
  IV_BYTES,
  generateKeyId,
  loadEncryptionConfig,
  parseVersion,
} = require('../config/encryption');

const ENVELOPE_PREFIX = 'goonenc';
const ENVELOPE_SEPARATOR = ':';

function encryptionError(message, code, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizePlaintext(plaintext) {
  if (typeof plaintext === 'string') return plaintext;
  if (Buffer.isBuffer(plaintext)) return plaintext.toString('utf8');
  throw encryptionError('Le texte à chiffrer doit être une chaîne.', 'ENCRYPTION_INVALID_INPUT', 400);
}

function encrypt(plaintext, options = {}) {
  const config = loadEncryptionConfig(options.env || process.env);
  if (!config.configured) {
    throw encryptionError(
      'Clé de chiffrement des réunions non configurée (MEETING_ENCRYPTION_KEY).',
      'ENCRYPTION_KEY_MISSING',
      503
    );
  }

  const version = options.version ? parseVersion(options.version) : config.version;
  const key = config.keys.get(version);
  if (!key) {
    throw encryptionError(
      `Aucune clé de chiffrement configurée pour la version ${version}.`,
      'ENCRYPTION_KEY_MISSING',
      503
    );
  }

  const text = normalizePlaintext(plaintext);
  const iv = options.iv ? Buffer.from(options.iv) : crypto.randomBytes(IV_BYTES);
  if (iv.length !== IV_BYTES) {
    throw encryptionError('Vecteur d’initialisation invalide.', 'ENCRYPTION_INVALID_INPUT', 400);
  }

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(`${ENVELOPE_PREFIX}:v${version}`, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    ENVELOPE_PREFIX,
    `v${version}`,
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(ENVELOPE_SEPARATOR);
}

function parseEnvelope(envelope) {
  if (typeof envelope !== 'string') {
    throw encryptionError('Données chiffrées invalides.', 'ENCRYPTION_INVALID_PAYLOAD', 400);
  }
  const parts = envelope.split(ENVELOPE_SEPARATOR);
  if (parts.length !== 5 || parts[0] !== ENVELOPE_PREFIX) {
    throw encryptionError('Format de données chiffrées invalide.', 'ENCRYPTION_INVALID_PAYLOAD', 400);
  }
  const versionMatch = /^v(\d+)$/.exec(parts[1]);
  if (!versionMatch) {
    throw encryptionError('Version de chiffrement invalide.', 'ENCRYPTION_VERSION_UNSUPPORTED', 400);
  }
  const versionNumber = Number(versionMatch[1]);
  if (!Number.isInteger(versionNumber) || versionNumber < 1) {
    throw encryptionError('Version de chiffrement non prise en charge.', 'ENCRYPTION_VERSION_UNSUPPORTED', 400);
  }
  const version = parseVersion(versionNumber);
  const iv = Buffer.from(parts[2], 'base64url');
  const tag = Buffer.from(parts[3], 'base64url');
  const ciphertext = Buffer.from(parts[4], 'base64url');
  if (iv.length !== IV_BYTES || tag.length !== 16) {
    throw encryptionError('Format de données chiffrées invalide.', 'ENCRYPTION_INVALID_PAYLOAD', 400);
  }
  return { version, iv, tag, ciphertext };
}

function decrypt(envelope, options = {}) {
  const parsed = parseEnvelope(envelope);
  const config = loadEncryptionConfig(options.env || process.env);
  const key = config.keys.get(parsed.version);
  if (!key) {
    throw encryptionError(
      `Version de chiffrement non prise en charge : v${parsed.version}.`,
      'ENCRYPTION_VERSION_UNSUPPORTED',
      400
    );
  }

  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, parsed.iv);
    decipher.setAAD(Buffer.from(`${ENVELOPE_PREFIX}:v${parsed.version}`, 'utf8'));
    decipher.setAuthTag(parsed.tag);
    const plaintext = Buffer.concat([decipher.update(parsed.ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  } catch (_) {
    throw encryptionError(
      'Impossible de déchiffrer les données : clé incorrecte ou données altérées.',
      'ENCRYPTION_DECRYPT_FAILED',
      422
    );
  }
}

function hash(value, options = {}) {
  const algorithm = String(options.algorithm || 'sha256');
  if (!['sha256', 'sha512', 'sha1'].includes(algorithm)) {
    throw encryptionError('Algorithme de hachage non pris en charge.', 'ENCRYPTION_INVALID_INPUT', 400);
  }
  let input;
  if (typeof value === 'string') input = value;
  else if (Buffer.isBuffer(value)) input = value;
  else input = JSON.stringify(value ?? null);
  return crypto.createHash(algorithm).update(input).digest(options.encoding || 'hex');
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(`${ENVELOPE_PREFIX}:v`);
}

function encryptFields(object = {}, fields = [], options = {}) {
  if (!object || typeof object !== 'object') {
    throw encryptionError('Objet à chiffrer invalide.', 'ENCRYPTION_INVALID_INPUT', 400);
  }
  const copy = { ...object };
  for (const field of fields) {
    if (copy[field] === undefined || copy[field] === null) continue;
    if (isEncrypted(copy[field])) continue;
    copy[field] = encrypt(String(copy[field]), options);
  }
  return copy;
}

function decryptFields(object = {}, fields = [], options = {}) {
  if (!object || typeof object !== 'object') {
    throw encryptionError('Objet à déchiffrer invalide.', 'ENCRYPTION_INVALID_INPUT', 400);
  }
  const copy = { ...object };
  for (const field of fields) {
    if (typeof copy[field] !== 'string' || !isEncrypted(copy[field])) continue;
    copy[field] = decrypt(copy[field], options);
  }
  return copy;
}

function getEncryptionStatus(env = process.env) {
  const config = loadEncryptionConfig(env);
  return {
    configured: config.configured,
    algorithm: config.algorithm,
    versions: [...config.keys.keys()].sort((a, b) => a - b),
    activeVersion: config.configured ? config.version : null,
    keyId: config.configured ? generateKeyId(config.version) : null,
  };
}

module.exports = {
  ENVELOPE_PREFIX,
  decrypt,
  decryptFields,
  encrypt,
  encryptFields,
  generateKeyId,
  getEncryptionStatus,
  hash,
  isEncrypted,
};
