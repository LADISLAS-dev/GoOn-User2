const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_DOCUMENT_CONTENT_LENGTH,
  normalizeBusinessDocument,
  validatePrivateDocumentFile,
} = require('../services/businessDocumentService');

test('business documents normalize bounded content and category', () => {
  const document = normalizeBusinessDocument({
    title: '  Refund policy ',
    category: 'policy',
    content: '  Customers may request a refund within 14 days.  ',
    companyId: 'untrusted-company-id',
  });

  assert.deepEqual(document, {
    title: 'Refund policy',
    content: 'Customers may request a refund within 14 days.',
    category: 'policy',
  });
});

test('business documents require text and restrict categories', () => {
  assert.throws(() => normalizeBusinessDocument({ title: '', content: 'text' }), { status: 400 });
  assert.throws(() => normalizeBusinessDocument({ title: 'Policy', content: '' }), { status: 400 });
  assert.throws(() => normalizeBusinessDocument({ title: 'Policy', content: 'text', category: 'secret_file' }), { status: 400 });
  assert.equal(normalizeBusinessDocument({ title: 'Long note', content: 'x'.repeat(MAX_DOCUMENT_CONTENT_LENGTH + 50) }).content.length, MAX_DOCUMENT_CONTENT_LENGTH);
});

test('private document uploads accept only valid PDF and UTF-8 text files', () => {
  assert.deepEqual(validatePrivateDocumentFile({
    originalName: 'policy.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7 content'),
  }), { format: 'pdf', mimeType: 'application/pdf' });
  assert.deepEqual(validatePrivateDocumentFile({
    originalName: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Internal notes', 'utf8'),
  }), { format: 'txt', mimeType: 'text/plain' });
  assert.throws(() => validatePrivateDocumentFile({
    originalName: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf'),
  }), { status: 400 });
  assert.throws(() => validatePrivateDocumentFile({
    originalName: 'page.html', mimeType: 'text/html', buffer: Buffer.from('<script/>'),
  }), { status: 400 });
});