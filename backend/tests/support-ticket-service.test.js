const test = require('node:test');
const assert = require('node:assert/strict');
const {
  canAccessRequesterTicket,
  normalizeAdminTicketPatch,
  normalizeNewTicket,
  normalizeReplyBody,
  serializeSupportTicket,
  statusAfterRequesterReply,
  statusAfterSupportReply,
  validateAdminTicketStatusTransition,
} = require('../services/supportTicketService');
const { normalizeNotificationMetadata, resolveNotificationTarget } = require('../services/notificationTargetService');

test('normalizes client ticket fields and ignores caller-supplied identity fields', () => {
  assert.deepEqual(normalizeNewTicket({
    subject: 'Order not received',
    body: 'My order has not arrived yet.',
    category: 'order',
    requesterId: 'spoofed-user',
    priority: 'urgent',
  }, 'client'), {
    subject: 'Order not received',
    body: 'My order has not arrived yet.',
    category: 'order',
    relatedEntityType: '',
    relatedEntityId: '',
  });
});

test('rejects categories that do not belong to the selected support audience', () => {
  assert.throws(() => normalizeNewTicket({
    subject: 'Product missing',
    body: 'My product is not visible to customers.',
    category: 'products',
  }, 'client'), /catégorie/);
  assert.throws(() => normalizeNewTicket({
    subject: 'Account problem',
    body: 'I cannot access my customer account.',
    category: 'account',
  }, 'professional'), /catégorie/);
});

test('enforces ticket ownership and company isolation', () => {
  const clientTicket = { requesterId: 'user-1', requesterType: 'client', companyId: null };
  const proTicket = { requesterId: 'employee-1', requesterType: 'professional', companyId: 'company-1' };
  assert.equal(canAccessRequesterTicket(clientTicket, { userId: 'user-1', requesterType: 'client' }), true);
  assert.equal(canAccessRequesterTicket(clientTicket, { userId: 'user-2', requesterType: 'client' }), false);
  assert.equal(canAccessRequesterTicket(proTicket, { userId: 'employee-1', requesterType: 'professional', companyId: 'company-1' }), true);
  assert.equal(canAccessRequesterTicket(proTicket, { userId: 'employee-1', requesterType: 'professional', companyId: 'company-2' }), false);
  assert.equal(canAccessRequesterTicket(proTicket, { userId: 'employee-1', requesterType: 'client' }), false);
});

test('validates admin field updates and omits private attachment storage IDs', () => {
  assert.deepEqual(normalizeAdminTicketPatch({ status: 'awaiting_requester', priority: 'high', assignToMe: true }), {
    status: 'awaiting_requester',
    priority: 'high',
    assignToMe: true,
  });
  assert.deepEqual(normalizeAdminTicketPatch({ assignedTo: '507f1f77bcf86cd799439011' }), {
    assignedTo: '507f1f77bcf86cd799439011',
  });
  assert.throws(() => normalizeAdminTicketPatch({ status: 'anything' }), /Statut/);
  assert.throws(() => normalizeAdminTicketPatch({ assignedTo: 'not-an-id' }), /agent/);
  assert.equal(normalizeReplyBody('  We are checking this.  '), 'We are checking this.');

  const ticket = serializeSupportTicket({ messages: [{ attachments: [{ name: 'receipt.pdf', publicId: 'private/path' }] }] });
  assert.deepEqual(ticket.messages[0].attachments, [{ name: 'receipt.pdf' }]);
});

test('support reply notifications deep-link to the ticket and filter metadata', () => {
  const target = resolveNotificationTarget({
    notification: { type: 'support_reply' },
    data: {
      targetType: 'SUPPORT',
      targetId: 'ticket-123',
      supportTicketId: 'ticket-123',
      requesterType: 'professional',
      privateUrl: 'https://private.example/file',
    },
  });
  assert.equal(target.targetType, 'SUPPORT');
  assert.equal(target.targetId, 'ticket-123');
  assert.equal(target.deepLink, 'goon://support/ticket-123');
  assert.deepEqual(normalizeNotificationMetadata({ supportTicketId: 'ticket-123', requesterType: 'professional', privateUrl: 'https://private.example/file' }), {
    supportTicketId: 'ticket-123',
    requesterType: 'professional',
  });
});

test('requester and support replies move tickets to the correct workflow states', () => {
  assert.equal(statusAfterRequesterReply('new'), 'awaiting_support');
  assert.equal(statusAfterRequesterReply('resolved'), 'awaiting_support');
  assert.throws(() => statusAfterRequesterReply('closed'), { status: 409 });
  assert.equal(statusAfterSupportReply(), 'awaiting_requester');
  assert.throws(() => statusAfterSupportReply('closed'), { status: 409 });
});

test('admin status transitions require a reply before awaiting requester and resolution before closure', () => {
  assert.throws(() => validateAdminTicketStatusTransition('new', 'awaiting_requester'), /Envoyez une réponse/);
  assert.throws(() => validateAdminTicketStatusTransition('open', 'awaiting_requester'), /Envoyez une réponse/);
  assert.doesNotThrow(() => validateAdminTicketStatusTransition('open', 'awaiting_requester', { supportHasLastMessage: true }));
  assert.throws(() => validateAdminTicketStatusTransition('open', 'closed'), /Résolvez la demande/);
  assert.doesNotThrow(() => validateAdminTicketStatusTransition('resolved', 'closed'));
  assert.doesNotThrow(() => validateAdminTicketStatusTransition('closed', 'open'));
  assert.throws(() => validateAdminTicketStatusTransition('closed', 'awaiting_support'), /demande est fermée/);
});