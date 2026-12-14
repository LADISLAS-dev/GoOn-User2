const fs = require('fs').promises;
const path = require('path');
const { storePrivateDocument, createPrivateDocumentDownloadUrl, removePrivateDocument } = require('./mediaStorage');

const MAX_SUPPORT_ATTACHMENT_SIZE = 10 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/avif', 'image/gif', 'image/jpeg', 'image/png', 'image/webp']);

function invalidAttachment(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

async function validateSupportAttachment(file) {
  if (!file?.path || !file.originalname || !file.mimetype) {
    throw invalidAttachment('Le fichier reçu est invalide.');
  }
  if (!file.size || file.size > MAX_SUPPORT_ATTACHMENT_SIZE) {
    throw invalidAttachment('La pièce jointe doit faire au maximum 10 Mo.');
  }

  const buffer = await fs.readFile(file.path);
  const extension = path.extname(file.originalname).toLowerCase();
  const mimeType = String(file.mimetype).toLowerCase();

  if (extension === '.pdf' && mimeType === 'application/pdf' && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { format: 'pdf', mimeType };
  }

  if (extension === '.txt' && mimeType === 'text/plain' && !buffer.includes(0)) {
    const text = buffer.toString('utf8');
    if (Buffer.from(text, 'utf8').equals(buffer)) return { format: 'txt', mimeType };
  }

  if (ALLOWED_IMAGE_MIMES.has(mimeType)) {
    const { fileTypeFromBuffer } = await import('file-type');
    const detected = await fileTypeFromBuffer(buffer);
    if (detected?.mime === mimeType && detected.ext) {
      return { format: detected.ext, mimeType };
    }
  }

  throw invalidAttachment('Le contenu de la pièce jointe ne correspond pas à un type autorisé.');
}

async function storeSupportAttachment(file) {
  const fileInfo = await validateSupportAttachment(file);
  const stored = await storePrivateDocument(file);
  return {
    name: path.basename(String(file.originalname)).slice(0, 180),
    mimeType: fileInfo.mimeType,
    format: fileInfo.format,
    sizeBytes: stored.sizeBytes,
    publicId: stored.publicId,
  };
}

function getSupportAttachmentDownload(publicId, format) {
  return createPrivateDocumentDownloadUrl(publicId, format);
}

async function downloadSupportAttachment(publicId, format, { fetchImpl = global.fetch, createDownloadUrl = getSupportAttachmentDownload } = {}) {
  const { url } = createDownloadUrl(publicId, format);
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(20000) });
  } catch (cause) {
    const error = new Error('Impossible de récupérer la pièce jointe privée.');
    error.status = 503;
    error.cause = cause;
    throw error;
  }
  if (!response.ok) {
    const error = new Error('Le stockage privé n’a pas pu fournir la pièce jointe.');
    error.status = 503;
    throw error;
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_SUPPORT_ATTACHMENT_SIZE) {
    const error = new Error('La taille de la pièce jointe est invalide.');
    error.status = 502;
    throw error;
  }
  return {
    buffer,
    contentType: response.headers.get('content-type') || 'application/octet-stream',
  };
}

module.exports = {
  downloadSupportAttachment,
  getSupportAttachmentDownload,
  MAX_SUPPORT_ATTACHMENT_SIZE,
  removePrivateDocument,
  storeSupportAttachment,
  validateSupportAttachment,
};