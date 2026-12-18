const encryptionService = require('../encryptionService');
const { loadEncryptionConfig } = require('../../config/encryption');

function encryptionError(message, code = 'PRIVACY_ENCRYPTION_REQUIRED', status = 503) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function isEncryptionRequired(policy = {}) {
  return policy.encryptionRequired === true || policy.encryption?.required === true;
}

function assertEncryptionReady(policy = {}, options = {}) {
  const env = options.env || process.env;
  const status = encryptionService.getEncryptionStatus(env);
  if (!isEncryptionRequired(policy)) {
    return { required: false, configured: status.configured, ready: true, status };
  }
  if (!status.configured) {
    throw encryptionError(
      'La politique de confidentialité exige le chiffrement des données de réunion, mais la clé MEETING_ENCRYPTION_KEY n’est pas configurée.',
      'PRIVACY_ENCRYPTION_CONFIGURATION_MISSING',
      503
    );
  }
  return { required: true, configured: true, ready: true, status };
}

function encryptValue(value, options = {}) {
  if (typeof value !== 'string') return value;
  if (encryptionService.isEncrypted(value)) return value;
  return encryptionService.encrypt(value, { env: options.env || process.env });
}

function decryptValue(value, options = {}) {
  if (typeof value !== 'string' || !encryptionService.isEncrypted(value)) return value;
  return encryptionService.decrypt(value, { env: options.env || process.env });
}

function encryptSegments(segments = [], policy = {}, options = {}) {
  if (!isEncryptionRequired(policy)) return { segments: Array.isArray(segments) ? segments : [], encrypted: false };
  assertEncryptionReady(policy, options);
  const scope = policy.encryption?.scope || [];
  if (Array.isArray(scope) && scope.length && !scope.includes('transcript')) {
    return { segments: Array.isArray(segments) ? segments : [], encrypted: false };
  }
  const env = options.env || process.env;
  const encryptionVersion = loadEncryptionConfig(env).version;
  const encryptedSegments = (Array.isArray(segments) ? segments : []).map((raw) => {
    const segment = typeof raw?.toObject === 'function' ? raw.toObject() : { ...(raw || {}) };
    if (segment.encrypted === true && encryptionService.isEncrypted(segment.text)) return segment;
    return {
      ...segment,
      text: encryptValue(String(segment.text || ''), { env }),
      encrypted: true,
      encryptionVersion,
    };
  });
  return { segments: encryptedSegments, encrypted: true, encryptionVersion };
}

function decryptSegments(segments = [], options = {}) {
  const env = options.env || process.env;
  return (Array.isArray(segments) ? segments : []).map((raw) => {
    const segment = typeof raw?.toObject === 'function' ? raw.toObject() : { ...(raw || {}) };
    if (segment.encrypted === true && encryptionService.isEncrypted(segment.text)) {
      try {
        return { ...segment, text: encryptionService.decrypt(segment.text, { env }), encrypted: false };
      } catch (_) {
        return { ...segment, text: '', encrypted: true, decryptionFailed: true };
      }
    }
    return segment;
  });
}

function encryptSummaries(summaries = {}, policy = {}, options = {}) {
  if (!isEncryptionRequired(policy)) return { summaries, encrypted: false };
  assertEncryptionReady(policy, options);
  const scope = policy.encryption?.scope || [];
  if (Array.isArray(scope) && scope.length && !scope.includes('summary')) {
    return { summaries, encrypted: false };
  }
  const env = options.env || process.env;
  const encrypted = {};
  for (const [key, value] of Object.entries(summaries || {})) {
    encrypted[key] = typeof value === 'string' ? encryptValue(value, { env }) : value;
  }
  return { summaries: encrypted, encrypted: true };
}

function decryptSummaries(summaries = {}, options = {}) {
  const env = options.env || process.env;
  const result = {};
  for (const [key, value] of Object.entries(summaries || {})) {
    if (typeof value === 'string' && encryptionService.isEncrypted(value)) {
      try {
        result[key] = encryptionService.decrypt(value, { env });
      } catch (_) {
        result[key] = '';
        result.decryptionFailed = true;
      }
    } else {
      result[key] = value;
    }
  }
  return result;
}

function encryptTextForPolicy(text, policy = {}, options = {}) {
  if (!isEncryptionRequired(policy)) return { value: text, encrypted: false };
  assertEncryptionReady(policy, options);
  return { value: encryptValue(text, options), encrypted: true };
}

function buildAudioEncryptionMetadata(policy = {}, options = {}) {
  const status = assertEncryptionReady(policy, options);
  if (!isEncryptionRequired(policy)) return { required: false, encrypted: false };
  return {
    required: true,
    encrypted: true,
    serverSideEncryption: true,
    keyId: status.status.keyId,
    algorithm: status.status.algorithm,
  };
}

module.exports = {
  assertEncryptionReady,
  buildAudioEncryptionMetadata,
  decryptSegments,
  decryptSummaries,
  decryptValue,
  encryptSegments,
  encryptSummaries,
  encryptTextForPolicy,
  encryptValue,
  isEncryptionRequired,
};
