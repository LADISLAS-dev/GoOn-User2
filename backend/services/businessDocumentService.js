const DOCUMENT_CATEGORIES = new Set(['policy', 'procedure', 'template', 'note']);
const MAX_DOCUMENT_CONTENT_LENGTH = 20000;
const MAX_DOCUMENT_FILE_SIZE = 20 * 1024 * 1024;

function invalidDocument(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function normalizeBusinessDocument(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidDocument('Les informations du document sont invalides.');
  }
  const title = String(input.title || '').trim().slice(0, 120);
  const content = String(input.content || '').trim().slice(0, MAX_DOCUMENT_CONTENT_LENGTH);
  const category = String(input.category || 'note').trim().toLowerCase();
  if (!title) throw invalidDocument('Le titre du document est obligatoire.');
  if (!content) throw invalidDocument('Le contenu du document est obligatoire.');
  if (!DOCUMENT_CATEGORIES.has(category)) throw invalidDocument('La catégorie du document est invalide.');
  return { title, content, category };
}

function validatePrivateDocumentFile({ originalName = '', mimeType = '', buffer } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_DOCUMENT_FILE_SIZE) {
    throw invalidDocument('Le fichier doit contenir au maximum 20 Mo.');
  }
  const extension = String(originalName).split('.').pop()?.toLowerCase();
  if (extension === 'pdf' && mimeType === 'application/pdf' && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { format: 'pdf', mimeType: 'application/pdf' };
  }
  if (extension === 'txt' && mimeType === 'text/plain' && !buffer.includes(0)) {
    const text = buffer.toString('utf8');
    if (Buffer.from(text, 'utf8').equals(buffer)) return { format: 'txt', mimeType: 'text/plain' };
  }
  throw invalidDocument('Seuls les fichiers PDF et TXT valides sont acceptés.');
}

module.exports = {
  DOCUMENT_CATEGORIES,
  MAX_DOCUMENT_FILE_SIZE,
  MAX_DOCUMENT_CONTENT_LENGTH,
  normalizeBusinessDocument,
  validatePrivateDocumentFile,
};