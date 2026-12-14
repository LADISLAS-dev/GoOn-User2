const test = require('node:test');
const assert = require('node:assert/strict');
const { downloadSupportAttachment, MAX_SUPPORT_ATTACHMENT_SIZE } = require('../services/supportAttachmentService');
const supportAttachmentService = require('../services/supportAttachmentService');
const SupportTicket = require('../models/SupportTicket');
const User = require('../models/User');

const ticketId = '507f1f77bcf86cd799439011';
const messageId = '507f1f77bcf86cd799439012';
const attachmentId = '507f1f77bcf86cd799439013';
const requesterId = '507f1f77bcf86cd799439014';

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    set(headers) { this.headers = headers; return this; },
    send(value) { this.body = value; return this; },
  };
}

function downloadHandler(context, routeName) {
  const file = require.resolve(`../routes/${routeName}`);
  delete require.cache[file];
  context.after(() => delete require.cache[file]);
  const router = require(file);
  return router.stack.find((layer) => layer.route?.path === '/tickets/:ticketId/messages/:messageId/attachments/:attachmentId/download').route.stack.at(-1).handle;
}

function ticketWithAttachment(ownerId = requesterId) {
  const attachment = { _id: attachmentId, name: 'receipt.pdf', format: 'pdf', mimeType: 'application/pdf', publicId: 'private/receipt' };
  const message = { attachments: { id: (id) => String(id) === attachmentId ? attachment : null } };
  return { requesterType: 'client', requesterId: ownerId, messages: { id: (id) => String(id) === messageId ? message : null } };
}

test('private attachment proxy fetches a signed URL server-side and returns only file bytes', async () => {
  let fetchedUrl = '';
  const file = Buffer.from('%PDF-1.7 private support document');
  const result = await downloadSupportAttachment('private/document-id', 'pdf', {
    createDownloadUrl: (publicId, format) => {
      assert.equal(publicId, 'private/document-id');
      assert.equal(format, 'pdf');
      return { url: 'https://cloudinary.example/signed-private-file' };
    },
    fetchImpl: async (url) => {
      fetchedUrl = url;
      return { ok: true, headers: { get: () => 'application/pdf' }, arrayBuffer: async () => file };
    },
  });

  assert.equal(fetchedUrl, 'https://cloudinary.example/signed-private-file');
  assert.deepEqual(result.buffer, file);
  assert.equal(result.contentType, 'application/pdf');
});

test('private attachment proxy rejects upstream failures and oversized payloads', async () => {
  await assert.rejects(() => downloadSupportAttachment('private/document-id', 'pdf', {
    createDownloadUrl: () => ({ url: 'https://cloudinary.example/unavailable' }),
    fetchImpl: async () => ({ ok: false, headers: { get: () => 'text/plain' }, arrayBuffer: async () => Buffer.from('denied') }),
  }), { status: 503 });

  const oversized = Buffer.alloc(MAX_SUPPORT_ATTACHMENT_SIZE + 1);
  await assert.rejects(() => downloadSupportAttachment('private/document-id', 'pdf', {
    createDownloadUrl: () => ({ url: 'https://cloudinary.example/oversized' }),
    fetchImpl: async () => ({ ok: true, headers: { get: () => 'application/pdf' }, arrayBuffer: async () => oversized }),
  }), { status: 502 });
});

test('admin support route streams a private file with download headers, never a Cloudinary URL', async (context) => {
  const file = Buffer.from('%PDF-1.7 private support document');
  context.mock.method(SupportTicket, 'findById', () => ({ select: async () => ticketWithAttachment() }));
  context.mock.method(supportAttachmentService, 'downloadSupportAttachment', async () => ({ buffer: file, contentType: 'application/pdf' }));
  const handler = downloadHandler(context, 'adminSupportRoutes');
  const res = response();
  await handler({ params: { ticketId, messageId, attachmentId } }, res);

  assert.deepEqual(res.body, file);
  assert.equal(res.headers['Content-Type'], 'application/pdf');
  assert.equal(res.headers['Cache-Control'], 'private, no-store');
  assert.match(res.headers['Content-Disposition'], /receipt\.pdf/);
  assert.equal(JSON.stringify(res.body).includes('cloudinary'), false);
});

test('requester support route refuses other users and streams an owned file', async (context) => {
  let downloadCount = 0;
  context.mock.method(SupportTicket, 'findById', () => ({ select: async () => ticketWithAttachment('other-requester') }));
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: requesterId }) }));
  context.mock.method(supportAttachmentService, 'downloadSupportAttachment', async () => {
    downloadCount += 1;
    return { buffer: Buffer.from('file'), contentType: 'text/plain' };
  });
  const handler = downloadHandler(context, 'supportRoutes');
  const req = { user: { uid: 'requester-firebase-uid' }, params: { ticketId, messageId, attachmentId } };
  const denied = response();
  await handler(req, denied);
  assert.equal(denied.statusCode, 403);
  assert.equal(downloadCount, 0);

  context.mock.method(SupportTicket, 'findById', () => ({ select: async () => ticketWithAttachment(requesterId) }));
  const allowed = response();
  await handler(req, allowed);
  assert.deepEqual(allowed.body, Buffer.from('file'));
  assert.equal(downloadCount, 1);
});