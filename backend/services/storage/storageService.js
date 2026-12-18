const { storageError, validateStorageKey } = require('./providers/providerUtils');
const { createLocalStorageProvider } = require('./providers/localStorageProvider');
const { createS3StorageProvider } = require('./providers/s3StorageProvider');
const { createR2StorageProvider } = require('./providers/r2StorageProvider');
const { createGcsStorageProvider } = require('./providers/gcsStorageProvider');

const STORAGE_PROVIDER_NAMES = ['local', 's3', 'r2', 'gcs'];

function normalizeProviderName(value) {
  const name = String(value || 'local').trim().toLowerCase();
  if (!STORAGE_PROVIDER_NAMES.includes(name)) {
    throw storageError(`Fournisseur de stockage inconnu : ${name || '(vide)'}`, 'STORAGE_PROVIDER_UNKNOWN', 400);
  }
  return name;
}

function selectProvider(providerName = null, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const env = opts.env && typeof opts.env === 'object' ? opts.env : process.env;
  const name = normalizeProviderName(providerName || env.STORAGE_PROVIDER || 'local');

  if (name === 'local') {
    return createLocalStorageProvider({
      baseDir: opts.baseDir || env.MEETING_LOCAL_STORAGE_DIR,
      signingSecret: opts.signingSecret || env.MEETING_STORAGE_SIGNING_SECRET,
    });
  }
  if (name === 's3') {
    return createS3StorageProvider({ env, bucket: opts.bucket || env.AWS_BUCKET || env.AWS_S3_BUCKET });
  }
  if (name === 'r2') {
    return createR2StorageProvider({ env, bucket: opts.bucket || env.R2_BUCKET });
  }
  return createGcsStorageProvider({ env, bucket: opts.bucket || env.GCS_BUCKET });
}

function resolveProvider(provider = null, providerOptions = {}) {
  if (provider && typeof provider === 'object' && typeof provider.upload === 'function') return provider;
  return selectProvider(typeof provider === 'string' ? provider : null, providerOptions);
}

async function uploadFile({
  key,
  body,
  buffer,
  contentType = 'application/octet-stream',
  metadata = {},
  provider = null,
  providerOptions = {},
} = {}) {
  const instance = resolveProvider(provider, providerOptions);
  validateStorageKey(key);
  return instance.upload({
    key,
    body: body !== undefined ? body : buffer,
    contentType,
    metadata,
  });
}

async function deleteFile({ key, provider = null, providerOptions = {} } = {}) {
  const instance = resolveProvider(provider, providerOptions);
  validateStorageKey(key);
  return instance.delete({ key });
}

async function getSignedUrl({ key, expiresInSec = 300, operation = 'get', provider = null, providerOptions = {} } = {}) {
  const instance = resolveProvider(provider, providerOptions);
  validateStorageKey(key);
  return instance.createSignedUrl({ key, expiresInSec, operation });
}

async function getFileMetadata({ key, provider = null, providerOptions = {} } = {}) {
  const instance = resolveProvider(provider, providerOptions);
  validateStorageKey(key);
  return instance.getMetadata({ key });
}

async function fileExists({ key, provider = null, providerOptions = {} } = {}) {
  const instance = resolveProvider(provider, providerOptions);
  validateStorageKey(key);
  return instance.exists({ key });
}

async function downloadFile({ key, provider = null, providerOptions = {} } = {}) {
  const instance = resolveProvider(provider, providerOptions);
  validateStorageKey(key);
  if (typeof instance.download !== 'function') {
    throw storageError('Téléchargement non supporté par ce fournisseur de stockage.', 'STORAGE_DOWNLOAD_UNSUPPORTED', 501);
  }
  return instance.download({ key });
}

module.exports = {
  STORAGE_PROVIDER_NAMES,
  deleteFile,
  downloadFile,
  fileExists,
  getFileMetadata,
  getSignedUrl,
  normalizeProviderName,
  selectProvider,
  uploadFile,
};
