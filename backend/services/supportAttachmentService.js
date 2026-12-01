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

module.exports = {
  getSupportAttachmentDownload,
  MAX_SUPPORT_ATTACHMENT_SIZE,
  removePrivateDocument,
  storeSupportAttachment,
  validateSupportAttachment,
};