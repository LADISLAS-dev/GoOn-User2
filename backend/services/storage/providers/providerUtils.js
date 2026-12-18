function storageError(message, code = 'STORAGE_ERROR', status = 500) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function validateStorageKey(key) {
  const raw = String(key ?? '').trim();
  if (!raw || raw.length > 500) {
    throw storageError('Clé de stockage invalide.', 'STORAGE_INVALID_KEY', 400);
  }
  if (raw.startsWith('/') || raw.includes('\\') || /[\u0000-\u001F\u007F]/.test(raw)) {
    throw storageError('Clé de stockage invalide.', 'STORAGE_INVALID_KEY', 400);
  }
  const segments = raw.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw storageError('Clé de stockage invalide.', 'STORAGE_INVALID_KEY', 400);
  }
  return raw;
}

function normalizeExpiresIn(seconds, fallback = 300) {
  if (seconds === undefined || seconds === null || seconds === '') return fallback;
  const value = Number(seconds);
  if (!Number.isInteger(value) || value < 1 || value > 86400) {
    throw storageError('Durée d’URL signée invalide (entre 1 et 86400 secondes).', 'STORAGE_INVALID_EXPIRY', 400);
  }
  return value;
}

function normalizeOperation(operation) {
  const value = String(operation || 'get').trim().toLowerCase();
  if (!['get', 'put'].includes(value)) {
    throw storageError('Opération d’URL signée invalide.', 'STORAGE_INVALID_OPERATION', 400);
  }
  return value;
}

// Phase 1.8 cloud providers are architecture stubs: no network call is made.
function disabledProvider(name) {
  const fail = async () => {
    throw storageError(
      `Le fournisseur de stockage ${name} n’est pas activé en Phase 1.8.`,
      'STORAGE_PROVIDER_NOT_ENABLED',
      503
    );
  };
  return {
    name,
    upload: fail,
    delete: fail,
    exists: fail,
    getMetadata: fail,
    createSignedUrl: fail,
  };
}

module.exports = {
  disabledProvider,
  normalizeExpiresIn,
  normalizeOperation,
  storageError,
  validateStorageKey,
};
