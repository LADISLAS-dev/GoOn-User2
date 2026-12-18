const crypto = require('crypto');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { normalizeExpiresIn, normalizeOperation, storageError, validateStorageKey } = require('./providerUtils');

function createLocalStorageProvider(options = {}) {
  const baseDir = path.resolve(String(
    options.baseDir || process.env.MEETING_LOCAL_STORAGE_DIR || path.join(os.tmpdir(), 'goon-meeting-storage')
  ));
  const signingSecret = String(
    options.signingSecret || process.env.MEETING_STORAGE_SIGNING_SECRET || crypto.randomBytes(32).toString('hex')
  );
  const basePrefix = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;

  function resolveFilePath(key) {
    const safeKey = validateStorageKey(key);
    const target = path.resolve(baseDir, safeKey);
    if (target !== baseDir && !target.startsWith(basePrefix)) {
      throw storageError('Clé de stockage hors du répertoire autorisé.', 'STORAGE_INVALID_KEY', 400);
    }
    return { safeKey, target };
  }

  function metaPath(target) {
    return `${target}.meta.json`;
  }

  async function readMeta(target) {
    try {
      const raw = await fs.readFile(metaPath(target), 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  async function upload({ key, body, buffer, contentType = 'application/octet-stream', metadata = {} } = {}) {
    const { safeKey, target } = resolveFilePath(key);
    const payload = body !== undefined ? body : buffer;
    let bytes;
    if (Buffer.isBuffer(payload)) bytes = payload;
    else if (typeof payload === 'string') bytes = Buffer.from(payload, 'utf8');
    else if (payload instanceof Uint8Array) bytes = Buffer.from(payload);
    else throw storageError('Contenu de fichier invalide.', 'STORAGE_INVALID_BODY', 400);

    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes);
    const safeMetadata = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
    await fs.writeFile(
      metaPath(target),
      JSON.stringify({ contentType: String(contentType || 'application/octet-stream').slice(0, 120), metadata: safeMetadata }),
      'utf8'
    );

    return {
      provider: 'local',
      key: safeKey,
      size: bytes.length,
      contentType: String(contentType || 'application/octet-stream').slice(0, 120),
      etag: crypto.createHash('sha256').update(bytes).digest('hex'),
      metadata: safeMetadata,
      uploadedAt: new Date().toISOString(),
    };
  }

  async function exists({ key } = {}) {
    const { target } = resolveFilePath(key);
    try {
      await fs.access(target);
      return true;
    } catch (_) {
      return false;
    }
  }

  async function getMetadata({ key } = {}) {
    const { safeKey, target } = resolveFilePath(key);
    let stat;
    try {
      stat = await fs.stat(target);
    } catch (_) {
      return null;
    }
    const meta = await readMeta(target);
    return {
      provider: 'local',
      key: safeKey,
      size: stat.size,
      contentType: meta.contentType || 'application/octet-stream',
      metadata: meta.metadata && typeof meta.metadata === 'object' ? meta.metadata : {},
      createdAt: stat.birthtime.toISOString(),
      updatedAt: stat.mtime.toISOString(),
    };
  }

  async function remove({ key } = {}) {
    const { safeKey, target } = resolveFilePath(key);
    let deleted = false;
    try {
      await fs.unlink(target);
      deleted = true;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw storageError('Suppression locale échouée.', 'STORAGE_DELETE_FAILED', 500);
    }
    try {
      await fs.unlink(metaPath(target));
    } catch (_) {
      // Sidecar metadata is optional.
    }
    return { provider: 'local', key: safeKey, deleted };
  }

  function createSignedUrl({ key, expiresInSec = 300, operation = 'get' } = {}) {
    const { safeKey } = resolveFilePath(key);
    const ttl = normalizeExpiresIn(expiresInSec);
    const op = normalizeOperation(operation);
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
    const signature = crypto
      .createHmac('sha256', signingSecret)
      .update(`${op}:${safeKey}:${expiresAt}`)
      .digest('hex');
    const encodedKey = safeKey.split('/').map(encodeURIComponent).join('/');
    const url = `local://meeting-storage/${encodedKey}?operation=${op}&expires=${encodeURIComponent(expiresAt)}&signature=${signature}`;
    return {
      provider: 'local',
      key: safeKey,
      url,
      method: op === 'put' ? 'PUT' : 'GET',
      expiresAt,
      expiresInSec: ttl,
      signed: true,
    };
  }

  async function download({ key } = {}) {
    const { target } = resolveFilePath(key);
    try {
      return await fs.readFile(target);
    } catch (_) {
      throw storageError('Téléchargement local échoué.', 'STORAGE_DOWNLOAD_FAILED', 404);
    }
  }

  return {
    name: 'local',
    upload,
    delete: remove,
    exists,
    getMetadata,
    createSignedUrl,
    download,
  };
}

module.exports = {
  createLocalStorageProvider,
};
