export const AUDIO_UPLOAD_MAX_ATTEMPTS = 3;
export const AUDIO_ENCRYPTION_KEY_NAME = 'goon.meeting-audio.key.v1';
export const AUDIO_ENCRYPTION_AAD = 'goon-meeting-audio-v1';

export function audioError(message, code = 'AUDIO_UPLOAD_ERROR', status = 400, extra = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  Object.assign(error, extra);
  return error;
}

function lazyRequire(name) {
  try {
    // Static requires only: Metro cannot transform a dynamic require(variable).
    if (name === 'expo-file-system/legacy') return require('expo-file-system/legacy');
    if (name === 'expo-secure-store') return require('expo-secure-store');
    if (name === 'expo-crypto') return require('expo-crypto');
    if (name === '@noble/ciphers/aes.js') return require('@noble/ciphers/aes.js');
    return null;
  } catch (_) {
    return null;
  }
}

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const clean = String(hex || '').trim();
  if (!/^[a-f0-9]+$/i.test(clean) || clean.length % 2 !== 0) {
    throw audioError('Clé de chiffrement audio invalide.', 'AUDIO_ENCRYPTION_KEY_INVALID', 500);
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function utf8ToBytes(text) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(text));
  return Uint8Array.from(unescape(encodeURIComponent(String(text))), (char) => char.charCodeAt(0));
}

function bytesToUtf8(bytes) {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
  return decodeURIComponent(escape(String.fromCharCode(...bytes)));
}

function base64ToBytes(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(clean, 'base64'));
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}

function resolveGcm(gcmModule) {
  if (gcmModule && typeof gcmModule.gcm === 'function') return gcmModule.gcm;
  const aes = lazyRequire('@noble/ciphers/aes.js');
  if (aes && typeof aes.gcm === 'function') return aes.gcm;
  throw audioError('Module de chiffrement audio indisponible.', 'AUDIO_ENCRYPTION_UNAVAILABLE', 503);
}

async function resolveKey({ secureStore, cryptoModule, keyName = AUDIO_ENCRYPTION_KEY_NAME }) {
  const store = secureStore || lazyRequire('expo-secure-store');
  const crypto = cryptoModule || lazyRequire('expo-crypto');
  if (!store || typeof store.getItemAsync !== 'function' || typeof store.setItemAsync !== 'function') {
    throw audioError('Stockage sécurisé indisponible pour la clé audio.', 'AUDIO_SECURE_STORE_UNAVAILABLE', 503);
  }
  const saved = await store.getItemAsync(keyName);
  if (/^[a-f0-9]{64}$/i.test(saved || '')) return hexToBytes(saved);
  if (!crypto || typeof crypto.getRandomBytesAsync !== 'function') {
    throw audioError('Générateur aléatoire indisponible pour la clé audio.', 'AUDIO_ENCRYPTION_UNAVAILABLE', 503);
  }
  const key = await crypto.getRandomBytesAsync(32);
  await store.setItemAsync(keyName, bytesToHex(key), {
    keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return key;
}

async function resolveNonce({ cryptoModule, nonceBytes = null }) {
  if (nonceBytes) return nonceBytes;
  const crypto = cryptoModule || lazyRequire('expo-crypto');
  if (!crypto || typeof crypto.getRandomBytesAsync !== 'function') {
    throw audioError('Générateur aléatoire indisponible pour le chiffrement audio.', 'AUDIO_ENCRYPTION_UNAVAILABLE', 503);
  }
  return crypto.getRandomBytesAsync(12);
}

function defaultTempUri(fileSystem, suffix) {
  const base = fileSystem?.cacheDirectory || fileSystem?.documentDirectory || '';
  if (!base) throw audioError('Répertoire temporaire indisponible.', 'AUDIO_TEMP_UNAVAILABLE', 503);
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}meeting-audio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${suffix}`;
}

// Encrypts the local recording (AES-256-GCM) before it stays on the device.
export async function encryptRecordingFile({
  sourceUri,
  destinationUri = null,
  fileSystem = null,
  cryptoModule = null,
  secureStore = null,
  gcmModule = null,
  keyName = AUDIO_ENCRYPTION_KEY_NAME,
  deleteSource = true,
  nonceBytes = null,
} = {}) {
  if (!sourceUri) throw audioError('Fichier audio source obligatoire.', 'AUDIO_FILE_MISSING', 400);
  const fs = fileSystem || lazyRequire('expo-file-system/legacy');
  if (!fs || typeof fs.readAsStringAsync !== 'function' || typeof fs.writeAsStringAsync !== 'function') {
    throw audioError('Système de fichiers indisponible.', 'AUDIO_FILE_SYSTEM_UNAVAILABLE', 503);
  }
  const gcm = resolveGcm(gcmModule);
  const key = await resolveKey({ secureStore, cryptoModule, keyName });
  const nonce = await resolveNonce({ cryptoModule, nonceBytes });
  const targetUri = destinationUri || defaultTempUri(fs, 'enc');

  const base64 = await fs.readAsStringAsync(sourceUri, { encoding: 'base64' });
  const plainBytes = base64ToBytes(base64);
  const encrypted = gcm(key, nonce, utf8ToBytes(AUDIO_ENCRYPTION_AAD)).encrypt(plainBytes);
  const envelope = JSON.stringify({
    v: 1,
    alg: 'aes-256-gcm',
    nonce: bytesToHex(nonce),
    data: bytesToHex(encrypted),
  });
  await fs.writeAsStringAsync(targetUri, bytesToBase64(utf8ToBytes(envelope)), { encoding: 'base64' });
  if (deleteSource && typeof fs.deleteAsync === 'function' && sourceUri !== targetUri) {
    try {
      await fs.deleteAsync(sourceUri, { idempotent: true });
    } catch (_) {
      // Source cleanup is best-effort.
    }
  }
  return {
    encryptedUri: targetUri,
    keyName,
    algorithm: 'aes-256-gcm',
    sizeBytes: plainBytes.length,
    encryptedSizeBytes: encrypted.length,
  };
}

export async function decryptRecordingFile({
  encryptedUri,
  destinationUri = null,
  fileSystem = null,
  cryptoModule = null,
  secureStore = null,
  gcmModule = null,
  keyName = AUDIO_ENCRYPTION_KEY_NAME,
} = {}) {
  if (!encryptedUri) throw audioError('Fichier audio chiffré obligatoire.', 'AUDIO_FILE_MISSING', 400);
  const fs = fileSystem || lazyRequire('expo-file-system/legacy');
  if (!fs || typeof fs.readAsStringAsync !== 'function' || typeof fs.writeAsStringAsync !== 'function') {
    throw audioError('Système de fichiers indisponible.', 'AUDIO_FILE_SYSTEM_UNAVAILABLE', 503);
  }
  const gcm = resolveGcm(gcmModule);
  const key = await resolveKey({ secureStore, cryptoModule, keyName });
  const targetUri = destinationUri || defaultTempUri(fs, 'upload');

  const base64 = await fs.readAsStringAsync(encryptedUri, { encoding: 'base64' });
  let envelope;
  try {
    envelope = JSON.parse(bytesToUtf8(base64ToBytes(base64)));
  } catch (_) {
    throw audioError('Fichier audio chiffré invalide.', 'AUDIO_DECRYPT_FAILED', 422);
  }
  if (envelope?.v !== 1 || envelope?.alg !== 'aes-256-gcm' || !envelope?.nonce || !envelope?.data) {
    throw audioError('Enveloppe audio chiffrée invalide.', 'AUDIO_DECRYPT_FAILED', 422);
  }
  let plain;
  try {
    plain = gcm(key, hexToBytes(envelope.nonce), utf8ToBytes(AUDIO_ENCRYPTION_AAD)).decrypt(hexToBytes(envelope.data));
  } catch (_) {
    throw audioError('Déchiffrement audio impossible.', 'AUDIO_DECRYPT_FAILED', 422);
  }
  await fs.writeAsStringAsync(targetUri, bytesToBase64(plain), { encoding: 'base64' });
  return { uri: targetUri, sizeBytes: plain.length };
}

export async function clearTemporaryFiles({ uris = [], fileSystem = null } = {}) {
  const fs = fileSystem || lazyRequire('expo-file-system/legacy');
  if (!fs || typeof fs.deleteAsync !== 'function') return { deleted: 0 };
  let deleted = 0;
  for (const uri of uris) {
    if (!uri) continue;
    try {
      await fs.deleteAsync(uri, { idempotent: true });
      deleted += 1;
    } catch (_) {
      // Ignore missing temp files.
    }
  }
  return { deleted };
}

// Retries uploads on network interruption; the encrypted temp file stays available until success.
export async function uploadWithRetry({
  uploadFn,
  maxAttempts = AUDIO_UPLOAD_MAX_ATTEMPTS,
  retryDelayMs = 500,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onRetry = null,
  shouldRetry = null,
} = {}) {
  if (typeof uploadFn !== 'function') throw audioError('Fonction d’upload requise.', 'AUDIO_UPLOAD_INVALID', 400);
  const attempts = Math.min(Math.max(Number(maxAttempts) || AUDIO_UPLOAD_MAX_ATTEMPTS, 1), 5);
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await uploadFn(attempt);
    } catch (error) {
      lastError = error;
      const retryAllowed = attempt < attempts && (typeof shouldRetry !== 'function' || shouldRetry(error, attempt));
      if (!retryAllowed) break;
      if (typeof onRetry === 'function') {
        try {
          onRetry({ attempt, error, delayMs: retryDelayMs * (2 ** (attempt - 1)) });
        } catch (_) {
          // Listener errors are ignored.
        }
      }
      await sleep(retryDelayMs * (2 ** (attempt - 1)));
    }
  }
  throw lastError;
}

export async function uploadRecording({
  fileUri,
  meetingId,
  recordingId,
  endpointBase = '/meetings',
  fileName = 'meeting.m4a',
  mimeType = 'audio/mp4',
  size = null,
  duration = null,
  api,
  fileSystem = null,
  uploadFn = null,
  fetchImpl = null,
  encrypt = true,
  secureStore = null,
  cryptoModule = null,
  gcmModule = null,
  keyName = AUDIO_ENCRYPTION_KEY_NAME,
  maxAttempts = AUDIO_UPLOAD_MAX_ATTEMPTS,
  retryDelayMs = 500,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onRetry = null,
  cleanup = true,
} = {}) {
  if (!fileUri) throw audioError('Fichier audio introuvable.', 'AUDIO_FILE_MISSING', 400);
  if (!meetingId || !recordingId) throw audioError('Réunion et enregistrement obligatoires.', 'AUDIO_UPLOAD_INVALID', 400);
  if (!api || typeof api.post !== 'function') throw audioError('Client API requis pour l’upload.', 'AUDIO_UPLOAD_INVALID', 400);

  const fs = fileSystem || lazyRequire('expo-file-system/legacy');
  let encryptedUri = null;
  let uploadUri = fileUri;
  let success = false;

  try {
    if (encrypt) {
      const encrypted = await encryptRecordingFile({
        sourceUri: fileUri,
        fileSystem: fs,
        cryptoModule,
        secureStore,
        gcmModule,
        keyName,
      });
      encryptedUri = encrypted.encryptedUri;
      const decrypted = await decryptRecordingFile({
        encryptedUri,
        fileSystem: fs,
        cryptoModule,
        secureStore,
        gcmModule,
        keyName,
      });
      uploadUri = decrypted.uri;
    }

    const basePath = `/${String(endpointBase || '/meetings').replace(/^\/+|\/+$/g, '')}`;
    const intentResponse = await api.post(`${basePath}/${encodeURIComponent(meetingId)}/recordings/upload-url`, {
      recordingId,
      fileName,
      mimeType,
      size,
      duration,
    });
    const intent = intentResponse?.data?.data || intentResponse?.data || intentResponse;
    if (!intent?.uploadUrl) {
      throw audioError('URL d’upload sécurisée indisponible.', 'AUDIO_UPLOAD_URL_MISSING', 502);
    }

    const isLocalUpload = intent.storageProvider === 'local' || String(intent.uploadUrl || '').startsWith('local://');
    const uploadLocalFile = async () => {
      const form = new FormData();
      form.append('file', { uri: uploadUri, name: fileName, type: mimeType });
      return api.post(
        `${basePath}/${encodeURIComponent(meetingId)}/recordings/${encodeURIComponent(recordingId)}/upload`,
        form,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
    };

    const performUpload = typeof uploadFn === 'function'
      ? uploadFn
      : async ({ uploadUrl, method, headers, fileUri: uri }) => {
        if (fs && typeof fs.uploadAsync === 'function') {
          const uploadType = fs.FileSystemUploadType?.BINARY_CONTENT ?? 'binary';
          const result = await fs.uploadAsync(uploadUrl, uri, {
            httpMethod: method || 'PUT',
            uploadType,
            headers,
          });
          if (!result || result.status < 200 || result.status >= 300) {
            throw audioError('Upload audio échoué.', 'AUDIO_UPLOAD_FAILED', 502, { status: result?.status || 0 });
          }
          return result;
        }
        if (typeof fetchImpl === 'function') {
          const response = await fetchImpl(uploadUrl, { method: method || 'PUT', headers });
          if (!response || !response.ok) {
            throw audioError('Upload audio échoué.', 'AUDIO_UPLOAD_FAILED', 502, { status: response?.status || 0 });
          }
          return response;
        }
        throw audioError('Aucun moyen d’upload disponible.', 'AUDIO_UPLOAD_UNAVAILABLE', 503);
      };

    const uploadResult = await uploadWithRetry({
      maxAttempts,
      retryDelayMs,
      sleep,
      onRetry,
      uploadFn: isLocalUpload && typeof uploadFn !== 'function'
        ? () => uploadLocalFile()
        : (attempt) => performUpload({
          uploadUrl: intent.uploadUrl,
          method: intent.method || 'PUT',
          headers: { 'Content-Type': mimeType },
          fileUri: uploadUri,
          attempt,
          recordingId,
          meetingId,
        }),
    });

    const completeResponse = await api.post(
      `${basePath}/${encodeURIComponent(meetingId)}/recordings/${encodeURIComponent(recordingId)}/complete`,
      { fileName, mimeType, size, duration }
    );
    const recording = completeResponse?.data?.data || completeResponse?.data || completeResponse;
    success = true;
    return { recordingId, meetingId, recording, upload: uploadResult };
  } catch (error) {
    if (error && typeof error === 'object') {
      error.pendingUpload = {
        meetingId,
        recordingId,
        encryptedUri,
        fileName,
        mimeType,
        size,
        duration,
      };
    }
    throw error;
  } finally {
    if (cleanup) {
      const toDelete = [];
      if (uploadUri && uploadUri !== fileUri) toDelete.push(uploadUri);
      if (success && encryptedUri) toDelete.push(encryptedUri);
      if (toDelete.length) await clearTemporaryFiles({ uris: toDelete, fileSystem: fs });
    }
  }
}
