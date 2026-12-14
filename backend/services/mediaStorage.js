const fs = require('fs');
const path = require('path');

let cloudinaryClient = null;

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
}

function getCloudinaryClient() {
  if (!isCloudinaryConfigured()) return null;
  if (cloudinaryClient) return cloudinaryClient;

  const { v2: cloudinary } = require('cloudinary');
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });

  cloudinaryClient = cloudinary;
  return cloudinaryClient;
}

async function removeLocalFile(filePath) {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (_) {
    // best effort cleanup
  }
}

async function storeUploadedFile(file, options = {}) {
  if (!file?.path) return '';

  const folder = options.folder || 'goon';
  const localPrefix = options.localPrefix || '/uploads/';
  const fallbackUrl = `${localPrefix}${path.basename(file.path)}`;

  const cloudinary = getCloudinaryClient();
  if (!cloudinary) {
    if (process.env.NODE_ENV === 'production') {
      await removeLocalFile(file.path);
      const error = new Error('Le stockage média persistant n’est pas configuré.');
      error.status = 503;
      error.code = 'PUBLIC_MEDIA_STORAGE_NOT_CONFIGURED';
      throw error;
    }
    return fallbackUrl;
  }

  try {
    const result = await cloudinary.uploader.upload(file.path, {
      folder,
      resource_type: 'auto',
      use_filename: true,
      unique_filename: true,
    });

    await removeLocalFile(file.path);
    return result?.secure_url || result?.url || fallbackUrl;
  } catch (err) {
    if (process.env.NODE_ENV === 'production') {
      await removeLocalFile(file.path);
      const error = new Error('Le stockage média persistant est indisponible.');
      error.status = 503;
      error.code = 'PUBLIC_MEDIA_STORAGE_FAILED';
      throw error;
    }
    console.warn('Cloudinary upload failed, fallback to local file:', err?.message || err);
    return fallbackUrl;
  }
}

async function storePrivateDocument(file) {
  const cloudinary = getCloudinaryClient();
  if (!cloudinary) {
    await removeLocalFile(file?.path);
    const error = new Error('Le stockage privé des documents n’est pas configuré.');
    error.status = 503;
    error.code = 'PRIVATE_DOCUMENT_STORAGE_NOT_CONFIGURED';
    throw error;
  }

  try {
    const result = await cloudinary.uploader.upload(file.path, {
      folder: 'goon/private-documents',
      resource_type: 'raw',
      type: 'authenticated',
      access_mode: 'authenticated',
      use_filename: true,
      unique_filename: true,
      overwrite: false,
    });
    return {
      publicId: result.public_id,
      format: result.format || path.extname(file.originalname || '').slice(1).toLowerCase(),
      sizeBytes: result.bytes || file.size || 0,
    };
  } catch (cause) {
    console.warn('Private document upload failed:', cause?.message || cause);
    const error = new Error('Impossible de stocker le document de façon privée.');
    error.status = 503;
    error.code = 'PRIVATE_DOCUMENT_STORAGE_FAILED';
    throw error;
  } finally {
    await removeLocalFile(file?.path);
  }
}

function createPrivateDocumentDownloadUrl(publicId, format, lifetimeSeconds = 300) {
  const cloudinary = getCloudinaryClient();
  if (!cloudinary) {
    const error = new Error('Le stockage privé des documents n’est pas configuré.');
    error.status = 503;
    error.code = 'PRIVATE_DOCUMENT_STORAGE_NOT_CONFIGURED';
    throw error;
  }
  const expiresAt = Math.floor(Date.now() / 1000) + lifetimeSeconds;
  const url = cloudinary.utils.private_download_url(publicId, format, {
    resource_type: 'raw',
    type: 'authenticated',
    expires_at: expiresAt,
    attachment: true,
  });
  return { url, expiresAt };
}

async function removePrivateDocument(publicId) {
  const cloudinary = getCloudinaryClient();
  if (!cloudinary) {
    const error = new Error('Le stockage privé des documents n’est pas configuré.');
    error.status = 503;
    error.code = 'PRIVATE_DOCUMENT_STORAGE_NOT_CONFIGURED';
    throw error;
  }
  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: 'raw',
    type: 'authenticated',
    invalidate: true,
  });
  if (result?.result !== 'ok' && result?.result !== 'not found') {
    const error = new Error('Impossible de supprimer la pièce jointe privée.');
    error.status = 503;
    error.code = 'PRIVATE_DOCUMENT_DELETE_FAILED';
    throw error;
  }
}

module.exports = {
  createPrivateDocumentDownloadUrl,
  isCloudinaryConfigured,
  removePrivateDocument,
  storePrivateDocument,
  storeUploadedFile,
};